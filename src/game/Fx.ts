import Phaser from "phaser";
import { GAME_WIDTH, GAME_HEIGHT } from "./config";

/** 短命战斗视觉特效：闪电、冲击环、粒子爆裂、飘光 */
export class Fx {
  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * 全屏闪光：进化达成、Boss 击杀等高光时刻的屏幕级反馈。
   * 加色混合 + 快速淡出，压在 HUD 之下（depth 45），不遮挡面板信息。
   */
  screenFlash(color: number, alpha = 0.22, duration = 240): void {
    const rect = this.scene.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, color, alpha)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(45)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({
      targets: rect,
      alpha: 0,
      duration,
      ease: "Cubic.easeOut",
      onComplete: () => rect.destroy(),
    });
  }

  /**
   * 链式闪电 v2：三层辉光 + 随机分叉 + 落点闪爆光环，
   * 一次成型后整体淡出。
   */
  lightning(points: { x: number; y: number }[], color = 0xfff27a): void {
    if (points.length < 2) return;
    const g = this.scene.add.graphics().setDepth(30);
    const jitterPath = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ): { x: number; y: number }[] => {
      const segs = 4;
      const out: { x: number; y: number }[] = [];
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const jitter = s === segs ? 0 : Phaser.Math.Between(-6, 6);
        out.push({
          x: Phaser.Math.Linear(a.x, b.x, t) + jitter,
          y: Phaser.Math.Linear(a.y, b.y, t) + jitter,
        });
      }
      return out;
    };
    // 分叉：每段 35% 概率沿法线甩出一条短支线
    const branches: { x: number; y: number }[][] = [];
    for (let i = 1; i < points.length; i++) {
      if (Math.random() < 0.35) {
        const a = points[i - 1];
        const b = points[i];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
        const len = Phaser.Math.Between(18, 34) * (Math.random() < 0.5 ? 1 : -1);
        branches.push([
          { x: mx, y: my },
          { x: mx + Math.cos(ang) * len * 0.5 + Phaser.Math.Between(-4, 4), y: my + Math.sin(ang) * len * 0.5 + Phaser.Math.Between(-4, 4) },
          { x: mx + Math.cos(ang) * len, y: my + Math.sin(ang) * len },
        ]);
      }
    }
    // 外层辉光 → 中层色带 → 白色内芯 → 分叉
    const drawPath = (pts: { x: number; y: number }[], width: number, alpha: number, col: number) => {
      g.lineStyle(width, col, alpha);
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) g.lineTo(p.x, p.y);
      g.strokePath();
    };
    const fullPath: { x: number; y: number }[] = [points[0]];
    for (let i = 1; i < points.length; i++) fullPath.push(...jitterPath(points[i - 1], points[i]));
    drawPath(fullPath, 7, 0.2, color);
    drawPath(fullPath, 4, 0.5, color);
    drawPath(fullPath, 2, 0.95, 0xffffff);
    for (const br of branches) drawPath(br, 1.5, 0.7, color);
    // 落点闪爆：每个受击点一个快速扩散的小光环
    for (let i = 1; i < points.length; i++) {
      const c = this.scene.add
        .circle(points[i].x, points[i].y, 3, 0x000000, 0)
        .setStrokeStyle(2, color, 0.9)
        .setDepth(30);
      this.scene.tweens.add({
        targets: c,
        radius: Phaser.Math.Between(14, 22),
        alpha: 0,
        duration: 220,
        onComplete: () => c.destroy(),
      });
    }
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: 200,
      onComplete: () => g.destroy(),
    });
  }

  /** 新星冲击环 v2：双层扩散环 + 一圈向外飞散的余烬火星 */
  novaRing(x: number, y: number, maxRadius: number, color: number): void {
    const ring = this.scene.add
      .circle(x, y, 6, 0x000000, 0)
      .setStrokeStyle(4, color, 0.95)
      .setDepth(28);
    const fill = this.scene.add
      .circle(x, y, 4, color, 0.2)
      .setDepth(27);
    const ring2 = this.scene.add
      .circle(x, y, 3, 0x000000, 0)
      .setStrokeStyle(1.5, 0xffffff, 0.7)
      .setDepth(28);
    this.scene.tweens.add({
      targets: ring,
      radius: maxRadius,
      duration: 380,
      ease: "Cubic.easeOut",
      alpha: 0,
      onComplete: () => ring.destroy(),
    });
    this.scene.tweens.add({
      targets: ring2,
      radius: maxRadius * 0.8,
      duration: 300,
      ease: "Cubic.easeOut",
      alpha: 0,
      onComplete: () => ring2.destroy(),
    });
    this.scene.tweens.add({
      targets: fill,
      radius: maxRadius,
      duration: 380,
      ease: "Cubic.easeOut",
      alpha: 0,
      onComplete: () => fill.destroy(),
    });
    // 余烬火星：向外飞散的火焰粒子
    const ember = this.scene.add.particles(x, y, "particle", {
      speed: { min: 120, max: 260 },
      lifespan: 420,
      quantity: 18,
      scale: { start: 1.2, end: 0 },
      alpha: { start: 0.9, end: 0 },
      tint: color,
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    });
    ember.setDepth(27);
    ember.explode(18, x, y);
    this.scene.time.delayedCall(500, () => ember.destroy());
  }

  /** 击杀冲击波：大怪死亡时的扩散光环 + 爆裂，强化"打爆"反馈 */
  shockwave(x: number, y: number, color: number): void {
    const ring = this.scene.add
      .circle(x, y, 6, 0x000000, 0)
      .setStrokeStyle(3, color, 0.9)
      .setDepth(26);
    this.scene.tweens.add({
      targets: ring,
      radius: 64,
      alpha: 0,
      duration: 320,
      ease: "Cubic.easeOut",
      onComplete: () => ring.destroy(),
    });
  }

  /** 溅射落点小光环：法弹命中时的能量爆点 */
  impactRing(x: number, y: number, color: number): void {
    const c = this.scene.add
      .circle(x, y, 2, 0x000000, 0)
      .setStrokeStyle(2, color, 0.8)
      .setDepth(26);
    this.scene.tweens.add({
      targets: c,
      radius: Phaser.Math.Between(12, 18),
      alpha: 0,
      duration: 180,
      onComplete: () => c.destroy(),
    });
  }

  burst(
    x: number,
    y: number,
    color: number,
    count = 10,
    emitter?: Phaser.GameObjects.Particles.ParticleEmitter,
  ): void {
    if (emitter) {
      emitter.setParticleTint(color).explode(count, x, y);
      return;
    }
    const e = this.scene.add.particles(x, y, "particle", {
      speed: { min: 50, max: 170 },
      lifespan: 380,
      quantity: count,
      scale: { start: 1.3, end: 0 },
      tint: color,
      emitting: false,
    });
    e.setDepth(25);
    e.explode(count, x, y);
    this.scene.time.delayedCall(450, () => e.destroy());
  }

  /** 拾取时的小光环 */
  pickupSpark(x: number, y: number, color: number): void {
    const c = this.scene.add
      .circle(x, y, 3, 0x000000, 0)
      .setStrokeStyle(2, color, 0.9)
      .setDepth(26);
    this.scene.tweens.add({
      targets: c,
      radius: 16,
      alpha: 0,
      duration: 300,
      onComplete: () => c.destroy(),
    });
  }

  /** 升级/封印仪式：金色光柱 + 双层扩散环 */
  levelUpBurst(x: number, y: number): void {
    const beam = this.scene.add
      .image(x, y - 40, "soft_glow")
      .setScale(0.4, 2.6)
      .setTint(0xffd66a)
      .setAlpha(0.55)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(29);
    this.scene.tweens.add({
      targets: beam,
      scaleY: 3.4,
      alpha: 0,
      duration: 520,
      ease: "Cubic.easeOut",
      onComplete: () => beam.destroy(),
    });
    const ring = this.scene.add
      .circle(x, y, 8, 0x000000, 0)
      .setStrokeStyle(3, 0xffd66a, 0.95)
      .setDepth(28);
    this.scene.tweens.add({
      targets: ring,
      radius: 72,
      alpha: 0,
      duration: 480,
      ease: "Cubic.easeOut",
      onComplete: () => ring.destroy(),
    });
    const ring2 = this.scene.add
      .circle(x, y, 4, 0x000000, 0)
      .setStrokeStyle(2, 0xfff2c0, 0.9)
      .setDepth(28);
    this.scene.tweens.add({
      targets: ring2,
      radius: 46,
      alpha: 0,
      duration: 380,
      ease: "Cubic.easeOut",
      onComplete: () => ring2.destroy(),
    });
  }
}
