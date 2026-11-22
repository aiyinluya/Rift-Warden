import { PLAYER_BASE, xpForLevel, EVO_MAX_LEVEL, CHARACTERS, type CharacterId, type MetaUpgradeId } from "./config";
import { WEAPONS, EVOLUTIONS } from "./data/weapons";
import { PASSIVES, applyPassiveLevel } from "./data/passives";
import { RARITY, type Rarity } from "./theme";
import type {
  MetaProgress,
  PlayerStats,
  UpgradeChoice,
} from "./types";

interface WeaponInstance {
  id: string;
  level: number; // 1-based
  evolved: boolean;
}
interface PassiveInstance {
  id: string;
  level: number;
}

export class RunState {
  stats: PlayerStats;
  weapons = new Map<string, WeaponInstance>();
  passives = new Map<string, PassiveInstance>();
  level = 1;
  xp = 0;
  kills = 0;
  gold = 0;
  /** 当前角色（决定初始武器与特性加成） */
  readonly character: CharacterId;
  /** 局内埋点：结算面板用 */
  gemsCollected = 0;
  maxCrit = 0;
  hitsTaken = 0;
  private readonly meta: MetaProgress;

  constructor(meta: MetaProgress, character: CharacterId = "mage") {
    this.meta = meta;
    this.character = character;
    this.stats = this.baseStatsFromMeta();
    this.weapons.set(CHARACTERS[character].weapon, {
      id: CHARACTERS[character].weapon,
      level: 1,
      evolved: false,
    });
  }

  private baseStatsFromMeta(): PlayerStats {
    const u = this.meta.upgrades;
    const hpBonus = (u.maxHp ?? 0) * 12;
    const speedBonus = (u.speed ?? 0) * 12;
    const magnetBonus = 1 + (u.magnet ?? 0) * 0.12;
    const stats: PlayerStats = {
      maxHp: PLAYER_BASE.maxHp + hpBonus,
      hp: PLAYER_BASE.maxHp + hpBonus,
      speed: PLAYER_BASE.speed + speedBonus,
      might: 1 + (u.might ?? 0) * 0.06,
      haste: 1 + (u.haste ?? 0) * 0.05,
      armor: 0,
      pickupRange: PLAYER_BASE.pickupRange * magnetBonus,
      cooldownMult: 1,
      areaMult: 1,
      greed: 1 + (u.greed ?? 0) * 0.08,
      critChance: 0.1,
      critMult: 2.0,
      leech: 0,
      hpGain: 0,
    };
    // 角色初始特性（与 config.CHARACTERS 的 trait 文案对齐）
    switch (this.character) {
      case "mage":
        stats.greed *= 1.1; // 经验获取 +10%
        break;
      case "ranger":
        stats.speed *= 1.15; // 移速 +15%
        stats.pickupRange *= 1.2; // 拾取 +20%
        break;
      case "guardian":
        stats.maxHp += 40; // 生命 +40
        stats.armor += 2; // 减伤 +2
        break;
    }
    stats.hp = Math.min(stats.hp, stats.maxHp);
    return stats;
  }

  /** 依据当前被动等级重算战斗系数（保留当前血量比例，结算生命果实回复） */
  recomputeStats(): void {
    const ratio = this.stats.hp / this.stats.maxHp;
    const fresh = this.baseStatsFromMeta();
    for (const p of this.passives.values()) {
      applyPassiveLevel(fresh, PASSIVES[p.id].kind, p.level);
    }
    fresh.hp = Math.min(
      fresh.maxHp,
      Math.max(1, Math.round(fresh.maxHp * ratio)) + fresh.hpGain,
    );
    fresh.hpGain = 0;
    this.stats = fresh;
  }

  get xpNext(): number {
    return xpForLevel(this.level);
  }

