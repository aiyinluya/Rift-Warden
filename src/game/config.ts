export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;

/**
 * 大世界尺寸（约 3.4 屏宽 × 4.4 屏高）。摄像机在其中跟随玩家，
 * 玩家出生于世界中心的封印广场，怪物从视野外圈的环带随机涌入。
 * 四大生物群系按象限分布，边界用噪声过渡（见 WorldArt）。
 */
export const WORLD_WIDTH = 4400;
export const WORLD_HEIGHT = 3200;

/** 一局总时长（秒），活到结束并击败最终 Boss 即胜利 */
export const RUN_DURATION_SEC = 900; // 15 分钟
export const BOSS_TIMES = [120, 300, 480, 660, 840];

export const PLAYER_BASE = {
  maxHp: 130,
  speed: 210,
  pickupRange: 120,
  invulnMs: 750,
  /** 同时持有武器 / 被动上限 */
  maxWeapons: 5,
  maxPassives: 5,
} as const;

/**
 * 升级所需经验曲线。
 * 前期紧凑（首升约 10 秒内），之后按 2.5 次幂增长——
 * 全程目标约 25~30 级，避免升级卡频繁打断战斗。
 */
export function xpForLevel(level: number): number {
  const n = level - 1;
  return Math.floor(10 + 7 * n + 0.5 * Math.pow(n, 2.5));
}

/** 普通怪随时间成长；8 分钟后 hp 加速爬升，late game 压力陡增 */
export function enemyCurve(elapsedSec: number) {
  const late = Math.max(0, elapsedSec - 480);
  return {
    hpMult: 1 + elapsedSec * 0.017 + late * 0.012,
    speedBonus: Math.min(elapsedSec * 0.4, 50),
    damageMult: 1 + Math.floor(elapsedSec / 30) * 0.16,
    spawnInterval: Math.max(320, 1250 - elapsedSec * 6),
  };
}

/**
 * 四大生物群系（按象限分布，象限坐标系以世界中心为原点）。
 * ground: 地砖主色调（WorldArt 烘焙用）；accent: 点缀/符文色；
 * particle: 环境漂浮粒子色；mm: 小地图色。
 */
export const ZONES = [
  {
    id: "grove",
    name: "翠影林地",
    ground: "#22321f",
    groundHi: "#2c4227",
    accent: "#5e9c54",
    particle: 0xa8e88a,
    mm: 0x3a5c3a,
  },
  {
    id: "ember",
    name: "赤岩焦土",
    ground: "#33221c",
    groundHi: "#452d22",
    accent: "#c96a3c",
    particle: 0xff9a5c,
    mm: 0x6a4030,
  },
  {
    id: "frost",
    name: "幽蓝冰原",
    ground: "#1e2c3e",
    groundHi: "#28394e",
    accent: "#6aa8d8",
    particle: 0xa8d8ff,
    mm: 0x34486a,
  },
  {
    id: "void",
    name: "虚空裂界",
    ground: "#251d38",
    groundHi: "#2f2547",
    accent: "#8a5ccc",
    particle: 0xc9a2ff,
    mm: 0x443263,
  },
] as const;

export type ZoneId = (typeof ZONES)[number]["id"];

/**
 * 难度分级：在基础成长曲线之上做整体缩放。
 * 轻松降低敌人强度与刷怪密度，困难全面加压并提高金币收益。
 */
export const DIFFICULTY = {
  easy: { name: "轻松", hpMult: 0.55, dmgMult: 0.5, spawnMult: 1.55, goldMult: 0.9 },
  normal: { name: "普通", hpMult: 1, dmgMult: 1, spawnMult: 1, goldMult: 1 },
  hard: { name: "困难", hpMult: 1.35, dmgMult: 1.4, spawnMult: 0.85, goldMult: 1.2 },
} as const;

export type DifficultyId = keyof typeof DIFFICULTY;

export function difficultyOf(id?: string) {
  return DIFFICULTY[(id ?? "normal") as DifficultyId] ?? DIFFICULTY.normal;
}

