import Phaser from "phaser";
import { WEAPONS, EVOLUTIONS } from "./data/weapons";
import { WEAPON_POWER, WEAPON_EVOLVE_POWER } from "./config";
import type { WeaponDef } from "./types";
import type { RunState } from "./RunState";
import type { Player } from "./entities/Player";
import type { Enemy } from "./entities/Enemy";
import type { ProjectileConfig } from "./entities/Projectile";
import { Fx } from "./Fx";
import { Sfx } from "./Sfx";

/** 双人：每名玩家一个独立武器源（各自的 state 与发射点） */
export interface WeaponSource {
  key: "p1" | "p2";
  player: Player;
  state: RunState;
}

export interface WeaponHost {
  player: Player;
  state: RunState;
  fx: Fx;
  sfx: Sfx;
  projectiles: Phaser.Physics.Arcade.Group;
  orbs: Phaser.Physics.Arcade.Group;
  liveEnemies(): Enemy[];
  nearestEnemy(x: number, y: number, maxDist?: number): Enemy | null;
  damageEnemy(
    e: Enemy,
    base: number,
    kx: number,
    ky: number,
    who?: "p1" | "p2",
  ): void;
  fireProjectile(x: number, y: number, angle: number, cfg: ProjectileConfig): void;
}

interface ResolvedWeapon {
  def: WeaponDef;
  level: number;
  evolved: boolean;
}

function resolve(id: string): ResolvedWeapon | null {
  if (WEAPONS[id]) {
    return { def: WEAPONS[id], level: 1, evolved: false };
  }
  const evo = EVOLUTIONS[id];
  if (!evo) return null;
  return { def: WEAPONS[evo.from], level: 8, evolved: true };
}

export class Orb extends Phaser.Physics.Arcade.Sprite {
  angle0 = 0;
  radius = 70;
  damage = 0;
  readonly color: number;
  private glow: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, color: number, readonly owner: "p1" | "p2") {
    super(scene, 0, 0, "ward_orb");
    this.color = color;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setScale(1.5).setTint(color).setDepth(7);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    this.setCircle(7, 0, 0);
    // 法球辉光：加色光晕跟随法球，构成"护体圣环"的辨识度
    this.glow = scene.add
      .image(0, 0, "soft_glow")
      .setScale(0.85)
      .setTint(color)
      .setAlpha(0.42)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(6);
  }

  setPosition(x: number, y?: number): this {
    super.setPosition(x, y);
    // Phaser 构造函数内部会先调用一次 setPosition，此时 glow 尚未创建
    if (this.glow) this.glow.setPosition(x, y ?? this.y);
    return this;
  }

  destroy(fromScene?: boolean): void {
    this.glow.destroy();
    super.destroy(fromScene);
  }
}

export class WeaponSystem {
  /** 双人：每名玩家一套独立冷却（key = 玩家标识） */
  private timersBy = new Map<string, Map<string, number>>();
  private sources: WeaponSource[] = [];
  private orbAngleBy = new Map<string, number>();
  private ringsBy = new Map<string, { ring: Phaser.GameObjects.Arc; color: number }>();
  /** 法球轨道指示环（每把环绕武器一个，跟随玩家展示覆盖范围） */

  constructor(private readonly host: WeaponHost) {}

  /** 由场景每帧注入参战玩家源（双人：P1/P2 各一份；单人：仅 P1） */
  setSources(list: WeaponSource[]): void {
    this.sources = list;
  }

  private timersOf(key: string): Map<string, number> {
    let m = this.timersBy.get(key);
    if (!m) {
      m = new Map();
      this.timersBy.set(key, m);
    }
    return m;
  }