  /** 加经验，返回触发的升级次数 */
  grantXp(amount: number): number {
    this.xp += Math.round(amount * this.stats.greed);
    let ups = 0;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level += 1;
      ups += 1;
    }
    return ups;
  }

  /** 生成三选一升级池 */
  rollChoices(count: number): UpgradeChoice[] {
    // 进化卡独立收集：满足条件必出，不参与普通池随机淘汰
    const evolveChoices: UpgradeChoice[] = [];
    const pool: UpgradeChoice[] = [];

    // 进化优先：满足条件的武器
    for (const w of this.weapons.values()) {
      const def = WEAPONS[w.id];
      // 进化武器 id 不在 WEAPONS 表中，直接跳过（显式防御，不依赖短路求值）
      if (!def) continue;
      if (
        !w.evolved &&
        def.evolveTo &&
        def.evolveWith &&
        w.level >= def.maxLevel &&
        (this.passives.get(def.evolveWith)?.level ?? 0) >= 5
      ) {
        evolveChoices.push(this.evolveChoice(def.evolveTo, w.id));
      }
    }

    // 武器升级
    for (const w of this.weapons.values()) {
      const def = WEAPONS[w.id];
      if (!def) continue;
      if (!w.evolved && w.level < def.maxLevel) {
        pool.push(this.weaponUpgradeChoice(w.id, w.level));
      }
    }
    // 进化武器成长：进化后不封顶，仍可继续强化至 E5 圆满
    for (const w of this.weapons.values()) {
      if (w.evolved && w.level < EVO_MAX_LEVEL) {
        pool.push(this.evolvedUpgradeChoice(w.id, w.level));
      }
    }
    // 新武器
    if (this.weapons.size < PLAYER_BASE.maxWeapons) {
      for (const id of Object.keys(WEAPONS)) {
        if (!this.weapons.has(id)) pool.push(this.newWeaponChoice(id));
      }
    }
    // 被动升级
    for (const p of this.passives.values()) {
      const def = PASSIVES[p.id];
      if (p.level < def.maxLevel) {
        pool.push(this.passiveUpgradeChoice(p.id, p.level));
      }
    }
    // 新被动
    if (this.passives.size < PLAYER_BASE.maxPassives) {
      for (const id of Object.keys(PASSIVES)) {
        if (!this.passives.has(id)) pool.push(this.newPassiveChoice(id));
      }
    }

    // 进化卡保底占坑，剩余名额用普通升级随机填充
    const slots = Math.max(0, count - evolveChoices.length);
    const rest = shuffle(pool).slice(0, slots);
    return shuffle([...evolveChoices, ...rest]).slice(0, count);
  }

  /**
   * 卡面稀有度规则（统一语义，颜色即价值）：
   * - 武器升级：按目标等级进阶 —— ≥6 传说 / ≥4 史诗 / 其余稀有
   * - 被动升级：按目标等级进阶 —— 5 级圆满为传说 / ≥3 史诗 / 其余稀有
   * - 新武器 / 新被动：固定史诗（获得新能力本身即是质变）
   * - 进化：evolve 专属色，独立于上述体系
   */
  private static cardRarity(targetLevel: number, maxLevel: number): Rarity {
    if (targetLevel >= maxLevel) return "legend";
    if (targetLevel >= 4) return "epic";
    return "rare";
  }

  private weaponUpgradeChoice(id: string, level: number): UpgradeChoice {
    const def = WEAPONS[id];
    const rarity = RunState.cardRarity(level + 1, def.maxLevel);
    return {
      id: `w_${id}`,
      name: def.name,
      desc: `升至 ${level + 1} 级 · ${def.levels[level].desc}`,
      color: RARITY[rarity].color,
      rarity,
      kind: "weapon",
      level: level + 1,
      apply: () => {
        const w = this.weapons.get(id)!;
        w.level += 1;
      },
    };
  }

  /** 进化武器强化卡：每级威力 +15%，逢偶数级弹幕 +1（与 WeaponSystem 的成长公式对应） */
  private evolvedUpgradeChoice(id: string, level: number): UpgradeChoice {
    const evo = EVOLUTIONS[id];
    const next = level + 1;
    const parts: string[] = [];
    if (Math.floor((next - 1) / 2) > Math.floor((level - 1) / 2)) {
      parts.push("弹幕 +1 · ");
    }
    parts.push(`威力 +${15 * (next - 1)}%`);
    if (next >= EVO_MAX_LEVEL) parts.push("，圆满");
    return {
      id: `w_${id}`,
      name: evo.name,
      desc: `强化至 ${next} 级 · ${parts.join("")}`,
      color: RARITY.legend.color,
      rarity: "legend",
      kind: "weapon",
      level: next,
      apply: () => {
        this.weapons.get(id)!.level += 1;
      },
    };
  }

  private newWeaponChoice(id: string): UpgradeChoice {
    const def = WEAPONS[id];
    return {
      id: `new_${id}`,
      name: def.name,
      desc: `获得新武器 · ${def.blurb}`,
      color: RARITY.epic.color,
      rarity: "epic",
      kind: "weapon",
      level: 1,
      apply: () =>
        this.weapons.set(id, { id, level: 1, evolved: false }),
    };
  }

  private passiveUpgradeChoice(id: string, level: number): UpgradeChoice {
    const def = PASSIVES[id];
    const rarity = RunState.cardRarity(level + 1, def.maxLevel);
    return {
      id: `p_${id}`,
      name: def.name,
      desc: `升至 ${level + 1} 级 · ${def.desc}`,
      color: RARITY[rarity].color,
      rarity,
      kind: "passive",
      level: level + 1,
      apply: () => {
        this.passives.get(id)!.level += 1;
        this.recomputeStats();
      },
    };
  }

  private newPassiveChoice(id: string): UpgradeChoice {
    const def = PASSIVES[id];
    return {
      id: `newp_${id}`,
      name: def.name,
      desc: `获得被动道具 · ${def.desc}`,
      color: RARITY.epic.color,
      rarity: "epic",
      kind: "passive",
      level: 1,
      apply: () => {
        this.passives.set(id, { id, level: 1 });
        this.recomputeStats();
      },
    };
  }

  private evolveChoice(evolveId: string, fromId: string): UpgradeChoice {
    const evo = EVOLUTIONS[evolveId];
    return {
      id: `evo_${evolveId}`,
      name: evo.name,
      desc: `${WEAPONS[fromId].name} 进化！${evo.blurb}`,
      color: RARITY.evolve.color,
      kind: "evolve",
      apply: () => {
        const w = this.weapons.get(fromId)!;
        w.evolved = true;
        // 进化后用进化 id 替换
        this.weapons.delete(fromId);
        this.weapons.set(evolveId, { id: evolveId, level: 1, evolved: true });
      },
    };
  }

  metaBonusLabel(id: MetaUpgradeId): number {
    return this.meta.upgrades[id] ?? 0;
  }

  /** 当前已进化武器数量 */
  get evolvedCount(): number {
    let n = 0;
    for (const w of this.weapons.values()) if (w.evolved) n++;
    return n;
  }
}

/** Fisher–Yates 洗牌（不引入 Phaser 依赖，保持纯逻辑） */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

