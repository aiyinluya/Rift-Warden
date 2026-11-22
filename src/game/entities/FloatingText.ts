import Phaser from "phaser";
import { PALETTE } from "../theme";

/**
 * 飘字对象池：预分配固定数量 Text 循环复用，杜绝高射速下的
 * Text 对象与 tween 频繁创建。伤害/治疗/金币提示共用。
 */
export class FloatingTextPool {
  private pool: Phaser.GameObjects.Text[] = [];
  private cursor = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    size = 36,
  ) {
    for (let i = 0; i < size; i++) {
      const t = scene.add
        .text(-100, -100, "", {})
        .setDepth(40)
        .setVisible(false);
      this.pool.push(t);
    }
  }

  private next(): Phaser.GameObjects.Text {
    const t = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    this.scene.tweens.killTweensOf(t);
    return t;
  }

  damage(x: number, y: number, value: number, crit: boolean): void {
    const t = this.next();
    t.setOrigin(0)
      .setText(crit ? `${value}!` : String(value))
      .setPosition(x + Phaser.Math.Between(-6, 6), y - 12)
      .setAlpha(1)
      .setScale(1)
      .setVisible(true)
      .setStyle({
        fontFamily: "'Press Start 2P', monospace",
        fontSize: crit ? "15px" : "10px",
        color: crit ? PALETTE.gold : "#ffe9b0",
        stroke: PALETTE.void,
        strokeThickness: crit ? 4 : 2,
      });
    this.scene.tweens.add({
      targets: t,
      y: y - (crit ? 46 : 32),
      alpha: 0,
      scale: crit ? 1.25 : 1,
      duration: crit ? 620 : 480,
      ease: "Cubic.easeOut",
      onComplete: () => t.setVisible(false),
    });
  }

  info(
    x: number,
    y: number,
    label: string,
    color: string = PALETTE.xp,
  ): void {
    const t = this.next();
    t.setOrigin(0.5)
      .setText(label)
      .setPosition(x, y)
      .setAlpha(1)
      .setScale(1)
      .setVisible(true)
      .setStyle({
        fontFamily: "'ZCOOL KuaiLe', sans-serif",
        fontSize: "16px",
        color,
        stroke: PALETTE.void,
        strokeThickness: 3,
      });
    this.scene.tweens.add({
      targets: t,
      y: y - 30,
      alpha: 0,
      duration: 800,
      onComplete: () => t.setVisible(false),
    });
  }
}
