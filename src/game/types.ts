/** 武器行为类型，WeaponSystem 按此分派具体逻辑 */
export type WeaponKind = "bolt" | "orbit" | "chain" | "nova" | "knife" | "cross" | "bomb";

/** 被动道具类型 */
export type PassiveKind =
  | "might"
  | "haste"
  | "armor"
  | "magnet"
  | "vitality"
  | "greed"
  | "cooldown"
  | "area"
  | "crit"
  | "leech";

/** 玩家全局战斗系数（由被动与等级聚合而来，武器统一读取） */
export interface PlayerStats {
  maxHp: number;
  hp: number;
  speed: number;
  /** 伤害乘数，1 = 100% */
  might: number;
  /** 攻击频率乘数 */
  haste: number;
  /** 固定减伤 */
  armor: number;
  pickupRange: number;
  /** 技能冷却乘数（越小越快） */
  cooldownMult: number;
  /** 作用范围乘数 */
  areaMult: number;
  /** 经验获取乘数 */
  greed: number;
  /** 暴击率 0~1 */
  critChance: number;
  /** 暴击伤害乘数 */
  critMult: number;
  /** 击杀回复生命（嗜血獠牙提供） */
  leech: number;
  /** 本次重算中生命果实带来的直接回复量（recomputeStats 结算后清零） */
  hpGain: number;
}

export interface WeaponLevelDef {
  /** 该等级相对武器基准的数值倍率或增量，由具体武器解释 */
  power: number;
  /** 该等级冷却（秒） */
  cooldown: number;
  /** 投射物/作用体数量 */
  count: number;
  desc: string;
}

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  color: number;
  maxLevel: number;
  levels: WeaponLevelDef[];
  /** 进化所需被动 id；满足后可进化 */
  evolveWith?: string;
  evolveTo?: string;
  blurb: string;
}

export interface PassiveDef {
  id: string;
  name: string;
  kind: PassiveKind;
  color: number;
  maxLevel: number;
  desc: string;
}

export type EnemyKind = "slime" | "bat" | "brute" | "wisp" | "boss";

export interface EnemyDef {
  kind: EnemyKind;
  texture: string;
  baseHp: number;
  speed: number;
  contactDamage: number;
  xpValue: number;
  scale: number;
  radius: number;
  /** 权重，刷怪随机用 */
  weight: number;
  /** 最早出现时间（秒） */
  unlockAt: number;
  isBoss?: boolean;
}

export interface UpgradeChoice {
  id: string;
  name: string;
  desc: string;
  color: number;
  kind: "weapon" | "passive" | "evolve";
  level?: number;
  /** 卡面稀有度（供 HUD 显示"稀有·武器"等标签），evolve 卡可不带 */
  rarity?: string;
  apply: () => void;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  xp: number;
  xpNext: number;
  level: number;
  elapsedSec: number;
  kills: number;
  gold: number;
  weapons: { id: string; level: number; maxed: boolean }[];
  passives: { id: string; level: number }[];
  bossHp?: { ratio: number; name: string } | null;
  /** 双人：P2 的状态镜像（血条/经验/技能栏与 P1 同款镜像）；单人/倒下时为 null */
  p2?: {
    hp: number;
    maxHp: number;
    level: number;
    xp: number;
    xpNext: number;
    weapons: { id: string; level: number; maxed: boolean }[];
    passives: { id: string; level: number }[];
  } | null;
}

/** 局外永久养成（IndexedDB 持久化） */
export interface MetaProgress {
  gold: number;
  upgrades: Record<string, number>;
  bestTime: number;
  bestKills: number;
  runs: number;
  victories: number;
  /** 上次选择的难度（缺省视为普通） */
  difficulty?: string;
  /** 上次选择的角色（缺省视为 mage） */
  character?: string;
  /** 是否开启本地双人合作 */
  coOp?: boolean;
}

declare global {
  interface Window {
    __hud?: HudSnapshot;
    __diag?: Record<string, number | boolean>;
    __spawnBoss?: () => void;
    /** 测试用：强制 Boss 立即施法，返回技能名 */
    __bossCast?: (kind?: string) => string | null;
    /** 测试用：当前 Boss 预警区数量 */
    __bossHazards?: () => number;
    /** 测试用：大世界机制驱动 */
    __breakCrystal?: () => boolean;
    __primeRifts?: () => void;
    __stunBoss?: () => boolean;
    /** 测试用：大世界尺寸、摄像机、道具布局、玩家坐标 */
    __world?: () => {
      world: { w: number; h: number };
      cam: { x: number; y: number };
      player: { x: number; y: number };
      seed: number;
      counts: Record<string, number>;
      props: { x: number; y: number; kind: string; active: boolean }[];
    };
    /** 测试/美术用：在玩家附近刷一只指定类型敌人 */
    __spawnKind?: (kind: string) => void;
    /** 测试用：玩家与最近敌人的中心距离（分离环回归验证） */
    __minEnemyDist?: () => number;
    /** 测试用：双人模式状态（是否存在 P2 / 是否分屏 / 双方血量） */
    __coopState?: () => {
      enabled: boolean;
      split: boolean;
      p1: { hp: number; maxHp: number; x: number; y: number; down: boolean };
      p2: {
      hp: number;
      maxHp: number;
      level: number;
      x: number;
      y: number;
      down: boolean;
    } | null;
    };
    /** 测试用：直接扣 P2 血量 */
    __damageP2?: (n: number) => void;
    /** 测试用：暴露 P2 的独立成长状态（护甲/血量上限独立性断言） */
    __p2State?: () => unknown;
    /** 测试用：在指定玩家脚下掉 n 颗经验宝石（走真实磁吸/拾取/归属链路） */
    __dropGem?: (who?: "p1" | "p2", n?: number) => void;
    /** 测试用：给 P2 加经验（走 P2 自己的升级队列） */
    __grantXpP2?: (n: number) => void;
    /** 测试用：相对位移 P2（分屏/合并断言用，绕开随机地图与敌人干扰） */
    __teleportP2?: (dx: number, dy: number) => void;
    /** 测试用：拉满指定武器与对应被动，下一次升级必出进化，返回选项 id 顺序 */
    __forceEvolve?: (weaponId?: string) => string[];
    /** 测试用：暴露局内状态机以驱动纯逻辑边界 */
    __state?: () => unknown;
    /** 测试用：直接加经验，返回触发的升级次数 */
    __grantXp?: (amount: number) => number;
    /** 测试用：触发阵亡 / 胜利结算；双人模式下可指定击倒哪名玩家 */
    __killPlayer?: (who?: "p1" | "p2") => void;
    __winRun?: () => void;
    /** 测试用：往共享金币池注入金币（局内金币统一走 sharedGold） */
    __addGold?: (n: number) => void;
    /** 测试用：压力模式开关，人为拉高刷怪速率模拟后期 */
    __stress?: (on: boolean) => void;
    __frameMs?: number;
    __perfReport?: () => Record<string, { avg: number; max: number }>;
  }
}

export {};
