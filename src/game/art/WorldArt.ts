import Phaser from "phaser";
import { ZONES } from "../config";

/**
 * 世界环境纹理 v3：
 * - 四大生物群系各有专属地砖 + 三种点缀装饰（翠影林地/赤岩焦土/幽蓝冰原/虚空裂界）
 * - 场景道具（石柱/水晶/裂隙/骸骨）重绘，更精致、有落地感
 * - 掉落物按价值分级（小/中/大宝石、金币、血球），带辉光底
 * - 中央封印广场 + 通用柔光贴图（光照/氛围用）
 * 全部程序化生成，无外部素材。
 */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function commit(scene: Phaser.Scene, key: string, c: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, c);
}

/** 可复现的伪随机，让地砖噪点每次生成一致 */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// ── 生物群系地砖：底色 + 双向材质噪点 + 亮斑 + 细缝 ────────────────
function zoneGroundTile(
  ctx: CanvasRenderingContext2D,
  T: number,
  seed: number,
  ground: string,
  groundHi: string,
  accent: string,
): void {
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, T, T);
  const rnd = rng(seed);
  // 明暗噪点：材质起伏
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = rgba(groundHi, rnd() * 0.22);
    ctx.fillRect(Math.floor(rnd() * T), Math.floor(rnd() * T), 1 + Math.floor(rnd() * 2), 1);
  }
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(6,8,16,${0.1 + rnd() * 0.14})`;
    ctx.fillRect(Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 2);
  }
  // 少量亮斑：让地面有反光点
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = rgba(accent, 0.14 + rnd() * 0.12);
    ctx.fillRect(Math.floor(rnd() * T), Math.floor(rnd() * T), 1, 1);
  }
  // 仅右/下暗缝：拼合后是细微石缝而非刺眼网格
  ctx.strokeStyle = "rgba(6,8,16,0.55)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(T - 0.5, 0);
  ctx.lineTo(T - 0.5, T);
  ctx.moveTo(0, T - 0.5);
  ctx.lineTo(T, T - 0.5);
  ctx.stroke();
}

// ── 各群系点缀装饰（16~48px，纯装饰不碰撞）────────────────────────
function decorGroveGrass(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(20, 14);
  ctx.strokeStyle = "#3f7a3a";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  for (const [x0, y0, x1, y1] of [
    [3, 13, 1, 4], [6, 13, 5, 2], [9, 13, 9, 1], [12, 13, 13, 3], [16, 13, 18, 5],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 - 1, (y0 + y1) / 2, x1, y1);
    ctx.stroke();
  }
  ctx.strokeStyle = "#5e9c54";
  ctx.beginPath();
  ctx.moveTo(6, 13);
  ctx.lineTo(5, 3);
  ctx.moveTo(12, 13);
  ctx.lineTo(13, 4);
  ctx.stroke();
  commit(scene, "decor_grove_1", c);
}

function decorGroveFlower(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(16, 16);
  ctx.strokeStyle = "#3f7a3a";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(8, 15);
  ctx.lineTo(8, 8);
  ctx.stroke();
  // 发光小花
  const g = ctx.createRadialGradient(8, 6, 0.5, 8, 6, 6);
  g.addColorStop(0, "rgba(190,255,160,0.9)");
  g.addColorStop(0.4, "rgba(140,220,110,0.5)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = "#d8ffb0";
  for (const [px, py] of [[8, 3], [11, 6], [8, 9], [5, 6]] as const) {
    ctx.beginPath();
    ctx.arc(px, py, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#fffde8";
  ctx.beginPath();
  ctx.arc(8, 6, 1.4, 0, Math.PI * 2);
  ctx.fill();
  commit(scene, "decor_grove_2", c);
}

function decorGroveBush(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(28, 20);
  ctx.fillStyle = "#1e3220";
  ctx.beginPath();
  ctx.ellipse(14, 14, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2c4227";
  ctx.beginPath();
  ctx.ellipse(10, 11, 6, 4.5, 0, 0, Math.PI * 2);
  ctx.ellipse(18, 11, 6, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3f5e35";
  ctx.beginPath();
  ctx.ellipse(11, 9.5, 3, 2.4, 0, 0, Math.PI * 2);
  ctx.ellipse(18, 10, 2.6, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  commit(scene, "decor_grove_3", c);
}

function decorEmberCrack(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(34, 16);
  ctx.strokeStyle = "rgba(10,4,2,0.9)";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(2, 12);
  ctx.lineTo(12, 8);
  ctx.lineTo(20, 11);
  ctx.lineTo(32, 5);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,122,60,0.85)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(2, 12);
  ctx.lineTo(12, 8);
  ctx.lineTo(20, 11);
  ctx.lineTo(32, 5);
  ctx.stroke();
  const g = ctx.createRadialGradient(20, 9, 1, 20, 9, 14);
  g.addColorStop(0, "rgba(255,140,60,0.35)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 34, 16);
  commit(scene, "decor_ember_1", c);
}

function decorEmberRock(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(24, 18);
  ctx.fillStyle = "#3a2820";
  ctx.beginPath();
  ctx.ellipse(12, 13, 9, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4c352a";
  ctx.beginPath();
  ctx.ellipse(12, 11, 7, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5e4433";
  ctx.beginPath();
  ctx.ellipse(10, 10, 3, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // 余烬光点
  ctx.fillStyle = "rgba(255,150,70,0.9)";
  ctx.fillRect(9, 9, 1.4, 1.4);
  ctx.fillRect(15, 11, 1.4, 1.4);
  commit(scene, "decor_ember_2", c);
}

function decorEmberStump(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(20, 22);
  ctx.fillStyle = "#241711";
  ctx.fillRect(6, 6, 8, 14);
  ctx.fillStyle = "#38251a";
  ctx.fillRect(6, 6, 3, 14);
  ctx.fillStyle = "#191008";
  ctx.beginPath();
  ctx.ellipse(10, 6, 5, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#4c352a";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(10, 6, 3, 1.4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,120,50,0.7)";
  ctx.fillRect(9, 7, 2, 1.4);
  commit(scene, "decor_ember_3", c);
}

function decorFrostShard(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(18, 22);
  ctx.fillStyle = "#3a5a7e";
  ctx.beginPath();
  ctx.moveTo(6, 20);
  ctx.lineTo(9, 2);
  ctx.lineTo(12, 20);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#5a86b8";
  ctx.beginPath();
  ctx.moveTo(9, 20);
  ctx.lineTo(9, 2);
  ctx.lineTo(12, 20);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#b8dcff";
  ctx.beginPath();
  ctx.moveTo(9, 4);
  ctx.lineTo(10.5, 10);
  ctx.lineTo(9, 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(230,246,255,0.85)";
  ctx.fillRect(8.4, 3, 1.2, 5);
  commit(scene, "decor_frost_1", c);
}

function decorFrostSnow(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(26, 12);
  ctx.fillStyle = "rgba(160,200,240,0.28)";
  ctx.beginPath();
  ctx.ellipse(13, 8, 12, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(220,240,255,0.4)";
  ctx.beginPath();
  ctx.ellipse(13, 7, 8, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  for (const [px, py] of [[8, 6], [16, 7], [12, 8], [20, 6]] as const) {
    ctx.fillRect(px, py, 1.4, 1.4);
  }
  commit(scene, "decor_frost_2", c);
}

function decorFrostCrack(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(30, 18);
  ctx.strokeStyle = "rgba(170,215,255,0.5)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(2, 4);
  ctx.lineTo(10, 9);
  ctx.lineTo(16, 6);
  ctx.lineTo(24, 12);
  ctx.lineTo(28, 10);
  ctx.moveTo(10, 9);
  ctx.lineTo(8, 16);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(2, 4);
  ctx.lineTo(10, 9);
  ctx.lineTo(16, 6);
  ctx.stroke();
  commit(scene, "decor_frost_3", c);
}

function decorVoidRune(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(18, 24);
  ctx.fillStyle = "#2e2446";
  ctx.fillRect(6, 4, 6, 18);
  ctx.fillStyle = "#3c2f5e";
  ctx.fillRect(6, 4, 2.4, 18);
  ctx.fillStyle = "#191228";
  ctx.fillRect(4, 22, 10, 2);
  // 发光符文
  const g = ctx.createRadialGradient(9, 12, 1, 9, 12, 9);
  g.addColorStop(0, "rgba(180,130,255,0.5)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 18, 24);
  ctx.fillStyle = "#c9a2ff";
  ctx.fillRect(8, 8, 2, 3);
  ctx.fillRect(6.5, 12, 5, 1.6);
  ctx.fillRect(8, 15, 2, 4);
  commit(scene, "decor_void_1", c);
}

function decorVoidMotes(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(28, 22);
  const g = ctx.createRadialGradient(14, 11, 1, 14, 11, 12);
  g.addColorStop(0, "rgba(160,110,255,0.3)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 28, 22);
  ctx.fillStyle = "rgba(210,180,255,0.9)";
  for (const [px, py, r] of [[9, 8, 1.6], [18, 6, 1.3], [14, 13, 1.8], [21, 14, 1.1], [7, 15, 1.1]] as const) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,244,255,0.95)";
  ctx.fillRect(13, 12, 1.2, 1.2);
  ctx.fillRect(8, 7, 1.2, 1.2);
  commit(scene, "decor_void_2", c);
}

function decorVoidEye(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(26, 16);
  ctx.strokeStyle = "rgba(120,80,200,0.5)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(13, 8, 10, 5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(90,50,170,0.35)";
  ctx.beginPath();
  ctx.ellipse(13, 8, 9.5, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c9a2ff";
  ctx.beginPath();
  ctx.ellipse(13, 8, 3, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#241638";
  ctx.beginPath();
  ctx.ellipse(13, 8, 1.4, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  commit(scene, "decor_void_3", c);
}

// ── 中央封印广场：出生点的仪式感 ─────────────────────────────────
function createPlazaSeal(scene: Phaser.Scene): void {
  const S = 320;
  const [c, ctx] = canvas(S, S);
  const cx = S / 2;
  const glow = ctx.createRadialGradient(cx, cx, 30, cx, cx, 160);
  glow.addColorStop(0, "rgba(106,92,255,0.22)");
  glow.addColorStop(0.7, "rgba(106,92,255,0.08)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = "rgba(157,140,255,0.5)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cx, 120, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(125,240,255,0.4)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cx, 96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(157,140,255,0.35)";
  ctx.beginPath();
  ctx.arc(cx, cx, 60, 0, Math.PI * 2);
  ctx.stroke();
  // 内接多边形法阵
  for (const sides of [3, 5]) {
    ctx.strokeStyle = sides === 3 ? "rgba(255,214,106,0.3)" : "rgba(125,240,255,0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2 - Math.PI / 2 + (sides === 5 ? 0.3 : 0);
      const px = cx + Math.cos(a) * 88;
      const py = cx + Math.sin(a) * 88;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // 环绕符文点
  ctx.fillStyle = "rgba(125,240,255,0.8)";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.fillRect(cx + Math.cos(a) * 120 - 1.5, cx + Math.sin(a) * 120 - 1.5, 3, 3);
  }
  ctx.fillStyle = "rgba(255,214,106,0.9)";
  ctx.fillRect(cx - 2, cx - 2, 4, 4);
  commit(scene, "plaza_seal", c);
}

// ── 通用柔光贴图：光照 / 辉光 / 氛围粒子的基底 ─────────────────────
function createSoftGlow(scene: Phaser.Scene): void {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(255,255,255,0.85)");
  g.addColorStop(0.35, "rgba(255,255,255,0.28)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  commit(scene, "soft_glow", c);
}

// ── 掉落物：按价值分级的宝石 + 金币 + 血球 ─────────────────────────
function gemTexture(scene: Phaser.Scene, key: string, size: number, core: string, hi: string, dark: string): void {
  const [c, ctx] = canvas(size, size);
  const cx = size / 2;
  const r = size * 0.62;
  const glowC = ctx.createRadialGradient(cx, cx, 1, cx, cx, r);
  glowC.addColorStop(0, `${core}55`);
  glowC.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glowC;
  ctx.fillRect(0, 0, size, size);
  const hw = size * 0.36;
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.08);
  ctx.lineTo(cx + hw, cx);
  ctx.lineTo(cx, size * 0.92);
  ctx.lineTo(cx - hw, cx);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.08);
  ctx.lineTo(cx + hw, cx);
  ctx.lineTo(cx, cx);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = hi;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.12);
  ctx.lineTo(cx + hw * 0.55, cx - size * 0.04);
  ctx.lineTo(cx, cx - size * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = dark;
  ctx.fillRect(cx - hw, cx + 0.5, hw * 2, Math.max(1, size * 0.06));
  commit(scene, key, c);
}

function createGold(scene: Phaser.Scene): void {
  const S = 18;
  const [c, ctx] = canvas(S, S);
  const cx = S / 2;
  const glowC = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
  glowC.addColorStop(0, "rgba(255,200,80,0.4)");
  glowC.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glowC;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = "#8a5a16";
  ctx.beginPath();
  ctx.arc(cx, cx, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffd66a";
  ctx.beginPath();
  ctx.arc(cx, cx, 5.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff0b8";
  ctx.beginPath();
  ctx.arc(cx - 1.5, cx - 1.5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#b8862a";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cx, 3.4, 0, Math.PI * 2);
  ctx.stroke();
  commit(scene, "gold", c);
}

function createHealthOrb(scene: Phaser.Scene): void {
  const S = 20;
  const [c, ctx] = canvas(S, S);
  const cx = S / 2;
  const glowC = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
  glowC.addColorStop(0, "rgba(255,80,120,0.42)");
  glowC.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glowC;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = "#c81e45";
  ctx.beginPath();
  ctx.moveTo(cx, 17);
  ctx.bezierCurveTo(0, 9, 3, 2, cx, 7);
  ctx.bezierCurveTo(17, 2, 20, 9, cx, 17);
  ctx.fill();
  ctx.fillStyle = "#ff4d6d";
  ctx.beginPath();
  ctx.moveTo(cx, 16);
  ctx.bezierCurveTo(3, 9, 5, 4, cx, 8);
  ctx.bezierCurveTo(15, 4, 17, 9, cx, 16);
  ctx.fill();
  ctx.fillStyle = "#ffc2d0";
  ctx.fillRect(cx - 3, 7, 2, 2);
  commit(scene, "hp_orb", c);
}

// ── 场景道具 v3 ──────────────────────────────────────────────────

/** 符文石柱：高残柱 + 缠绕辉光符文 + 底座碎砖，40×56 */
function createPillar(scene: Phaser.Scene): void {
  const W = 40;
  const H = 56;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  // 底座
  ctx.fillStyle = "#181d2e";
  ctx.beginPath();
  ctx.ellipse(cx, H - 7, 15, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#232b42";
  ctx.beginPath();
  ctx.ellipse(cx, H - 9, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 柱身
  ctx.fillStyle = "#2a2f48";
  ctx.fillRect(cx - 8, 10, 16, 38);
  ctx.fillStyle = "#3a4160";
  ctx.fillRect(cx - 8, 10, 6, 38);
  ctx.fillStyle = "#1c2034";
  ctx.fillRect(cx + 4, 10, 4, 38);
  // 顶部残缺
  ctx.fillStyle = "#161a2a";
  ctx.beginPath();
  ctx.moveTo(cx - 9, 12);
  ctx.lineTo(cx - 9, 4);
  ctx.lineTo(cx - 3, 7);
  ctx.lineTo(cx + 2, 3);
  ctx.lineTo(cx + 8, 8);
  ctx.lineTo(cx + 9, 12);
  ctx.closePath();
  ctx.fill();
  // 柱身凹槽
  ctx.fillStyle = "rgba(10,14,26,0.6)";
  ctx.fillRect(cx - 3, 14, 1.6, 30);
  // 发光符文串
  const glow = ctx.createRadialGradient(cx, 26, 2, cx, 26, 18);
  glow.addColorStop(0, "rgba(125,240,255,0.3)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(125,240,255,0.9)";
  ctx.fillRect(cx - 1.4, 18, 2.8, 2.8);
  ctx.fillRect(cx - 4, 24, 8, 2);
  ctx.fillRect(cx - 1.4, 29, 2.8, 5);
  ctx.fillStyle = "rgba(125,240,255,0.35)";
  ctx.fillRect(cx - 5, 16, 10, 20);
  // 底部碎砖
  ctx.fillStyle = "#1f2537";
  ctx.fillRect(cx - 12, H - 5, 6, 3);
  ctx.fillRect(cx + 7, H - 4, 5, 2.4);
  commit(scene, "prop_pillar", c);
}

/** 奥术水晶：多面紫晶簇 + 内部光核，36×44 */
function createCrystal(scene: Phaser.Scene): void {
  const W = 36;
  const H = 44;
  const [c, ctx] = canvas(W, H);
  const glow = ctx.createRadialGradient(18, 28, 2, 18, 28, 20);
  glow.addColorStop(0, "rgba(150,110,255,0.4)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const shard = (x: number, base: number, w: number, h: number, light: string, dark: string) => {
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x + w / 2, base - h);
    ctx.lineTo(x + w, base);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, base);
    ctx.lineTo(x + w / 2, base - h);
    ctx.lineTo(x + w, base);
    ctx.closePath();
    ctx.fill();
  };
  shard(4, 37, 10, 22, "#a988ff", "#4e3090");
  shard(12, 38, 13, 30, "#cdb8ff", "#6a46c0");
  shard(24, 37, 8, 16, "#b79bff", "#5a3aa0");
  // 内核光
  ctx.fillStyle = "rgba(240,230,255,0.95)";
  ctx.fillRect(17, 14, 2, 9);
  ctx.fillRect(15.5, 18, 5, 2);
  // 底部碎晶
  ctx.fillStyle = "#3c2a70";
  ctx.beginPath();
  ctx.moveTo(2, 40);
  ctx.lineTo(6, 33);
  ctx.lineTo(10, 40);
  ctx.closePath();
  ctx.fill();
  commit(scene, "prop_crystal", c);
}

/** 骸骨堆：头骨 + 肋骨散落，34×20 */
function createBones(scene: Phaser.Scene): void {
  const [c, ctx] = canvas(34, 20);
  ctx.strokeStyle = "#cfc9b8";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(4, 15);
  ctx.lineTo(26, 8);
  ctx.moveTo(7, 9);
  ctx.lineTo(24, 15);
  ctx.stroke();
  ctx.fillStyle = "#e6e0d0";
  ctx.beginPath();
  ctx.arc(26, 7, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#222018";
  ctx.fillRect(25, 6, 1.4, 1.4);
  ctx.fillRect(27, 6, 1.4, 1.4);
  ctx.fillStyle = "#b8b2a2";
  ctx.fillRect(12, 14, 7, 1.6);
  ctx.fillRect(16, 11, 1.6, 7);
  ctx.strokeStyle = "#9a9484";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(8, 16);
  ctx.lineTo(18, 13);
  ctx.stroke();
  commit(scene, "prop_bones", c);
}

/** 次级裂隙：锯齿地缝 + 内部深渊光 + 边缘熔纹，52×30 */
function createRift(scene: Phaser.Scene): void {
  const W = 52;
  const H = 30;
  const [c, ctx] = canvas(W, H);
  // 深渊内芯
  ctx.fillStyle = "#0a0618";
  ctx.beginPath();
  ctx.moveTo(2, 24);
  ctx.lineTo(14, 15);
  ctx.lineTo(26, 20);
  ctx.lineTo(40, 9);
  ctx.lineTo(50, 14);
  ctx.lineTo(38, 22);
  ctx.lineTo(24, 18);
  ctx.lineTo(12, 25);
  ctx.closePath();
  ctx.fill();
  // 内部辉光
  const glow = ctx.createRadialGradient(26, 16, 2, 26, 16, 22);
  glow.addColorStop(0, "rgba(176,107,255,0.5)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // 边缘熔纹
  ctx.strokeStyle = "#b06bff";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(2, 24);
  ctx.lineTo(14, 15);
  ctx.lineTo(26, 20);
  ctx.lineTo(40, 9);
  ctx.lineTo(50, 14);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,200,255,0.7)";
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(14, 15);
  ctx.lineTo(26, 20);
  ctx.lineTo(40, 9);
  ctx.stroke();
  ctx.fillStyle = "rgba(220,180,255,0.95)";
  ctx.fillRect(13, 14, 2.2, 2.2);
  ctx.fillRect(25, 19, 2.2, 2.2);
  ctx.fillRect(39, 8, 2.2, 2.2);
  commit(scene, "prop_rift", c);
}

// ── 屏幕层 ──────────────────────────────────────────────────────

function createVignette(scene: Phaser.Scene): void {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, S * 0.34, S / 2, S / 2, S * 0.72);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(2,3,10,0.75)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  commit(scene, "vignette", c);
}

/** 低血量危险暗角：边缘红色脉冲底图（透明度由 HUD 控制） */
function createDangerVignette(scene: Phaser.Scene): void {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.74);
  grad.addColorStop(0, "rgba(255,40,70,0)");
  grad.addColorStop(0.72, "rgba(255,40,70,0.05)");
  grad.addColorStop(1, "rgba(255,30,60,0.8)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  commit(scene, "danger_vignette", c);
}

/** 旧版通用地面砖（商店/帮助底图兜底仍引用） */
function createLegacyTile(scene: Phaser.Scene): void {
  const T = 64;
  const [c, ctx] = canvas(T, T);
  zoneGroundTile(ctx, T, 7, "#121830", "#1a2342", "#2a3a6e");
  commit(scene, "floor_tile", c);
}

export function createWorldTextures(scene: Phaser.Scene): void {
  // 四大群系地砖与装饰
  const decorFns: ((s: Phaser.Scene) => void)[][] = [
    [decorGroveGrass, decorGroveFlower, decorGroveBush],
    [decorEmberCrack, decorEmberRock, decorEmberStump],
    [decorFrostShard, decorFrostSnow, decorFrostCrack],
    [decorVoidRune, decorVoidMotes, decorVoidEye],
  ];
  ZONES.forEach((z, i) => {
    const T = 64;
    const [c, ctx] = canvas(T, T);
    zoneGroundTile(ctx, T, 11 + i * 97, z.ground, z.groundHi, z.accent);
    commit(scene, `ground_${z.id}`, c);
    decorFns[i].forEach((fn) => fn(scene));
  });

  createLegacyTile(scene);
  createPlazaSeal(scene);
  createSoftGlow(scene);
  createVignette(scene);
  createDangerVignette(scene);
  // 分级宝石：小(绿)/中(青)/大(紫粉)
  gemTexture(scene, "gem_s", 14, "#2fd68f", "#b8ffe0", "#157a52");
  gemTexture(scene, "gem_m", 18, "#3cc8e8", "#c8f6ff", "#1a7a94");
  gemTexture(scene, "gem_l", 24, "#c86bff", "#f0daff", "#6a2aa0");
  createGold(scene);
  createHealthOrb(scene);
  createPillar(scene);
  createCrystal(scene);
  createBones(scene);
  createRift(scene);
}