/** 武器全局威力系数：整体火力节奏校准（爽快感优先） */
export const WEAPON_POWER = 1.3;
/** 进化武器的额外威力系数（叠加在 WEAPON_POWER 之上） */
export const WEAPON_EVOLVE_POWER = 1.7;

/**
 * 连杀系统：COMBO_WINDOW_MS 内连续击杀累积连杀数，
 * 跨过档位线弹出称号（GameScene 触发音效/飘字，HUD 渲染计数）。
 */
export const COMBO_WINDOW_MS = 2500;
export const COMBO_TIERS = [10, 25, 50, 100, 200];
export const COMBO_NAMES = ["势不可挡", "大杀特杀", "杀戮如麻", "神挡杀神", "灭世狂澜"];
export const COMBO_COLORS = ["#7fd8ff", "#9d8cff", "#ffd66a", "#ff9a5c", "#ff5a8a"];
/** 连杀计数的最小上屏门槛：低于该值的连杀不显示，避免计数器常驻干扰 */
export const COMBO_SHOW_MIN = 3;

/** 局外永久养成等级定义 */
export const META_UPGRADES = {
  maxHp: { name: "坚韧体魄", max: 8, baseCost: 60, perLevel: 12, desc: "最大生命 +12 / 级" },
  might: { name: "奥术精通", max: 8, baseCost: 80, perLevel: 0.06, desc: "所有伤害 +6% / 级" },
  haste: { name: "迅捷咏唱", max: 8, baseCost: 80, perLevel: 0.05, desc: "攻击频率 +5% / 级" },
  speed: { name: "疾风之靴", max: 6, baseCost: 70, perLevel: 12, desc: "移动速度 +12 / 级" },
  magnet: { name: "引力护符", max: 6, baseCost: 50, perLevel: 18, desc: "拾取范围 +12% / 级" },
  greed: { name: "贪婪之心", max: 6, baseCost: 90, perLevel: 0.08, desc: "经验获取 +8% / 级" },
} as const;

/** 进化武器的局内成长上限：进化后仍可继续强化（E1→E5） */
export const EVO_MAX_LEVEL = 5;

/**
 * 本地双人（方案 C：单世界 + 动态左右分屏）：
 * - 两人距离 ≥ SPLIT 切左右双视口，≤ MERGE 合并为全屏（滞回防抖）
 * - P2 的武器镜像 P1 等级，威力打 MIRROR_POWER 折扣
 * - 双人时敌人整体强化：血量 ×HP、刷怪密度 ÷SPAWN
 */
export const COOP_SPLIT_DIST = 560;
export const COOP_MERGE_DIST = 480;
export const COOP_MIRROR_POWER = 0.6;
export const COOP_ENEMY_HP = 1.6;
export const COOP_SPAWN_MULT = 1.35;

/**
 * 可选角色：不同角色携带不同初始武器与初始特性。
 * trait 数值与 RunState.baseStatsFromMeta 的角色加成一一对齐。
 */
export const CHARACTERS = {
  mage: {
    name: "星辉术士",
    weapon: "arcaneBolt",
    weaponName: "秘法追踪弹",
    trait: "经验获取 +10%",
    blurb: "均衡的奥术初学者",
    tint: 0xbfb4ff,
  },
  ranger: {
    name: "裂刃游侠",
    weapon: "throwingKnife",
    weaponName: "回旋飞刀",
    trait: "移速 +15% · 拾取 +20%",
    blurb: "灵活的近身收割者",
    tint: 0x9be8c0,
  },
  guardian: {
    name: "磐石守卫",
    weapon: "orbitingWard",
    weaponName: "守护法球",
    trait: "生命 +40 · 减伤 +2",
    blurb: "稳如磐石的前排坦克",
    tint: 0xffd66a,
  },
} as const;

export type CharacterId = keyof typeof CHARACTERS;

export type MetaUpgradeId = keyof typeof META_UPGRADES;

export function metaCost(id: MetaUpgradeId, currentLevel: number): number {
  const def = META_UPGRADES[id];
  return Math.round(def.baseCost * Math.pow(1.55, currentLevel));
}
