import Phaser from "phaser";

/**
 * 投射物纹理 v2：每种武器有独立的法器造型，而非通用圆点。
 * 用离屏 canvas 烘焙辉光，运行时靠 tint 区分进化色，零额外开销。
 */

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function commit(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
}

/** 软辉光底（径向渐变），供发光类投射物垫在像素造型之下 */
function softGlow(
  ctx: CanvasRenderingContext2D,
  c: number,
  r: number,
  core: string,
  edge: string,
): void {
  const grad = ctx.createRadialGradient(c, c, 0, c, c, r);
  grad.addColorStop(0, core);
  grad.addColorStop(0.5, edge);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
}

/** 秘法追踪弹：旋转能量环包裹的符文法核，18×18 */
function arcaneBolt(scene: Phaser.Scene): void {
  const S = 18;
  const [canvas, ctx] = makeCanvas(S);
  const c = S / 2;
  softGlow(ctx, c, c, "rgba(120,220,255,0.55)", "rgba(60,160,255,0.18)");
  // 外环（带缺口，像旋转的符环）
  ctx.strokeStyle = "rgba(190,245,255,0.9)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(c, c, 6.5, 0.4, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, 6.5, Math.PI * 1.7, Math.PI * 2.2);
  ctx.stroke();
  // 法核（菱形水晶）
  ctx.fillStyle = "#eaffff";
  ctx.beginPath();
  ctx.moveTo(c, c - 4);
  ctx.lineTo(c + 3.2, c);
  ctx.lineTo(c, c + 4);
  ctx.lineTo(c - 3.2, c);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#7fe6ff";
  ctx.beginPath();
  ctx.moveTo(c, c - 2.4);
  ctx.lineTo(c + 1.8, c);
  ctx.lineTo(c, c);
  ctx.closePath();
  ctx.fill();
  commit(scene, "bullet", canvas);
}

/** 虚空长矛：横向矛刃 + 长杆 + 辉光，26×12（沿飞行方向旋转） */
function voidLance(scene: Phaser.Scene): void {
  const W = 26;
  const H = 12;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const cy = H / 2;
  softGlow(ctx, W * 0.62, cy, "rgba(150,120,255,0.5)", "rgba(90,70,255,0.16)");
  // 矛刃（右向）
  ctx.fillStyle = "#efe9ff";
  ctx.beginPath();
  ctx.moveTo(W - 2, cy);
  ctx.lineTo(W - 10, cy - 4);
  ctx.lineTo(W - 10, cy + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#b9a6ff";
  ctx.beginPath();
  ctx.moveTo(W - 3, cy);
  ctx.lineTo(W - 10, cy - 4);
  ctx.lineTo(W - 10, cy);
  ctx.closePath();
  ctx.fill();
  // 矛杆
  ctx.fillStyle = "#5a4a9c";
  ctx.fillRect(2, cy - 1.2, W - 12, 2.4);
  ctx.fillStyle = "#8a76d8";
  ctx.fillRect(2, cy - 1.2, W - 12, 1);
  // 尾羽
  ctx.fillStyle = "#7a64d8";
  ctx.fillRect(1, cy - 3, 2, 6);
  commit(scene, "bullet_lance", canvas);
}

/** 回旋飞刀：双刃匕首带护手与握柄，20×10 */
function throwingKnife(scene: Phaser.Scene): void {
  const W = 20;
  const H = 10;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const cy = H / 2;
  softGlow(ctx, W * 0.55, cy, "rgba(140,255,200,0.4)", "rgba(80,220,160,0.14)");
  // 锋刃
  ctx.fillStyle = "#eafff3";
  ctx.beginPath();
  ctx.moveTo(W - 2, cy);
  ctx.lineTo(7, cy - 3.2);
  ctx.lineTo(7, cy + 3.2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#9be8c0";
  ctx.beginPath();
  ctx.moveTo(W - 2, cy);
  ctx.lineTo(7, cy + 3.2);
  ctx.lineTo(7, cy);
  ctx.closePath();
  ctx.fill();
  // 护手
  ctx.fillStyle = "#c9a24b";
  ctx.fillRect(5, cy - 4, 2, 8);
  // 握柄
  ctx.fillStyle = "#6a4220";
  ctx.fillRect(2, cy - 1.4, 3, 2.8);
  ctx.fillStyle = "#ffd66a";
  ctx.fillRect(1, cy - 2, 1.6, 4);
  commit(scene, "knife", canvas);
}

/** 守护法球：刻纹发光球，供环绕法球使用，14×14 */
function wardOrb(scene: Phaser.Scene): void {
  const S = 14;
  const [canvas, ctx] = makeCanvas(S);
  const c = S / 2;
  softGlow(ctx, c, c, "rgba(190,160,255,0.55)", "rgba(120,90,255,0.18)");
  ctx.fillStyle = "#d9ccff";
  ctx.beginPath();
  ctx.arc(c, c, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#9d7bff";
  ctx.beginPath();
  ctx.arc(c, c + 1, 3.4, 0, Math.PI * 2);
  ctx.fill();
  // 刻纹十字
  ctx.strokeStyle = "#f2ecff";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(c, c - 2.6);
  ctx.lineTo(c, c + 2.6);
  ctx.moveTo(c - 2.6, c);
  ctx.lineTo(c + 2.6, c);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(c - 1, c - 2, 1.6, 1.6);
  commit(scene, "ward_orb", canvas);
}

export function createProjectileTextures(scene: Phaser.Scene): void {
  arcaneBolt(scene);
  voidLance(scene);
  throwingKnife(scene);
  wardOrb(scene);
}
