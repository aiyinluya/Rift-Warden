import Phaser from "phaser";
import type { Enemy } from "./entities/Enemy";
import type { Player } from "./entities/Player";

/**
 * Boss 技能系统：把"只会追击的数值怪"升级为有节奏、可躲避的 Boss 战。
 * 技能以「地面预警（telegraph）→ 爆发」呈现，纯距离判定、不进物理组，
 * 因此不增加碰撞开销；所有计时在场景 update 内手动推进，暂停即冻结。
 */

type SkillKind = "nova" | "summon" | "charge";

interface ActiveHazard {
  kind: SkillKind;
  obj: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle;
  x: number;
  y: number;
  radius: number;
  warnMs: number;
  ageMs: number;
  fired: boolean;
}

export interface BossSkillHooks {
  getBoss: () => Enemy | null;
  getPlayer: () => Player;
  spawnMinions: (count: number) => void;
  hurtPlayer: (amount: number) => void;
  roar: () => void;
}

const DANGER = 0xff4d7a;

export class BossSkills {
  private cooldown = 3000; // 首次施法前摇
  private cursor = 0;
  private readonly hazards: ActiveHazard[] = [];
  /** 仅 DEV 暴露最近一次施法，供自动化测试 */
  lastCast: SkillKind | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly hooks: BossSkillHooks,
  ) {}

  /** 当前阶 Boss 可用技能（阶数越高组合越丰富） */
  private skillPool(bossIndex: number): SkillKind[] {
    if (bossIndex <= 0) return ["nova", "summon"];
    if (bossIndex === 1) return ["nova", "charge", "summon"];
    return ["nova", "charge", "summon", "nova"];
  }

  update(deltaMs: number): void {
    const boss = this.hooks.getBoss();
    if (!boss || !boss.active) {
      // Boss 不在场时仅维持已放出的预警结算
      this.tickHazards(deltaMs);
      return;
    }

    this.cooldown -= deltaMs;
    if (this.cooldown <= 0) {
      this.castNext(boss);
      const bossIndex = Math.max(0, this.bossIndexOf(boss));
      // 阶数越高节奏越快，4.8s → 3.2s
      this.cooldown = Math.max(3200, 4800 - bossIndex * 320);
    }
    this.tickHazards(deltaMs);
  }

  /** DEV/测试：立即释放指定（或轮转下一个）技能，返回技能名；无 Boss 时返回 null */
  forceCast(kind?: SkillKind): SkillKind | null {
    const boss = this.hooks.getBoss();
    if (!boss || !boss.active) return null;
    if (kind) {
      this.lastCast = kind;
      this.castKind(boss, kind);
    } else {
      this.castNext(boss);
    }
    this.cooldown = 4000;
    return this.lastCast;
  }

  /** DEV/测试：当前激活的预警区数量 */
  get activeHazards(): number {
    return this.hazards.length;
  }

  private bossIndexOf(boss: Enemy): number {
    const m = boss.displayName.match(/[初二三四终]/);
    if (!m) return 0;
    return ["初", "二", "三", "四", "终"].indexOf(m[0]);
  }

  private castNext(boss: Enemy): void {
    const bossIndex = this.bossIndexOf(boss);
    const pool = this.skillPool(bossIndex);
    const kind = pool[this.cursor % pool.length];
    this.cursor++;
    this.lastCast = kind;
    this.castKind(boss, kind);
  }

  private castKind(boss: Enemy, kind: SkillKind): void {
    const bossIndex = this.bossIndexOf(boss);

    if (kind === "nova") this.castNova(boss, bossIndex);
    else if (kind === "summon") this.castSummon(bossIndex);
    else this.castCharge(boss);
  }

  /** 环形爆裂：脚下预警圈 → 延迟爆发，离开范围即可躲避 */
  private castNova(boss: Enemy, bossIndex: number): void {
    const radius = 150 + bossIndex * 8;
    const warn = 900;
    const ring = this.scene.add
      .circle(boss.x, boss.y, radius, DANGER, 0.1)
      .setStrokeStyle(3, DANGER, 0.9)
      .setDepth(20);
    this.hazards.push({
      kind: "nova",
      obj: ring,
      x: boss.x,
      y: boss.y,
      radius,
      warnMs: warn,
      ageMs: 0,
      fired: false,
    });
    this.hooks.roar();
  }

  /** 召唤援军：在 Boss 周围生成当前进度的普通怪 */
  private castSummon(bossIndex: number): void {
    const count = 2 + Math.min(2, Math.floor(bossIndex / 1));
    this.hooks.spawnMinions(count);
  }

  /** 死亡冲锋：锁定玩家方向画预警带，随后高速冲撞 */
  private castCharge(boss: Enemy): void {
    const player = this.hooks.getPlayer();
    const angle = Phaser.Math.Angle.Between(boss.x, boss.y, player.x, player.y);
    const length = 250;
    const width = 54;
    const warn = 750;
    const cx = boss.x + Math.cos(angle) * length * 0.5;
    const cy = boss.y + Math.sin(angle) * length * 0.5;
    const band = this.scene.add
      .rectangle(cx, cy, length, width, DANGER, 0.16)
      .setStrokeStyle(2, DANGER, 0.85)
      .setDepth(19)
      .setRotation(angle);
    this.hazards.push({
      kind: "charge",
      obj: band,
      x: boss.x,
      y: boss.y,
      radius: 0,
      warnMs: warn,
      ageMs: 0,
      fired: false,
    });
    this.hooks.roar();
  }

  private tickHazards(deltaMs: number): void {
    const player = this.hooks.getPlayer();
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.ageMs += deltaMs;
      const remain = 1 - h.ageMs / h.warnMs;

      if (!h.fired) {
        // 预警脉冲：越接近爆发越急促、越亮
        const pulse = 0.35 + 0.5 * Math.abs(Math.sin(h.ageMs / 90));
        h.obj.setAlpha(Phaser.Math.Clamp(0.4 + (1 - remain) * 0.5, 0.4, 0.95));
        if (h.kind === "nova") {
          (h.obj as Phaser.GameObjects.Arc).setFillStyle(DANGER, 0.08 + pulse * 0.22);
        }
        if (h.ageMs >= h.warnMs) {
          h.fired = true;
          h.ageMs = 0;
          this.fire(h, player);
        }
      } else {
        // 爆发后短暂高亮再淡出销毁
        h.obj.setAlpha(Math.max(0, 0.9 - h.ageMs / 260));
        if (h.ageMs >= 260) {
          h.obj.destroy();
          this.hazards.splice(i, 1);
        }
      }
    }
  }

  private fire(h: ActiveHazard, player: Player): void {
    const boss = this.hooks.getBoss();
    if (h.kind === "nova") {
      (h.obj as Phaser.GameObjects.Arc).setFillStyle(DANGER, 0.42);
      h.obj.setStrokeStyle(4, 0xffd0dc, 1);
      const dist = Phaser.Math.Distance.Between(player.x, player.y, h.x, h.y);
      if (dist <= h.radius) this.hooks.hurtPlayer(22);
    } else if (h.kind === "charge" && boss && boss.active) {
      // 预警带转为冲刺轨迹高亮，Boss 沿带高速冲撞
      (h.obj as Phaser.GameObjects.Rectangle).setFillStyle(DANGER, 0.3);
      const angle = Phaser.Math.Angle.Between(h.x, h.y, player.x, player.y);
      boss.applyCharge(Math.cos(angle) * 470, Math.sin(angle) * 470, 430);
      boss.setTintFill(0xff8fb0);
      this.scene.time.delayedCall(450, () => {
        if (boss.active) boss.clearTint();
      });
    }
  }

  /** Boss 离场/换阶/场景关闭时清空残留预警 */
  clear(): void {
    for (const h of this.hazards) h.obj.destroy();
    this.hazards.length = 0;
  }

  get hazardCount(): number {
    return this.hazards.length;
  }
}