  update(deltaMs: number): void {
    for (const s of this.sources) {
      const timers = this.timersOf(s.key);
      for (const inst of s.state.weapons.values()) {
        const r = resolve(inst.id);
        if (!r) continue;
        const level = r.evolved ? 8 : inst.level;
        const base = r.def.levels[level - 1];
        // 进化武器成长：E1→E5，每级威力 +15%，逢偶数级弹幕 +1
        // （与 RunState.evolvedUpgradeChoice 的描述文案一一对应）
        const growth = r.evolved ? inst.level - 1 : 0;
        const def =
          growth > 0
            ? {
                ...base,
                power: base.power * (1 + 0.15 * growth),
                count: base.count + Math.floor(growth / 2),
              }
            : base;

        if (r.def.kind === "orbit") {
          // 法球同样吃全局威力系数 WEAPON_POWER，保持与发射型武器同一火力基准；
          // 进化后用进化武器的主题色（天环圣域为金色）。法球按玩家各自环绕
          const orbColor = r.evolved ? EVOLUTIONS[inst.id]?.color ?? r.def.color : r.def.color;
          this.updateOrbs(
            s,
            def.count + (r.evolved ? 2 : 0),
            def.power * WEAPON_POWER * (r.evolved ? 1.7 : 1),
            orbColor,
          );
          continue;
        }

        const remain = (timers.get(inst.id) ?? 0) - deltaMs;
        if (remain > 0) {
          timers.set(inst.id, remain);
          continue;
        }
        // 迅捷（haste）提高攻击频率，与时漏之沙（cooldownMult）乘法叠加；
        // 两者缺一都会让对应被动/局外强化变成死属性
        const cd =
          (def.cooldown *
            s.state.stats.cooldownMult *
            (r.evolved ? 0.75 : 1)) /
          Math.max(1, s.state.stats.haste);
        timers.set(inst.id, cd * 1000);
        this.fire(s, r.def.kind, def, r.evolved, level - 1);
      }
    }
  }

  private fire(
    s: WeaponSource,
    kind: WeaponDef["kind"],
    def: WeaponDef["levels"][number],
    evolved: boolean,
    levelIdx: number,
  ): void {
    // 全局威力系数：整体火力校准，保证"弹幕成河、一路平推"的爽感
    const dmg =
      def.power * WEAPON_POWER * s.state.stats.might * (evolved ? WEAPON_EVOLVE_POWER : 1);
    const area = s.state.stats.areaMult * (evolved ? 1.25 : 1);
    const target = this.host.nearestEnemy(s.player.x, s.player.y);

    switch (kind) {
      case "bolt":
        this.fireBolts(s, def, dmg, evolved, target, area);
        break;
      case "knife":
        this.fireKnives(s, def, dmg, evolved, target);
        break;
      case "chain":
        this.fireChain(s, def, dmg, evolved, area);
        break;
      case "nova":
        this.fireNova(s, def, dmg, evolved, area);
        break;
      case "cross":
        this.fireCross(s, def, dmg, evolved, levelIdx);
        break;
      case "bomb":
        this.fireBomb(s, def, dmg, evolved, area);
        break;
    }
  }

  private aim(
    target: { x: number; y: number } | null,
    src: { x: number; y: number },
  ): number {
    if (!target) return 0;
    return Phaser.Math.Angle.Between(src.x, src.y, target.x, target.y);
  }

  private fireBolts(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    target: Enemy | null,
    area: number,
  ): void {
    const base = this.aim(target, s.player);
    const count = def.count + (evolved ? 1 : 0);
    const spread = 0.15;
    for (let i = 0; i < count; i++) {
      const angle = base + (i - (count - 1) / 2) * spread;
      const cfg: ProjectileConfig = {
        texture: evolved ? "bullet_lance" : "bullet",
        speed: s.state.stats.speed * 2.3,
        damage: Math.round(dmg),
        pierce: evolved ? 3 : 0,
        homing: evolved ? 3.4 : 2.6,
        // 溅射半径吃范围加成：扩张符文对全部范围型效果生效
        splashRadius: (evolved ? 120 : 84) * area,
        splashRatio: evolved ? 0.85 : 0.65,
        color: evolved ? 0x6a5cff : 0x7fd8ff,
        lifeMs: 1500,
        scale: evolved ? 1.8 : 1.15,
        owner: s.key,
        targetProvider: () => this.host.nearestEnemy(s.player.x, s.player.y),
      };
      this.host.fireProjectile(s.player.x, s.player.y - 4, angle, cfg);
    }
    this.host.sfx.shoot("bolt");
  }

