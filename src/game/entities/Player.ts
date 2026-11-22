import Phaser from "phaser";
import { PLAYER_BASE } from "../config";
import type { PlayerStats } from "../types";

/**
 * 玩家：负责输入、移动表现、行走动画、受击反馈。
 * 数值全部来自 RunState.stats，本类不持有战斗系数。
 */
export type PlayerControls = "wasd" | "arrows";

export class Player extends Phaser.Physics.Arcade.Sprite {
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<string, Phaser.Input.Keyboard.Key>;
  private controls: PlayerControls;
  private invulnUntil = 0;
  private animTimer = 0;
  private animFrame = 0;
  private moving = false;
  private joyVector: { x: number; y: number } | null = null;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    tint?: number,
    controls: PlayerControls = "wasd",
  ) {
    super(scene, x, y, "player_0");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setCollideWorldBounds(true);
    this.controls = controls;
    this.setDepth(10);
    // 32px 高清纹理缩放到约 27px 显示尺寸，保证主角在怪群中醒目
    this.setScale(0.85);

    // 脚下柔和阴影
    const shadow = scene.add.ellipse(0, 11, 22, 9, 0x000000, 0.38);
    shadow.setDepth(9);
    this.setData("shadow", shadow);

    // 周身柔光：让主角从任何地皮颜色中"跳"出来
    const halo = scene.add
      .image(0, 0, "soft_glow")
      .setScale(2.4)
      .setTint(0xb8a8ff)
      .setAlpha(0.16)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(-4);
    this.setData("halo", halo);

    // 奥术光环：提升玩家在怪群中的辨识度，带呼吸效果
    const aura = scene.add.circle(0, 2, 17, 0x6a5cff, 0.16)
      .setStrokeStyle(1.5, 0x9d8cff, 0.5).setDepth(8);
    this.setData("aura", aura);
    scene.tweens.add({
      targets: aura,
      radius: 20,
      alpha: 0.28,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });

    // 角色主题色只染光效（光环/柔光），精灵本体保持原色：
    // 乘法染色会把深色斗篷涂成泥色，辨识度反而下降
    if (tint !== undefined) {
      aura.setStrokeStyle(1.5, tint, 0.6);
      aura.setFillStyle(tint, 0.14);
      halo.setTint(tint);
    }

    const keyboard = scene.input.keyboard!;
    this.cursors = keyboard.createCursorKeys();
    this.wasd = {
      up: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
  }

  /** 是否响应指针/摇杆兜底输入（只有 P1） */
  get acceptsPointerInput(): boolean {
    return this.controls === "wasd";
  }

  /** 读取自身控制方案的位移意向 */
  private inputAxes(): { dx: number; dy: number } {
    if (this.controls === "arrows") {
      let dx = 0;
      let dy = 0;
      if (this.cursors.left.isDown) dx -= 1;
      if (this.cursors.right.isDown) dx += 1;
      if (this.cursors.up.isDown) dy -= 1;
      if (this.cursors.down.isDown) dy += 1;
      return { dx, dy };
    }
    let dx = 0;
    let dy = 0;
    if (this.wasd.left.isDown) dx -= 1;
    if (this.wasd.right.isDown) dx += 1;
    if (this.wasd.up.isDown) dy -= 1;
    if (this.wasd.down.isDown) dy += 1;
    return { dx, dy };
  }

  setJoystickVector(v: { x: number; y: number } | null): void {
    this.joyVector = v;
  }

  get isInvulnerable(): boolean {
    return this.scene.time.now < this.invulnUntil;
  }

  /** 受击：返回实际伤害（护甲减免后），由调用方决定扣谁的血池 */
  takeDamage(amount: number, armor: number): number {
    if (this.isInvulnerable) return 0;
    const real = Math.max(1, amount - armor);
    this.invulnUntil = this.scene.time.now + PLAYER_BASE.invulnMs;
    this.scene.tweens.add({
      targets: this,
      alpha: 0.3,
      duration: 80,
      yoyo: true,
      repeat: 5,
      onComplete: () => this.setAlpha(1),
    });
    this.setTint(0xff5566);
    this.scene.time.delayedCall(120, () => this.clearTint());
    return real;
  }

  update(_t: number, deltaMs: number, stats: PlayerStats): void {
    const axes = this.inputAxes();
    let dx = axes.dx;
    let dy = axes.dy;

    if (dx === 0 && dy === 0 && this.acceptsPointerInput && this.joyVector) {
      dx = this.joyVector.x;
      dy = this.joyVector.y;
    }

    // 鼠标/触摸指针移动（无摇杆 UI 时的兜底，仅 P1）
    const pointer = this.scene.input.activePointer;
    if (
      dx === 0 && dy === 0 && pointer.isDown && this.acceptsPointerInput &&
      !this.joyVector
    ) {
      const pdx = pointer.worldX - this.x;
      const pdy = pointer.worldY - this.y;
      const dist = Math.hypot(pdx, pdy);
      if (dist > 14) {
        dx = pdx / dist;
        dy = pdy / dist;
      }
    }

    const len = Math.hypot(dx, dy);
    this.moving = len > 0.05;
    const n = len || 1;
    this.setVelocity(
      (dx / n) * stats.speed,
      (dy / n) * stats.speed,
    );
    if (dx !== 0) this.setFlipX(dx < 0);

    // 行走两帧动画 + 静止呼吸
    this.animTimer += deltaMs;
    const step = this.moving ? 140 : 600;
    if (this.animTimer >= step) {
      this.animTimer = 0;
      this.animFrame = this.moving ? 1 - this.animFrame : 0;
      this.setTexture(this.animFrame === 1 ? "player_1" : "player_0");
      const bob = this.moving ? -1 : 0;
      this.y += bob;
    }

    const shadow = this.getData("shadow") as Phaser.GameObjects.Ellipse;
    shadow?.setPosition(this.x, this.y + 10);
    const halo = this.getData("halo") as Phaser.GameObjects.Image;
    halo?.setPosition(this.x, this.y);
    const aura = this.getData("aura") as Phaser.GameObjects.Arc;
    aura?.setPosition(this.x, this.y + 2);
  }
}

