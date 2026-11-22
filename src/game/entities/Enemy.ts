import Phaser from "phaser";
import { ENEMIES } from "../data/enemies";
import type { EnemyKind } from "../types";

/**
 * 多类型敌人：像素动画、头顶血条、击退、受击白闪、Boss 缩放与命名。
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  private static nextId = 1;
  readonly id: number;
  readonly kind: EnemyKind;
  hp: number;
  readonly maxHp: number;
  readonly contactDamage: number;
  readonly xpValue: number;
  readonly isBoss: boolean;
  readonly displayName: string;
  private readonly moveSpeed: number;
  private flashUntil = 0;
  private animTimer = 0;
  private animFrame = 0;
  // Boss 冲锋位移覆盖：生效期间忽略普通追击
  private overrideVx = 0;
  private overrideVy = 0;
  private overrideUntil = 0;
  /** 眩晕截止时间戳：期间速度清零且不追击，Boss 撞石柱触发 */
  private stunUntil = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    kind: EnemyKind,
    hpMult: number,
    speedBonus: number,
    damageMult: number,
    bossIndex = 0,
  ) {
    const def = ENEMIES[kind];
    super(scene, x, y, `${def.texture}_0`);
    this.id = Enemy.nextId++;
    this.kind = kind;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(def.isBoss ? 8 : 5);
    this.setScale(def.scale);

    this.maxHp = Math.round(def.baseHp * hpMult * (def.isBoss ? 1 + bossIndex * 1.05 : 1));
    this.hp = this.maxHp;
    this.moveSpeed = def.speed + (def.isBoss ? 0 : speedBonus);
    this.contactDamage = Math.round(def.contactDamage * damageMult);
    this.xpValue = def.xpValue;
    this.isBoss = !!def.isBoss;
    this.displayName = this.isBoss
      ? `裂隙魔像 · ${["初", "二", "三", "四", "终"][bossIndex] ?? ""}阶`
      : kind;

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(def.radius, (this.width - def.radius * 2) / 2, (this.height - def.radius * 2) / 2);

    // 出场淡入：从屏幕外涌入时不会"凭空出现"
    this.setAlpha(0);
    scene.tweens.add({ targets: this, alpha: 1, duration: 260 });
  }

  get hpRatio(): number {
    return Math.max(0, this.hp / this.maxHp);
  }

  /** Boss 技能：朝指定方向高速冲锋，durationMs 内忽略追击 AI */
  applyCharge(vx: number, vy: number, durationMs: number): void {
    this.overrideVx = vx;
    this.overrideVy = vy;
    this.overrideUntil = this.scene.time.now + durationMs;
    this.setVelocity(vx, vy);
  }

  get isCharging(): boolean {
    return this.scene.time.now < this.overrideUntil;
  }

  /** 眩晕 ms 毫秒，并中断进行中的冲锋 */
  applyStun(durationMs: number): void {
    this.stunUntil = this.scene.time.now + durationMs;
    this.overrideUntil = 0;
    this.setVelocity(0, 0);
  }

  get isStunned(): boolean {
    return this.scene.time.now < this.stunUntil;
  }

  /** 阴影半径（供共享阴影层批量绘制） */
  get shadowRadius(): number {
    return this.isBoss ? 30 : 12 * this.scale;
  }

  /** 受击，返回是否死亡；crit 决定飘字与特效 */
  takeHit(
    damage: number,
    knockX: number,
    knockY: number,
  ): boolean {
    this.hp -= damage;
    this.flashUntil = this.scene.time.now + 80;
    this.setTintFill(0xffffff);
    if (!this.isBoss) {
      const body = this.body as Phaser.Physics.Arcade.Body;
      this.setVelocity(body.velocity.x + knockX, body.velocity.y + knockY);
    }
    return this.hp <= 0;
  }

  chase(targetX: number, targetY: number, deltaMs: number): void {
    if (this.scene.time.now > this.flashUntil) this.clearTint();

    // 眩晕：定身，头顶旋转星屑由场景特效负责
    if (this.isStunned) {
      this.setVelocity(0, 0);
      return;
    }

    // 冲锋覆盖期间保持冲刺速度，不做追击转向
    if (this.isCharging) {
      this.setVelocity(this.overrideVx, this.overrideVy);
      return;
    }

    // 分离环：贴到近身距离即止，不允许钻进玩家模型里
    // （重叠会让伤害飘字/受击特效被玩家精灵盖住，产生"融合了打不动"的错觉）
    const d2p = Math.hypot(this.x - targetX, this.y - targetY) || 1;
    const minSep = ENEMIES[this.kind].radius * this.scale + 14;
    if (d2p < minSep) {
      const ax = (this.x - targetX) / d2p;
      const ay = (this.y - targetY) / d2p;
      this.setVelocity(ax * this.moveSpeed, ay * this.moveSpeed);
      return;
    }

    // 蝙蝠/幽灵做正弦摆动，移动更有机
    let nx = targetX - this.x;
    let ny = targetY - this.y;
    if (this.kind === "bat" || this.kind === "wisp") {
      const t = this.scene.time.now / 1000;
      const perp = Math.atan2(ny, nx) + Math.PI / 2;
      const wobble = Math.sin(t * 4 + this.id) * 0.6;
      nx += Math.cos(perp) * wobble * 40;
      ny += Math.sin(perp) * wobble * 40;
    }
    const dist = Math.hypot(nx, ny) || 1;
    this.setVelocity(
      (nx / dist) * this.moveSpeed,
      (ny / dist) * this.moveSpeed,
    );

    this.animTimer += deltaMs;
    if (this.animTimer >= (this.kind === "bat" ? 90 : 220)) {
      this.animTimer = 0;
      this.animFrame = 1 - this.animFrame;
      this.setTexture(`${ENEMIES[this.kind].texture}_${this.animFrame}`);
    }
  }
}

