import Phaser from "phaser";
import type { Poolable } from "../ObjectPool";

export interface ProjectileConfig {
  texture: string;
  speed: number;
  damage: number;
  pierce: number;
  homing: number;
  splashRadius: number;
  splashRatio: number;
  color: number;
  lifeMs: number;
  boomerang?: boolean;
  scale?: number;
  /** 伤害归属玩家：暴击率、暴伤、击杀吸血按各自成长状态结算（缺省视为 P1） */
  owner?: "p1" | "p2";
  targetProvider: () => { x: number; y: number } | null;
}

/** 通用飞行投射物，支持对象池复用（避免高频 new/destroy 的 GC） */
export class Projectile extends Phaser.Physics.Arcade.Sprite
  implements Poolable
{
  cfg!: ProjectileConfig;
  /** 彗星拖尾：最近 N 帧位置的扁平缓存 [x0,y0,x1,y1,...]，GameScene 每帧批量绘制 */
  readonly trail: number[] = [];
  private pierceLeft = 0;
  private readonly hitIds = new Set<number>();
  private returning = false;
  private age = 0;
  private expired = false;
  private onExpire?: (p: Projectile) => void;

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, "particle");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.disableBody(true, true);
    this.setDepth(8);
  }

  spawn(
    x: number,
    y: number,
    angleRad: number,
    cfg: ProjectileConfig,
    onExpire: (p: Projectile) => void,
  ): void {
    this.cfg = cfg;
    this.onExpire = onExpire;
    this.pierceLeft = cfg.pierce;
    this.hitIds.clear();
    this.returning = false;
    this.age = 0;
    this.expired = false;
    this.trail.length = 0;
    this.setTexture(cfg.texture)
      .setTint(cfg.color)
      .setScale(cfg.scale ?? 1)
      .setAlpha(1)
      .setPosition(x, y)
      .setActive(true)
      .setVisible(true);
    this.enableBody(false, x, y, true, true);
    this.setVelocity(
      Math.cos(angleRad) * cfg.speed,
      Math.sin(angleRad) * cfg.speed,
    );
  }

  onRecycle(): void {
    // 场景 SHUTDOWN 时物理 body 可能已被 Phaser 拆除，需守卫避免崩溃
    if (this.body) this.disableBody(true, true);
    this.setActive(false).setVisible(false);
    this.hitIds.clear();
  }

  get isExpired(): boolean {
    return this.expired;
  }

  tryHit(enemyId: number): boolean {
    if (this.hitIds.has(enemyId)) return false;
    this.hitIds.add(enemyId);
    if (this.pierceLeft <= 0) {
      this.markExpired();
      return true;
    }
    this.pierceLeft -= 1;
    return false;
  }

  private markExpired(): void {
    if (this.expired) return;
    this.expired = true;
    this.onExpire?.(this);
  }

  steer(deltaMs: number, origin: { x: number; y: number }): void {
    if (!this.active) return;
    this.age += deltaMs;
    if (this.age >= this.cfg.lifeMs) {
      this.markExpired();
      return;
    }
    // 记录拖尾采样点（每帧一个，最多 9 个 ≈ 0.3s 彗尾），池复用零分配
    this.trail.push(this.x, this.y);
    if (this.trail.length > 18) this.trail.splice(0, 2);
    const body = this.body as Phaser.Physics.Arcade.Body;
    const speed =
      Math.hypot(body.velocity.x, body.velocity.y) || this.cfg.speed;

    if (
      this.cfg.boomerang &&
      !this.returning &&
      (Phaser.Math.Distance.Between(this.x, this.y, origin.x, origin.y) > 260 ||
        this.age > 500)
    ) {
      this.returning = true;
    }

    let desiredAngle: number;
    if (this.returning) {
      desiredAngle = Math.atan2(origin.y - this.y, origin.x - this.x);
      if (
        Phaser.Math.Distance.Between(this.x, this.y, origin.x, origin.y) < 18
      ) {
        this.markExpired();
        return;
      }
    } else if (this.cfg.homing > 0) {
      const target = this.cfg.targetProvider();
      if (!target) {
        this.setRotation(Math.atan2(body.velocity.y, body.velocity.x));
        return;
      }
      desiredAngle = Math.atan2(target.y - this.y, target.x - this.x);
    } else if (this.cfg.boomerang) {
      // 回旋镖类：持续自旋，飞出去的刀光更具速度感
      this.setRotation((this.age / 1000) * 14);
      return;
    } else {
      this.setRotation(Math.atan2(body.velocity.y, body.velocity.x));
      return;
    }

    const current = Math.atan2(body.velocity.y, body.velocity.x);
    let delta = desiredAngle - current;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const maxTurn = this.cfg.homing * (deltaMs / 1000);
    const next = current + Phaser.Math.Clamp(delta, -maxTurn, maxTurn);
    this.setVelocity(Math.cos(next) * speed, Math.sin(next) * speed);
    this.setRotation(next);
  }
}
