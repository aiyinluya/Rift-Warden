import Phaser from "phaser";
import type { Poolable } from "../ObjectPool";

export type PickupKind = "gem" | "gold" | "hp";

/** 宝石按价值分级贴图：让"这颗宝石值得跑一趟"一眼可见 */
function gemTextureFor(value: number): string {
  if (value >= 8) return "gem_l";
  if (value >= 4) return "gem_m";
  return "gem_s";
}

const TEXTURE: Record<PickupKind, string> = {
  gem: "gem_s",
  gold: "gold",
  hp: "hp_orb",
};

/** 统一掉落物，对象池复用，旋转在 update 内驱动（无 tween） */
export class Pickup extends Phaser.Physics.Arcade.Sprite
  implements Poolable
{
  kind!: PickupKind;
  value = 0;
  /** 磁吸归属：被谁吸走就归谁结算（双人模式下血球按归属回血） */
  owner: "p1" | "p2" = "p1";
  private magnetized = false;
  private spinSpeed = 0;

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, "gem_s");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.disableBody(true, true);
    this.setDepth(3);
  }

  spawn(x: number, y: number, kind: PickupKind, value: number): void {
    this.kind = kind;
    this.value = value;
    this.magnetized = false;
    this.spinSpeed =
      Phaser.Math.FloatBetween(2.5, 4.5) * (Math.random() < 0.5 ? -1 : 1);
    const tex = kind === "gem" ? gemTextureFor(value) : TEXTURE[kind];
    this.setTexture(tex)
      .setScale(kind === "hp" ? 1.1 : 1)
      .setAlpha(1)
      .setPosition(x, y)
      .setActive(true)
      .setVisible(true);
    this.enableBody(false, x, y, true, true);
    this.setVelocity(
      Phaser.Math.Between(-45, 45),
      Phaser.Math.Between(-65, -25),
    );
  }

  onRecycle(): void {
    // 场景 SHUTDOWN 时物理 body 可能已被 Phaser 拆除，需守卫避免崩溃
    if (this.body) this.disableBody(true, true);
    this.setActive(false).setVisible(false);
    this.magnetized = false;
  }

  updateMagnet(
    px: number,
    py: number,
    range: number,
    deltaMs: number,
    owner: "p1" | "p2" = "p1",
  ): void {
    this.owner = owner;
    this.angle += this.spinSpeed * (deltaMs / 1000) * 60;
    const dist = Phaser.Math.Distance.Between(this.x, this.y, px, py);
    if (!this.magnetized && dist <= range) this.magnetized = true;
    if (!this.magnetized) return;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, px, py);
    const speed = 300 + Math.max(0, range - dist) * 1.8;
    this.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
  }
}
