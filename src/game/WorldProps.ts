import Phaser from "phaser";
import { WORLD_WIDTH, WORLD_HEIGHT } from "./config";

/**
 * 大世界场景道具系统。
 *
 * 四类道具各有明确玩法意义：
 * - pillar 符文石柱：实体障碍，阻挡玩家/敌人/投射物；Boss 冲锋撞上会被眩晕
 * - crystal 奥术水晶：可破坏（3 次命中），碎裂掉落经验宝石，鼓励走位探索
 * - rift  次级裂隙：无碰撞的危险点，周期性喷吐小怪，小地图上持续标记
 * - bones 骸骨堆：纯氛围装饰，不阻挡移动
 *
 * 每局以随机种子重新撒点，位置全部不同；静态物理体零逐帧开销。
 */
export type PropKind = "pillar" | "crystal" | "rift" | "bones";

export interface PropInfo {
  x: number;
  y: number;
  kind: PropKind;
  active: boolean;
}

interface Hooks {
  /** 裂隙喷怪：在指定世界坐标生成一只普通敌人 */
  spawnEnemyAt: (x: number, y: number) => void;
  /** 水晶碎裂：掉落 n 颗经验宝石 */
  dropGems: (x: number, y: number, count: number) => void;
  /** 碎裂瞬间的粒子+音效反馈 */
  onShatter: (x: number, y: number) => void;
  /** 场上敌人是否已达上限（裂隙喷怪限流） */
  enemyCapReached: () => boolean;
}

const CRYSTAL_HP = 3;
const RIFT_INTERVAL_MIN = 20000;
const RIFT_INTERVAL_MAX = 30000;

interface Placed {
  img: Phaser.GameObjects.Image;
  kind: PropKind;
  active: boolean;
}

export class WorldProps {
  readonly seed: number;
  private readonly scene: Phaser.Scene;
  private readonly hooks: Hooks;
  /** 石柱 + 未碎水晶共用的静态碰撞组 */
  readonly solidGroup: Phaser.Physics.Arcade.StaticGroup;
  private readonly crystalHp = new Map<Phaser.GameObjects.Image, number>();
  private readonly rifts: {
    img: Phaser.GameObjects.Image;
    ring: Phaser.GameObjects.Arc;
    nextAt: number;
  }[] = [];
  private readonly placed: Placed[] = [];

  constructor(scene: Phaser.Scene, hooks: Hooks) {
    this.scene = scene;
    this.hooks = hooks;
    // 每局不同种子：时间戳与随机数混合，保证地图布局局局刷新
    this.seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.solidGroup = scene.physics.add.staticGroup();
    this.populate();
  }

