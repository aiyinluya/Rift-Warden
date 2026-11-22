import Phaser from "phaser";

/**
 * 程序化图标：圆角底板 + 几何符号，生成 32×32 纹理。
 * 武器/被动/进化统一走这里，保证 HUD 与升级卡视觉一致。
 */
const ICON = 32;

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = ICON;
  canvas.height = ICON;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function roundedPlate(
  ctx: CanvasRenderingContext2D,
  base: string,
  rim: string,
): void {
  ctx.fillStyle = "#0e1428";
  ctx.beginPath();
  ctx.roundRect(1, 1, ICON - 2, ICON - 2, 7);
  ctx.fill();
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.roundRect(3, 3, ICON - 6, ICON - 6, 5);
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(3, 3, ICON - 6, ICON - 6, 5);
  ctx.stroke();
}

function finish(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement,
): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
}

/** 画一个居中几何符号的通用入口 */
function symbol(
  ctx: CanvasRenderingContext2D,
  draw: (c: CanvasRenderingContext2D) => void,
): void {
  ctx.save();
  ctx.translate(ICON / 2, ICON / 2);
  draw(ctx);
  ctx.restore();
}

const WEAPON_ICONS: Record<string, (c: CanvasRenderingContext2D) => void> = {
  arcaneBolt: (c) => {
    c.fillStyle = "#bff3ff";
    c.beginPath();
    c.moveTo(0, -9);
    c.lineTo(6, 0);
    c.lineTo(0, 9);
    c.lineTo(-6, 0);
    c.closePath();
    c.fill();
    c.fillStyle = "#5ce1ff";
    c.fillRect(-2, -2, 4, 4);
  },
  orbitingWard: (c) => {
    c.strokeStyle = "#d6c4ff";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, 8, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#b46bff";
    c.beginPath();
    c.arc(0, -8, 3, 0, Math.PI * 2);
    c.arc(8, 0, 3, 0, Math.PI * 2);
    c.fill();
  },
  chainLightning: (c) => {
    c.fillStyle = "#fff6a8";
    c.beginPath();
    c.moveTo(2, -10);
    c.lineTo(-4, 0);
    c.lineTo(0, 0);
    c.lineTo(-2, 10);
    c.lineTo(5, -2);
    c.lineTo(1, -2);
    c.closePath();
    c.fill();
  },
  flameNova: (c) => {
    c.strokeStyle = "#ffd0a8";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, 9, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#ff7a3c";
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.fill();
  },
  throwingKnife: (c) => {
    c.fillStyle = "#bdf5d8";
    c.save();
    c.rotate(Math.PI / 4);
    c.fillRect(-1.5, -9, 3, 14);
    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(3, -7);
    c.lineTo(-3, -7);
    c.closePath();
    c.fill();
    c.restore();
  },
  holyCross: (c) => {
    c.fillStyle = "#fff2b0";
    c.fillRect(-2.5, -9, 5, 18);
    c.fillRect(-9, -2.5, 18, 5);
    c.fillStyle = "#ffd66a";
    c.fillRect(-2.5, -2.5, 5, 5);
  },
  thunderBomb: (c) => {
    c.fillStyle = "#ffb054";
    c.beginPath();
    c.arc(0, 2, 7, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#ffe08a";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(3, -4);
    c.lineTo(7, -9);
    c.stroke();
    c.fillStyle = "#fff27a";
    c.beginPath();
    c.arc(8, -10, 2.2, 0, Math.PI * 2);
    c.fill();
  },
};

const PASSIVE_ICONS: Record<string, (c: CanvasRenderingContext2D) => void> = {
  might: (c) => {
    c.fillStyle = "#ffb0a4";
    c.beginPath();
    c.moveTo(-7, 8);
    c.lineTo(-7, -2);
    c.lineTo(-3, -5);
    c.lineTo(3, -5);
    c.lineTo(7, -2);
    c.lineTo(7, 8);
    c.closePath();
    c.fill();
  },
  haste: (c) => {
    c.fillStyle = "#a8e4ff";
    c.beginPath();
    c.moveTo(1, -9);
    c.lineTo(-5, 1);
    c.lineTo(-1, 1);
    c.lineTo(-1, 9);
    c.lineTo(5, -2);
    c.lineTo(1, -2);
    c.closePath();
    c.fill();
  },
  armor: (c) => {
    c.fillStyle = "#d4ddf0";
    c.beginPath();
    c.moveTo(0, -9);
    c.lineTo(8, -5);
    c.lineTo(8, 3);
    c.quadraticCurveTo(8, 8, 0, 10);
    c.quadraticCurveTo(-8, 8, -8, 3);
    c.lineTo(-8, -5);
    c.closePath();
    c.fill();
    c.fillStyle = "#5a6a92";
    c.fillRect(-1.5, -3, 3, 7);
  },
  magnet: (c) => {
    c.strokeStyle = "#9ff5c4";
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, -2, 6, Math.PI, 0);
    c.stroke();
    c.fillStyle = "#9ff5c4";
    c.fillRect(-7.5, -2, 4, 7);
    c.fillRect(3.5, -2, 4, 7);
  },
  vitality: (c) => {
    c.fillStyle = "#ff8fab";
    c.beginPath();
    c.moveTo(0, 9);
    c.bezierCurveTo(-9, 2, -8, -6, -3, -6);
    c.bezierCurveTo(-1, -6, 0, -4, 0, -2);
    c.bezierCurveTo(0, -4, 1, -6, 3, -6);
    c.bezierCurveTo(8, -6, 9, 2, 0, 9);
    c.fill();
  },
  greed: (c) => {
    c.fillStyle = "#ffe39a";
    c.beginPath();
    c.moveTo(-9, -2);
    c.lineTo(-6, -8);
    c.lineTo(-2, -3);
    c.lineTo(0, -8);
    c.lineTo(2, -3);
    c.lineTo(6, -8);
    c.lineTo(9, -2);
    c.lineTo(9, 4);
    c.lineTo(-9, 4);
    c.closePath();
    c.fill();
  },
  cooldown: (c) => {
    c.fillStyle = "#d9c2ff";
    c.beginPath();
    c.moveTo(-5, -8);
    c.lineTo(5, -8);
    c.lineTo(2, -1);
    c.lineTo(5, 8);
    c.lineTo(-5, 8);
    c.lineTo(-2, -1);
    c.closePath();
    c.fill();
  },
  area: (c) => {
    c.strokeStyle = "#ffc78a";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#ffc78a";
    const corners: [number, number][] = [
      [-9, -9], [9, -9], [-9, 9], [9, 9],
    ];
    for (const [x, y] of corners) {
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  },
  critEye: (c) => {
    c.strokeStyle = "#ffe08a";
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(0, 0, 9, 5.5, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#ff5a8a";
    c.beginPath();
    c.arc(0, 0, 3, 0, Math.PI * 2);
    c.fill();
  },
  leech: (c) => {
    c.fillStyle = "#ff9ab8";
    c.beginPath();
    c.moveTo(-6, -8);
    c.lineTo(-1, 8);
    c.lineTo(-4, 9);
    c.lineTo(-8, -4);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(6, -8);
    c.lineTo(1, 8);
    c.lineTo(4, 9);
    c.lineTo(8, -4);
    c.closePath();
    c.fill();
  },
};

export function createIcons(scene: Phaser.Scene): void {
  for (const [id, draw] of Object.entries(WEAPON_ICONS)) {
    const [canvas, ctx] = makeCanvas();
    roundedPlate(ctx, "#16203f", "#6a5cff");
    symbol(ctx, draw);
    finish(scene, `icon_${id}`, canvas);
  }
  for (const [id, draw] of Object.entries(PASSIVE_ICONS)) {
    const [canvas, ctx] = makeCanvas();
    roundedPlate(ctx, "#1d2a1f", "#46e6a0");
    symbol(ctx, draw);
    finish(scene, `icon_${id}`, canvas);
  }
  // 局外永久强化图标：金框底板（商店卡专用，与局内被动区分）
  const speedBoot = (c: CanvasRenderingContext2D) => {
    c.fillStyle = "#ffe9b0";
    c.beginPath();
    c.moveTo(-5, -8);
    c.lineTo(2, -8);
    c.lineTo(1, -2);
    c.lineTo(7, 3);
    c.lineTo(6, 7);
    c.lineTo(-5, 7);
    c.closePath();
    c.fill();
    c.fillStyle = "#ffb054";
    c.fillRect(-3, 8, 8, 2);
  };
  const META_ICONS: Record<string, (c: CanvasRenderingContext2D) => void> = {
    maxHp: PASSIVE_ICONS.vitality,
    might: PASSIVE_ICONS.might,
    haste: PASSIVE_ICONS.haste,
    speed: speedBoot,
    magnet: PASSIVE_ICONS.magnet,
    greed: PASSIVE_ICONS.greed,
  };
  for (const [id, draw] of Object.entries(META_ICONS)) {
    const [canvas, ctx] = makeCanvas();
    roundedPlate(ctx, "#372f52", "#ffd66a");
    symbol(ctx, draw);
    finish(scene, `meta_${id}`, canvas);
  }
}

export function iconTexture(id: string): string {
  return `icon_${id}`;
}
