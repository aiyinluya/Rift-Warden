import Phaser from "phaser";
import { PALETTE } from "./theme";

/**
 * 左下虚拟摇杆：仅在触摸设备显示。
 * 输出归一化方向向量给 Player。
 */
export class Joystick {
  private base: Phaser.GameObjects.Arc;
  private knob: Phaser.GameObjects.Arc;
  private activePointer: Phaser.Input.Pointer | null = null;
  private readonly originX: number;
  private readonly originY: number;
  private readonly radius = 46;
  vector: { x: number; y: number } | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.originX = 96;
    this.originY = scene.scale.height - 96;
    this.base = scene.add
      .circle(this.originX, this.originY, this.radius, 0x1a2342, 0.35)
      .setStrokeStyle(2, 0x6a5cff, 0.7)
      .setDepth(60)
      .setScrollFactor(0);
    this.knob = scene.add
      .circle(this.originX, this.originY, 20, 0x6a5cff, 0.65)
      .setDepth(61)
      .setScrollFactor(0);
    const isTouch =
      scene.sys.game.device.input.touch ||
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0;
    this.setVisible(isTouch);

    scene.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      // 只响应左半屏触摸，避免与 UI 点击冲突
      if (p.x < scene.scale.width / 2) this.attach(p);
    });
    scene.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (p === this.activePointer) this.drag(p);
    });
    scene.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      if (p === this.activePointer) this.release();
    });
    scene.input.on("pointerupoutside", (p: Phaser.Input.Pointer) => {
      if (p === this.activePointer) this.release();
    });
  }

  private setVisible(v: boolean): void {
    this.base.setVisible(v);
    this.knob.setVisible(v);
  }

  private attach(p: Phaser.Input.Pointer): void {
    this.activePointer = p;
    this.base.setPosition(p.x, p.y);
    this.knob.setPosition(p.x, p.y);
    this.drag(p);
  }

  private drag(p: Phaser.Input.Pointer): void {
    const dx = p.x - this.base.x;
    const dy = p.y - this.base.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.radius);
    const angle = Math.atan2(dy, dx);
    const kx = this.base.x + Math.cos(angle) * clamped;
    const ky = this.base.y + Math.sin(angle) * clamped;
    this.knob.setPosition(kx, ky);
    if (dist > 8) {
      this.vector = {
        x: Math.cos(angle) * (clamped / this.radius),
        y: Math.sin(angle) * (clamped / this.radius),
      };
    } else {
      this.vector = null;
    }
  }

  private release(): void {
    this.activePointer = null;
    this.vector = null;
    this.base.setPosition(this.originX, this.scene.scale.height - 96);
    this.knob.setPosition(this.originX, this.scene.scale.height - 96);
  }

  destroy(): void {
    this.base.destroy();
    this.knob.destroy();
  }
}

export const JOYSTICK_COLOR = PALETTE.arcane;