  /** 网格抖动撒点：12×8 格内按概率放置，中心出生区保留安全圈 */
  private populate(): void {
    let seed = this.seed;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const cx = WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT / 2;
    const cellW = 240;
    const cellH = 240;
    const cols = Math.floor(WORLD_WIDTH / cellW);
    const rows = Math.floor(WORLD_HEIGHT / cellH);
    const rollKind = (r: number): PropKind => {
      if (r < 0.27) return "pillar";
      if (r < 0.51) return "crystal";
      if (r < 0.67) return "rift";
      return "bones";
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rnd() > 0.36) continue;
        const x = c * cellW + 50 + rnd() * (cellW - 100);
        const y = r * cellH + 50 + rnd() * (cellH - 100);
        // 出生安全圈：玩家落地周围 230px 不放实体与裂隙
        if (Phaser.Math.Distance.Between(x, y, cx, cy) < 230) continue;
        this.place(rollKind(rnd()), x, y, rnd());
      }
    }
  }

  private place(kind: PropKind, x: number, y: number, rnd: number): void {
    const tex = `prop_${kind}`;
    const scale = kind === "bones" ? 1.1 + rnd * 0.3 : 1.4 + rnd * 0.5;

    // 统一投影：强化物件落地感，避免"贴图漂浮"
    const shadowW = kind === "pillar" ? 26 : kind === "bones" ? 22 : 20;
    const shadow = this.scene.add
      .ellipse(x, y + (kind === "bones" ? 4 : 13), shadowW, 8, 0x000000, 0.32)
      .setDepth(-8);

    const img = this.scene.add.image(x, y, tex).setDepth(-7).setScale(scale);
    const entry: Placed = { img, kind, active: true };
    this.placed.push(entry);

    if (kind === "pillar" || kind === "crystal") {
      this.scene.physics.add.existing(img, true);
      const body = img.body as Phaser.Physics.Arcade.StaticBody;
      // 碰撞盒比贴图略收，贴边走过不卡脚
      body.setSize(img.width * 0.62, img.height * 0.5);
      this.solidGroup.add(img);
    }

    if (kind === "crystal") {
      this.crystalHp.set(img, CRYSTAL_HP);
      // 奥术光晕 + 呼吸
      const glow = this.scene.add
        .circle(x, y - 4, 20 * scale, 0x8a6bff, 0.14)
        .setDepth(-8);
      this.scene.tweens.add({
        targets: [img, glow],
        alpha: 0.82,
        duration: 1100 + rnd * 700,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
    } else if (kind === "rift") {
      // 裂隙脉冲环：提示这是危险喷怪点
      const ring = this.scene.add
        .circle(x, y, 22, 0xff4d7a, 0)
        .setStrokeStyle(2, 0xff7a9c, 0.8)
        .setDepth(-6);
      this.scene.tweens.add({
        targets: ring,
        radius: 40,
        alpha: 0,
        duration: 1800,
        repeat: -1,
        ease: "Sine.easeOut",
      });
      this.scene.tweens.add({
        targets: img,
        alpha: 0.7,
        duration: 900,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
      this.rifts.push({
        img,
        ring,
        nextAt: this.scene.time.now + 6000 + Math.random() * 6000,
      });
    }
    void shadow;
  }

  /**
   * 投射物命中固体。
   * @returns true 表示投射物应被吞掉（石柱挡子弹 / 水晶吃掉伤害）
   */
  hitSolid(obj: Phaser.Types.Physics.Arcade.GameObjectWithBody): boolean {
    const img = obj as unknown as Phaser.GameObjects.Image;
    if (!this.crystalHp.has(img)) return true; // 石柱：纯掩体
    const hp = (this.crystalHp.get(img) ?? 0) - 1;
    if (hp > 0) {
      this.crystalHp.set(img, hp);
      this.scene.tweens.add({
        targets: img,
        scale: img.scale * 0.88,
        duration: 70,
        yoyo: true,
      });
      img.setTintFill(0xffffff);
      this.scene.time.delayedCall(70, () => img.active && img.clearTint());
      return true;
    }
    this.shatter(img);
    return true;
  }

  private shatter(img: Phaser.GameObjects.Image): void {
    const entry = this.placed.find((p) => p.img === img);
    if (entry) entry.active = false;
    this.crystalHp.delete(img);
    const { x, y } = img;
    this.solidGroup.remove(img, true, true);
    this.hooks.onShatter(x, y);
    this.hooks.dropGems(x, y, 3);
  }

  /** 裂隙喷怪计时，由场景 update 驱动（暂停即冻结） */
  update(): void {
    const now = this.scene.time.now;
    for (const r of this.rifts) {
      if (now < r.nextAt || this.hooks.enemyCapReached()) continue;
      r.nextAt = now + RIFT_INTERVAL_MIN + Math.random() * (RIFT_INTERVAL_MAX - RIFT_INTERVAL_MIN);
      // 一次喷两只，裂隙两侧错位出生
      this.hooks.spawnEnemyAt(r.img.x - 34, r.img.y);
      this.hooks.spawnEnemyAt(r.img.x + 34, r.img.y);
      this.scene.tweens.add({
        targets: r.ring,
        alpha: 0.9,
        duration: 120,
        yoyo: true,
      });
    }
  }

  /** 小地图数据源 */
  minimapData(): PropInfo[] {
    return this.placed
      .filter((p) => p.active && p.kind !== "bones")
      .map((p) => ({ x: p.img.x, y: p.img.y, kind: p.kind, active: p.active }));
  }

  get counts(): Record<PropKind, number> {
    const out: Record<PropKind, number> = { pillar: 0, crystal: 0, rift: 0, bones: 0 };
    for (const p of this.placed) if (p.active) out[p.kind]++;
    return out;
  }

  /** DEV 测试：立即敲碎第一座完整水晶，返回是否触发 */
  debugShatterFirstCrystal(): boolean {
    const target = this.placed.find((p) => p.active && p.kind === "crystal");
    if (!target) return false;
    this.shatter(target.img);
    return true;
  }

  /** DEV 测试：让所有裂隙下一次 update 立即喷怪 */
  debugPrimeRifts(): void {
    for (const r of this.rifts) r.nextAt = 0;
  }
}
