import Phaser from "phaser";

/**
 * 程序化像素美术管线 v2：
 * SpriteBuilder 在 32×32（Boss 48×48）网格上用矩形/椭圆/线条原语叠色，
 * 支持四级明暗与自动描边，最后离屏 canvas → Phaser 纹理。
 * 纹理 key 与旧版保持一致，实体层代码无需改动。
 */

type RGB = string;

class Grid {
  private readonly cells: (RGB | null)[];
  constructor(readonly n: number) {
    this.cells = new Array<RGB | null>(n * n).fill(null);
  }
  private in(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.n && y < this.n;
  }
  set(x: number, y: number, c: RGB): void {
    x = Math.round(x);
    y = Math.round(y);
    if (this.in(x, y)) this.cells[y * this.n + x] = c;
  }
  get(x: number, y: number): RGB | null {
    if (!this.in(x, y)) return null;
    return this.cells[y * this.n + x];
  }
  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  /** 实心椭圆（含圆） */
  disc(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x - cx + 0.5) / rx;
        const dy = (y - cy + 0.5) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
    }
  }
  /** 圆环描边 */
  ring(cx: number, cy: number, r: number, c: RGB): void {
    for (let a = 0; a < Math.PI * 2; a += 0.05)
      this.set(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.set(x, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
  /** 自动 1px 深色描边：透明格且四邻有颜色 */
  outline(c: RGB): void {
    const border: [number, number][] = [];
    for (let y = 0; y < this.n; y++) {
      for (let x = 0; x < this.n; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x + 1, y) ||
          this.get(x - 1, y) ||
          this.get(x, y + 1) ||
          this.get(x, y - 1)
        )
          border.push([x, y]);
      }
    }
    for (const [x, y] of border) this.set(x, y, c);
  }
  /** 左右镜像铺色：给定左半坐标 */
  mirror(cx: number, x: number, y: number, c: RGB): void {
    this.set(x, y, c);
    this.set(2 * cx - x, y, c);
  }
  toTexture(scene: Phaser.Scene, key: string): void {
    const n = this.n;
    const canvas = document.createElement("canvas");
    canvas.width = n;
    canvas.height = n;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = this.cells[y * n + x];
        if (c) {
          ctx.fillStyle = c;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    if (scene.textures.exists(key)) scene.textures.remove(key);
    scene.textures.addCanvas(key, canvas);
  }
}

// ── 调色板：每个角色 outline/dark/base/light/hi 五级 ──────────────
const C = {
  ink: "#14101f",
  mage: {
    outline: "#161d3f", dark: "#2b3a8f", base: "#4d63d8", ink: "#14101f",
    light: "#7a8cf0", trim: "#c9a24b", skin: "#e8b88a", skinSh: "#c98e5f",
    gem: "#7df0ff", gemHi: "#e8ffff", staff: "#8a5a2a",
  },
  slime: {
    outline: "#4a0f12", dark: "#a32326", base: "#e04840",
    light: "#ff7a66", hi: "#ffd9d2", eye: "#2a0808", white: "#fff6f2",
  },
  bat: {
    outline: "#1d1030", dark: "#4a2d7a", base: "#7a4dc0",
    light: "#a97be8", membrane: "#5e3a96", eye: "#ffe066", fang: "#fff",
  },
  wisp: {
    outline: "#0e2740", dark: "#2a6088", base: "#5fb8e8",
    light: "#a6e4ff", eye: "#0a1828", white: "#eafaff",
  },
  brute: {
    outline: "#241208", dark: "#6e3f1c", base: "#b06a34", ink: "#1a0d05",
    light: "#dd9a58", armor: "#8a93a8", armorL: "#c6cfe0",
    horn: "#e8dcc0", eye: "#ff5a3c", tusk: "#fff2dc",
  },
  boss: {
    outline: "#120826", dark: "#2e1858", base: "#5a2fa8",
    light: "#8a52e0", glow: "#c99bff", core: "#ff4d8d", coreHi: "#ffd0e0",
    rune: "#7df0ff",
  },
};

// ── 玩家：兜帽法师 32×32，两帧（法杖侧移 + 袍摆交替）────────────
function mage(frame: number): Grid {
  const g = new Grid(32);
  const p = C.mage;
  const staffSide = frame === 0 ? 1 : -1;
  // 法杖（先画，处于身体后侧）
  const sx = 22 + (frame === 0 ? 0 : -4);
  g.rect(sx, 8, 2, 20, p.staff);
  g.disc(sx + 1, 7, 3.2, 3.2, p.gem);
  g.set(sx + 1, 6, p.gemHi);
  g.set(sx + 2, 7, p.gemHi);
  g.rect(sx, 27, 2, 2, p.trim);
  // 袍身（梯形，下摆随帧微摆）
  const hem = frame === 0 ? 0 : 1;
  g.rect(11, 15, 10, 2, p.dark);
  g.rect(10, 17, 12, 3, p.base);
  g.rect(9, 20, 14, 4, p.base);
  g.rect(8 - hem, 24, 16 + hem, 4, p.dark);
  // 袍子中线阴影与金边
  g.rect(15, 17, 2, 11, p.dark);
  g.rect(12, 26 + (hem ? -1 : 0), 8, 1, p.trim);
  // 肩膀高光
  g.mirror(16, 10, 16, p.light);
  g.mirror(16, 10, 17, p.light);
  // 兜帽
  g.disc(16, 10, 7, 6.4, p.dark);
  g.disc(16, 10, 5.6, 5.2, p.base);
  // 帽兜开口（脸部阴影）
  g.disc(16, 11, 3.8, 3.4, p.outline);
  g.disc(16, 11.6, 2.6, 2.2, p.skinSh);
  g.disc(16, 11.2, 1.9, 1.5, p.skin);
  // 发光双眼
  g.mirror(16, 15, 11, p.gem);
  g.mirror(16, 15, 10, p.gemHi);
  // 帽尖
  g.rect(15, 3, 2, 2, p.dark);
  g.set(15 + (frame === 0 ? 1 : 0), 2, p.dark);
  // 持杖手
  g.set(sx - (staffSide > 0 ? 1 : -1) * 2, 18, p.skin);
  // 脚
  g.rect(11, 28, 3, 2, p.ink);
  g.rect(18, 28, 3, 2, p.ink);
  g.outline(p.outline);
  return g;
}

// ── 史莱姆：果冻质感，两帧（挤压形变）──────────────────────────
function slime(frame: number): Grid {
  const g = new Grid(32);
  const p = C.slime;
  const squish = frame === 1;
  const cy = squish ? 19 : 17;
  const rx = squish ? 12 : 10;
  const ry = squish ? 9 : 11;
  g.disc(16, cy, rx, ry, p.base);
  // 底部暗边
  g.disc(16, cy + ry - 3, rx - 1, 3.4, p.dark);
  // 顶部亮区
  g.disc(16, cy - ry + 4, rx - 3, ry - 5, p.light);
  // 高光斑
  g.disc(11, cy - ry + 4, 2.4, 1.8, p.hi);
  g.set(10, cy - ry + 3, "#ffffff");
  // 眼睛
  g.disc(12, cy, 2.4, 2.8, p.eye);
  g.disc(20, cy, 2.4, 2.8, p.eye);
  g.set(12, cy - 1, p.white);
  g.set(20, cy - 1, p.white);
  // 嘴
  g.rect(14, cy + 3, 4, 1, p.eye);
  g.set(14, cy + 4, p.dark);
  g.set(17, cy + 4, p.dark);
  g.outline(p.outline);
  return g;
}

// ── 蝙蝠：膜翼 + 獠牙，两帧（扇翅）────────────────────────────
function bat(frame: number): Grid {
  const g = new Grid(32);
  const p = C.bat;
  const wingsUp = frame === 1;
  // 身体
  g.disc(16, 17, 4.6, 5.4, p.base);
  g.disc(16, 18, 3, 4, p.dark);
  // 耳
  g.mirror(16, 13, 12, p.base);
  g.mirror(16, 12, 11, p.dark);
  // 眼睛
  g.mirror(16, 15, 15, p.eye);
  // 獠牙
  g.mirror(16, 14, 19, p.fang);
  // 膜翼：翼骨 + 膜面
  const wingY = wingsUp ? 10 : 18;
  const tipY = wingsUp ? 6 : 24;
  for (const side of [-1, 1]) {
    const shoulderX = 16 + side * 4;
    const tipX = 16 + side * 13;
    g.line(shoulderX, 16, tipX, wingY, p.dark);
    g.line(tipX, wingY, 16 + side * 10, tipY, p.membrane);
    g.line(16 + side * 10, tipY, shoulderX, 19, p.membrane);
    // 翼手指
    g.line(16 + side * 8, 15, 16 + side * 11, wingY + (wingsUp ? 3 : -2), p.base);
    g.line(16 + side * 7, 18, 16 + side * 10, tipY - (wingsUp ? 0 : 3), p.base);
    g.disc(tipX, wingY, 1.6, 1.6, p.light);
  }
  g.outline(p.outline);
  return g;
}

// ── 幽魂：漂浮幽灵，两帧（尾摆）────────────────────────────────
function wisp(frame: number): Grid {
  const g = new Grid(32);
  const p = C.wisp;
  // 头部
  g.disc(16, 13, 9, 8.4, p.base);
  g.disc(16, 12, 7, 6.4, p.light);
  // 尾部波浪
  const shift = frame === 1 ? 1 : 0;
  g.rect(9, 19, 14, 5, p.base);
  for (let i = 0; i < 4; i++) {
    const x = 9 + i * 4 + (i % 2 === shift ? 1 : 0);
    g.disc(x + 1, 24, 2, 2.4, p.base);
  }
  g.disc(16, 20, 6, 3, p.dark);
  // 空洞眼
  g.disc(12.5, 13, 2.2, 2.8, p.eye);
  g.disc(19.5, 13, 2.2, 2.8, p.eye);
  g.set(12, 12, p.white);
  g.set(19, 12, p.white);
  // 小嘴
  g.disc(16, 17, 1.4, 1.8, p.eye);
  // 头顶光晕点
  g.set(16, 4, p.light);
  g.set(15, 5, p.base);
  g.set(17, 5, p.base);
  g.outline(p.outline);
  return g;
}

// ── 蛮兽：重甲獠牙巨兽，两帧（沉步）────────────────────────────
function brute(frame: number): Grid {
  const g = new Grid(32);
  const p = C.brute;
  const step = frame === 1;
  // 腿
  g.rect(10, 24, 5, step ? 5 : 6, p.dark);
  g.rect(17, 24, 5, step ? 6 : 5, p.dark);
  g.rect(10, 29, 5, 2, p.ink);
  g.rect(17, 29, 5, 2, p.ink);
  // 躯干
  g.disc(16, 19, 9.5, 8, p.base);
  g.disc(16, 20, 7.5, 6, p.dark);
  // 胸甲
  g.disc(16, 18, 5.5, 4.6, p.armor);
  g.disc(16, 17, 4, 3, p.armorL);
  g.rect(15, 15, 2, 6, p.armor);
  // 肩甲
  g.mirror(16, 7, 17, p.armor);
  g.mirror(16, 6, 18, p.armorL);
  g.mirror(16, 25, 17, p.armor);
  // 手臂
  g.mirror(16, 8, 22, p.base);
  g.mirror(16, 24, 22, p.base);
  // 头部
  g.disc(16, 10, 6.4, 5.6, p.base);
  g.disc(16, 11, 4.8, 4, p.light);
  // 头盔角
  g.mirror(16, 11, 5, p.horn);
  g.mirror(16, 10, 4, p.horn);
  g.mirror(16, 9, 4, p.outline);
  // 怒眼
  g.mirror(16, 13, 9, p.eye);
  // 獠牙
  g.mirror(16, 13, 13, p.tusk);
  g.outline(p.outline);
  return g;
}

// ── Boss：符文裂隙魔像 48×48，两帧（呼吸）──────────────────────
function boss(frame: number): Grid {
  const g = new Grid(48);
  const p = C.boss;
  const swell = frame === 1 ? 1 : 0;
  const cx = 24;
  // 巨躯
  g.disc(cx, 30, 15 + swell, 14, p.base);
  g.disc(cx, 32, 12, 11, p.dark);
  // 肩甲尖刺
  for (const side of [-1, 1]) {
    g.line(cx + side * 12, 20, cx + side * 20, 12, p.dark);
    g.line(cx + side * 14, 22, cx + side * 21, 15, p.base);
    g.disc(cx + side * 20, 12, 2.4, 2.4, p.glow);
  }
  // 手臂
  g.disc(cx - 16, 30, 4.5, 7, p.dark);
  g.disc(cx + 16, 30, 4.5, 7, p.dark);
  g.disc(cx - 16, 37, 3.6, 3.2, p.base);
  g.disc(cx + 16, 37, 3.6, 3.2, p.base);
  // 腿
  g.rect(cx - 9, 40, 7, 6, p.dark);
  g.rect(cx + 2, 40, 7, 6, p.dark);
  // 头部
  g.disc(cx, 15, 9 + swell, 8, p.base);
  g.disc(cx, 16, 6.5, 5.6, p.dark);
  // 王冠角
  g.mirror(cx, cx - 8, 8, p.dark);
  g.mirror(cx, cx - 9, 6, p.glow);
  g.mirror(cx, cx - 4, 5, p.dark);
  // 发光双眼
  g.mirror(cx, cx - 4, 15, p.core);
  g.mirror(cx, cx - 4, 14, p.coreHi);
  // 胸口裂隙核心
  g.disc(cx, 29, 4.4 + swell, 4.4, p.core);
  g.disc(cx, 29, 2.4, 2.4, p.coreHi);
  // 符文裂纹
  g.line(cx - 8, 24, cx - 4, 27, p.rune);
  g.line(cx + 8, 24, cx + 4, 27, p.rune);
  g.line(cx - 6, 36, cx - 2, 33, p.rune);
  g.line(cx + 6, 36, cx + 2, 33, p.rune);
  g.set(cx, 22, p.glow);
  g.outline(p.outline);
  return g;
}

export function createCharacterTextures(scene: Phaser.Scene): void {
  mage(0).toTexture(scene, "player_0");
  mage(1).toTexture(scene, "player_1");
  slime(0).toTexture(scene, "enemy_slime_0");
  slime(1).toTexture(scene, "enemy_slime_1");
  bat(0).toTexture(scene, "enemy_bat_0");
  bat(1).toTexture(scene, "enemy_bat_1");
  wisp(0).toTexture(scene, "enemy_wisp_0");
  wisp(1).toTexture(scene, "enemy_wisp_1");
  brute(0).toTexture(scene, "enemy_brute_0");
  brute(1).toTexture(scene, "enemy_brute_1");
  boss(0).toTexture(scene, "enemy_boss_0");
  boss(1).toTexture(scene, "enemy_boss_1");

  // 通用粒子（保持 key 兼容）
  const g = scene.add.graphics();
  g.fillStyle(0xffffff, 1).fillRect(0, 0, 4, 4);
  g.generateTexture("particle", 4, 4);
  g.clear();
  g.fillStyle(0xffffff, 1).fillRect(0, 0, 2, 2);
  g.generateTexture("particle_sm", 2, 2);
  g.destroy();
}
