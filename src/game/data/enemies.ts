import type { EnemyDef, EnemyKind } from "../types";

/**
 * 数值经过全局节奏校准：
 * - xpValue 对齐新经验曲线（全程目标 25~30 级，升级不再打断式轰炸）
 * - Boss 血量按阶数陡增（1 + idx × 1.05），首只 Boss 在 2 分钟时约 15 秒可斩杀
 */
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  slime: {
    kind: "slime",
    texture: "enemy_slime",
    baseHp: 14,
    speed: 58,
    contactDamage: 8,
    xpValue: 2,
    // 32px 纹理：显示约 22px，碰撞半径按纹理像素（缩放前）
    scale: 0.7,
    radius: 13,
    weight: 10,
    unlockAt: 0,
  },
  bat: {
    kind: "bat",
    texture: "enemy_bat",
    baseHp: 10,
    speed: 96,
    contactDamage: 7,
    xpValue: 2,
    scale: 0.62,
    radius: 12,
    weight: 6,
    unlockAt: 45,
  },
  wisp: {
    kind: "wisp",
    texture: "enemy_wisp",
    baseHp: 26,
    speed: 70,
    contactDamage: 11,
    xpValue: 4,
    scale: 0.72,
    radius: 13,
    weight: 4,
    unlockAt: 120,
  },
  brute: {
    kind: "brute",
    texture: "enemy_brute",
    baseHp: 70,
    speed: 42,
    contactDamage: 18,
    xpValue: 8,
    scale: 1.05,
    radius: 14,
    weight: 2,
    unlockAt: 180,
  },
  boss: {
    kind: "boss",
    texture: "enemy_boss",
    baseHp: 700,
    speed: 48,
    contactDamage: 26,
    xpValue: 60,
    // 48px 纹理：显示约 84px
    scale: 1.75,
    radius: 21,
    weight: 0,
    unlockAt: 0,
    isBoss: true,
  },
};

/** 根据时间返回可刷普通怪的权重表 */
export function pickEnemyKind(elapsedSec: number): EnemyKind {
  const available = (Object.keys(ENEMIES) as EnemyKind[]).filter(
    (k) => k !== "boss" && ENEMIES[k].unlockAt <= elapsedSec,
  );
  const total = available.reduce((sum, k) => sum + ENEMIES[k].weight, 0);
  let roll = Math.random() * total;
  for (const k of available) {
    roll -= ENEMIES[k].weight;
    if (roll <= 0) return k;
  }
  return "slime";
}
