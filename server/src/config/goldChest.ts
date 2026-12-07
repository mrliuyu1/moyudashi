export const GOLD_CHEST_MIN_MULTIPLIER = 50;
export const GOLD_CHEST_MAX_MULTIPLIER = 100;

/** 金币宝箱自动开启，奖励按本杆税前金币计算，幸运宝藏天赋额外增加收益。 */
export function rollGoldChestReward(directGoldGross: number, bonusPercent = 0, random = Math.random) {
  const goldMultiplier = GOLD_CHEST_MIN_MULTIPLIER
    + Math.floor(random() * (GOLD_CHEST_MAX_MULTIPLIER - GOLD_CHEST_MIN_MULTIPLIER + 1));
  const chestGoldBonusPercent = Math.max(0, bonusPercent);
  const chestGold = Math.floor(Math.max(0, directGoldGross) * goldMultiplier * (1 + chestGoldBonusPercent / 100));
  return { goldMultiplier, chestGoldBonusPercent, chestGold };
}