  private fireKnives(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    target: Enemy | null,
  ): void {
    const base = this.aim(target, s.player);
    const count = def.count + (evolved ? 3 : 0);
    const fan = 0.18;
    for (let i = 0; i < count; i++) {
      const angle = base + (i - (count - 1) / 2) * fan;
      const cfg: ProjectileConfig = {
        texture: "knife",
        speed: 390,
        damage: Math.round(dmg),
        pierce: 99,
        homing: 0,
        splashRadius: 0,
        splashRatio: 0,
        color: evolved ? 0x7dffc4 : 0x9be8c0,
        lifeMs: 1600,
        boomerang: true,
        owner: s.key,
        targetProvider: () => null,
        scale: evolved ? 1.5 : 1.15,
      };
      this.host.fireProjectile(s.player.x, s.player.y, angle, cfg);
    }
    this.host.sfx.shoot("knife");
  }

  private fireChain(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    area: number,
  ): void {
    const jumps = def.count + (evolved ? 5 : 0);
    const hit = new Set<number>();
    const points: { x: number; y: number }[] = [{ x: s.player.x, y: s.player.y - 6 }];
    let from = { x: s.player.x, y: s.player.y };
    // 跳跃搜索半径吃范围加成：范围越大闪电覆盖越广
    const jumpRange = 270 * area;
    for (let i = 0; i < jumps; i++) {
      const next = this.nearestUnHit(from.x, from.y, hit, jumpRange);
      if (!next) break;
      hit.add(next.id);
      points.push({ x: next.x, y: next.y });
      this.host.damageEnemy(next, Math.round(dmg * (evolved ? 1.5 : 1)), 0, 0, s.key);
      from = { x: next.x, y: next.y };
    }
    if (points.length > 1) {
      this.host.fx.lightning(points, evolved ? 0xbff6ff : 0xfff27a);
      this.host.sfx.shoot("chain");
    }
  }

