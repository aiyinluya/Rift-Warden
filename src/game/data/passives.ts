import type { PassiveDef, PassiveKind, PlayerStats } from "../types";

export const PASSIVES: Record<string, PassiveDef> = {
  might: {
    id: "might",
    name: "力量卷轴",
    kind: "might",
    color: 0xff7a6a,
    maxLevel: 5,
    desc: "所有伤害 +12% / 级",
  },
  haste: {
    id: "haste",
    name: "迅捷徽章",
    kind: "haste",
    color: 0x7ad8ff,
    maxLevel: 5,
    desc: "攻击频率 +8% / 级",
  },
  armor: {
    id: "armor",
    name: "磐石护甲",
    kind: "armor",
    color: 0xb8c0d0,
    maxLevel: 5,
    desc: "固定减伤 +3 / 级",
  },
  magnet: {
    id: "magnet",
    name: "磁吸水晶",
    kind: "magnet",
    color: 0x5ce88a,
    maxLevel: 5,
    desc: "拾取范围 +25% / 级",
  },
  vitality: {
    id: "vitality",
    name: "生命果实",
    kind: "vitality",
    color: 0xff6f91,
    maxLevel: 5,
    desc: "最大生命 +24 并回复 / 级",
  },
  greed: {
    id: "greed",
    name: "贪婪王冠",
    kind: "greed",
    color: 0xffd66a,
    maxLevel: 5,
    desc: "经验获取 +12% / 级",
  },
  cooldown: {
    id: "cooldown",
    name: "时漏之沙",
    kind: "cooldown",
    color: 0xc9a2ff,
    maxLevel: 5,
    desc: "技能冷却 -6% / 级",
  },
  area: {
    id: "area",
    name: "扩张符文",
    kind: "area",
    color: 0xffa94d,
    maxLevel: 5,
    desc: "作用范围 +10% / 级",
  },
  critEye: {
    id: "critEye",
    name: "暴击之瞳",
    kind: "crit",
    color: 0xffe08a,
    maxLevel: 5,
    desc: "暴击率 +4% / 级",
  },
  leech: {
    id: "leech",
    name: "嗜血獠牙",
    kind: "leech",
    color: 0xd84a8a,
    maxLevel: 5,
    desc: "击杀回复 0.5 生命 / 级",
  },
};

/**
 * 将被动等级聚合进玩家战斗系数。
 * 关键规则：全部在"局外强化基础值之上做增量叠加"（乘法 / 加法），
 * 绝不重置基础值——否则会吞掉玩家在主菜单购买的永久强化。
 * recomputeStats 每次先重建基础值，再逐个调用本函数，天然幂等。
 */
export function applyPassiveLevel(
  stats: PlayerStats,
  kind: PassiveKind,
  level: number,
): void {
  if (level <= 0) return;
  switch (kind) {
    case "might":
      stats.might *= 1 + 0.12 * level;
      break;
    case "haste":
      stats.haste *= 1 + 0.08 * level;
      break;
    case "armor":
      stats.armor += 3 * level;
      break;
    case "magnet":
      stats.pickupRange *= 1 + 0.25 * level;
      break;
    case "vitality":
      stats.maxHp += 24 * level;
      // 生命果实额外回复：与等级挂钩（+24/级），由 recomputeStats 在比例保留后结算
      stats.hpGain += 24 * level;
      break;
    case "greed":
      stats.greed *= 1 + 0.12 * level;
      break;
    case "cooldown":
      stats.cooldownMult *= Math.max(0.4, 1 - 0.06 * level);
      break;
    case "area":
      stats.areaMult *= 1 + 0.1 * level;
      break;
    case "crit":
      stats.critChance = Math.min(0.75, stats.critChance + 0.04 * level);
      break;
    case "leech":
      stats.leech += 0.5 * level;
      break;
  }
}
