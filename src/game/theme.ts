import Phaser from "phaser";

/**
 * 全局设计系统：调色板、稀有度色阶、字体、UI 度量、面板烘焙。
 * 所有场景与界面统一从这里取色，杜绝临时拍色。
 */

export const PALETTE = {
  // 背景层（由深到浅）
  void: "#070912",
  bg0: "#0c1020",
  bg1: "#121830",
  bg2: "#1a2342",
  grid: "#1e2a4d",
  groundAccent: "#2a3a6e",

  // 品牌主色：奥术蓝紫
  arcane: "#6a5cff",
  arcaneLight: "#9d8cff",
  arcaneDark: "#3a2fae",
  cyan: "#5ce1ff",
  gold: "#ffd66a",

  // 语义色
  hp: "#ff4d6d",
  hpDark: "#8f1f38",
  xp: "#46e6a0",
  xpDark: "#1c7a52",
  armor: "#b8c6e0",
  danger: "#ff5a3c",
  text: "#eef2ff",
  textDim: "#93a0c4",
  textFaint: "#5d6a92",
} as const;

export type Rarity = "common" | "rare" | "epic" | "legend" | "evolve";

export const RARITY: Record<
  Rarity,
  { name: string; color: number; hex: string; glow: number; weight: number }
> = {
  common: {
    name: "普通",
    color: 0xc7d0e8,
    hex: "#c7d0e8",
    glow: 0x8fa0c8,
    weight: 100,
  },
  rare: {
    name: "稀有",
    color: 0x4fa8ff,
    hex: "#4fa8ff",
    glow: 0x2a6fd0,
    weight: 55,
  },
  epic: {
    name: "史诗",
    color: 0xb46bff,
    hex: "#b46bff",
    glow: 0x7a34d0,
    weight: 24,
  },
  legend: {
    name: "传说",
    color: 0xffb347,
    hex: "#ffb347",
    glow: 0xd07a1f,
    weight: 9,
  },
  evolve: {
    name: "进化",
    color: 0xff5a8a,
    hex: "#ff5a8a",
    glow: 0xd01f56,
    weight: 0,
  },
};

/** 按权重随机抽稀有度（进化不走此通道） */
export function rollRarity(): Rarity {
  const entries = (Object.keys(RARITY) as Rarity[])
    .filter((r) => r !== "evolve")
    .map((r) => ({ r, w: RARITY[r].weight }));
  const total = entries.reduce((s, e) => s + e.w, 0);
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= e.w;
    if (roll <= 0) return e.r;
  }
  return "common";
}

export const FONT = {
  // 像素风数字/英文用 Press Start 2P，中文回退到粗黑 + 描边
  pixel: "'Press Start 2P', 'Courier New', monospace",
  cn: "'ZCOOL KuaiLe', 'Microsoft YaHei', 'PingFang SC', sans-serif",
  mono: "'JetBrains Mono', 'Courier New', monospace",
} as const;

export const UI = {
  corner: 12,
  panel: 0x141b33,
  panelLight: 0x1d2748,
  stroke: 0x35436f,
  strokeBright: 0x6a5cff,
  cardW: 264,
  cardH: 336,
} as const;

/**
 * 烘焙圆角面板纹理（渐变底 + 内外双边框 + 顶部微光）。
 * key 必须对同一纹理唯一（调用方保证同 key 同规格），
 * 已存在则跳过；HUD/模态共用，观感统一。
 */
export function panelTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  opts: {
    fill?: string;
    fillTop?: string;
    border?: string;
    borderInner?: string;
    radius?: number;
  } = {},
): void {
  if (scene.textures.exists(key)) return;
  const radius = opts.radius ?? UI.corner;
  const fill = opts.fill ?? "#12182ecc";
  const fillTop = opts.fillTop ?? "#1a2342cc";
  const border = opts.border ?? "#3a4a7acc";
  const borderInner = opts.borderInner ?? "#6a5cff44";
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fill);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, radius);
  ctx.fill();
  // 内侧亮边（上亮下暗的立体感）
  ctx.strokeStyle = borderInner;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, Math.max(2, radius - 2));
  ctx.stroke();
  // 外框
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, w - 1, h - 1, radius);
  ctx.stroke();
  scene.textures.addCanvas(key, canvas);
}

/** 文字描边样式工厂，保证中文在深色背景上的可读性 */
export function textStyle(
  size: number,
  color: string = PALETTE.text,
  extra: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT.cn,
    fontSize: `${size}px`,
    color,
    stroke: PALETTE.void,
    strokeThickness: Math.max(2, Math.round(size / 8)),
    ...extra,
  };
}

export function pixelTextStyle(
  size: number,
  color: string = PALETTE.text,
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT.pixel,
    fontSize: `${size}px`,
    color,
  };
}