  private nearestUnHit(
    x: number,
    y: number,
    hit: Set<number>,
    maxDist: number,
  ): Enemy | null {
    let best: Enemy | null = null;
    let bd = maxDist;
    for (const e of this.host.liveEnemies()) {
      if (hit.has(e.id)) continue;
      const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  private fireNova(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    area: number,
  ): void {
    const { fx } = this.host;
    const rings = def.count + (evolved ? 1 : 0);
    for (let i = 0; i < rings; i++) {
      this.host.player.scene.time.delayedCall(i * 160, () => {
        const radius = (135 + i * 30) * area * (evolved ? 1.4 : 1);
        fx.novaRing(s.player.x, s.player.y, radius, evolved ? 0xff5a3c : 0xff8a4d);
        for (const e of this.host.liveEnemies()) {
          if (Phaser.Math.Distance.Between(s.player.x, s.player.y, e.x, e.y) <= radius) {
            this.host.damageEnemy(e, Math.round(dmg), 40, 40, s.key);
          }
        }
        this.host.sfx.nova();
      });
    }
  }

  /** 圣光十字：以玩家为圆心向四周均匀散射穿透十字，全方位无死角 */
  private fireCross(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    levelIdx: number,
  ): void {
    const count = def.count + (evolved ? 4 : 0);
    // 5 级起穿透 +1（与等级描述对应），进化再 +3
    const pierce = 2 + (levelIdx >= 4 ? 1 : 0) + (evolved ? 3 : 0);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const cfg: ProjectileConfig = {
        texture: "knife",
        speed: 340,
        damage: Math.round(dmg),
        pierce,
        homing: 0,
        splashRadius: 0,
        splashRatio: 0,
        color: evolved ? 0xffe9a8 : 0xfff2b0,
        lifeMs: evolved ? 1150 : 900,
        owner: s.key,
        targetProvider: () => null,
        scale: evolved ? 1.5 : 1.2,
      };
      this.host.fireProjectile(s.player.x, s.player.y - 4, angle, cfg);
    }
    this.host.sfx.shoot("cross");
  }

  /** 雷爆弹：慢速重型弹体，命中即引发大范围全额爆炸 */
  private fireBomb(
    s: WeaponSource,
    def: WeaponDef["levels"][number],
    dmg: number,
    evolved: boolean,
    area: number,
  ): void {
    const base = this.aim(this.host.nearestEnemy(s.player.x, s.player.y), s.player);
    const count = def.count + (evolved ? 1 : 0);
    // 弹体越多爆炸半径越大（85 + 15×count），范围被动同样生效
    const radius = (85 + def.count * 15) * area * (evolved ? 1.3 : 1);
    const spread = 0.35;
    for (let i = 0; i < count; i++) {
      const angle = base + (i - (count - 1) / 2) * spread;
      const cfg: ProjectileConfig = {
        texture: "bullet",
        speed: evolved ? 265 : 235,
        damage: Math.round(dmg),
        pierce: 0,
        homing: 0,
        splashRadius: radius,
        splashRatio: 1.0,
        color: evolved ? 0xff7043 : 0xffb054,
        lifeMs: 1400,
        scale: evolved ? 2.0 : 1.7,
        owner: s.key,
        targetProvider: () => null,
      };
      this.host.fireProjectile(s.player.x, s.player.y - 4, angle, cfg);
    }
    this.host.sfx.shoot("bomb");
  }

  /** 双人：法球按玩家各自一套（归属、环绕、伤害独立结算） */
  private updateOrbs(s: WeaponSource, count: number, damage: number, color: number): void {
    const origin = s.player;
    let angle = this.orbAngleBy.get(s.key) ?? 0;
    // 环绕转速随迅捷提升：攻击频率类加成对法球同样生效
    angle += 0.055 * Math.max(1, s.state.stats.haste);
    this.orbAngleBy.set(s.key, angle);

    // 收集属于该玩家的法球
    const mine: Orb[] = [];
    this.host.orbs.children.iterate((child) => {
      const orb = child as Orb;
      if (orb?.active && orb.owner === s.key) mine.push(orb);
      return true;
    });
    while (mine.length < count) {
      const orb = new Orb(origin.scene, color, s.key);
      this.host.orbs.add(orb);
      mine.push(orb);
    }
    while (mine.length > count) {
      const extra = mine.pop() as Orb;
      extra.destroy();
    }

    const radius = 82 * s.state.stats.areaMult;
    // 轨道指示环：极低透明度描一圈，让"护体范围"可读；进化换主题色
    let ringEntry = this.ringsBy.get(s.key);
    if (!ringEntry) {
      const ring = origin.scene.add
        .circle(0, 0, radius, 0x000000, 0)
        .setStrokeStyle(1.5, color, 0.14)
        .setDepth(3);
      ringEntry = { ring, color };
      this.ringsBy.set(s.key, ringEntry);
    } else if (ringEntry.color !== color) {
      ringEntry.ring.setStrokeStyle(1.5, color, 0.14);
      ringEntry.color = color;
    }
    ringEntry.ring.setRadius(radius);
    ringEntry.ring.setPosition(origin.x, origin.y);

    const pulse = origin.scene.time.now;
    mine.forEach((orb, idx) => {
      const a = angle + (idx / count) * Math.PI * 2;
      orb.setPosition(
        origin.x + Math.cos(a) * radius,
        origin.y + Math.sin(a) * radius,
      );
      // 轻微呼吸脉动：法球有"充能"的生命感
      orb.setScale(1.5 + Math.sin(pulse * 0.006 + idx * 1.7) * 0.09);
      orb.damage = Math.round(damage * s.state.stats.might);
    });
  }

  orbDamage(orb: Phaser.GameObjects.Sprite): number {
    return (orb as Orb).damage ?? 0;
  }

  /** 双人：玩家倒下后清理其法球与轨道指示环，避免残影悬空 */
  clearSource(key: "p1" | "p2"): void {
    this.sources = this.sources.filter((s) => s.key !== key);
    this.host.orbs.children.iterate((child) => {
      const orb = child as Orb;
      if (orb?.active && orb.owner === key) orb.destroy();
      return true;
    });
    const ring = this.ringsBy.get(key);
    if (ring) {
      ring.ring.destroy();
      this.ringsBy.delete(key);
    }
  }
}

