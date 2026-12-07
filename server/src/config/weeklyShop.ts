// 周赛商店「专精补给」的每周兑换上限。
// 默认值集中在这里，运行时以 global_settings 的 `weekly-shop.mastery-limits` 覆盖，
// 后台可直接改，前台 /api/weekly-tournaments/shop 返回的 weeklyLimit 会同步生效。

export const WEEKLY_MASTERY_RARITIES = [
  'common', 'uncommon', 'fine', 'rare', 'epic', 'legendary', 'mythic', 'exotic', 'arcane',
] as const;

export type WeeklyMasteryRarity = (typeof WEEKLY_MASTERY_RARITIES)[number];

export const WEEKLY_MASTERY_DEFAULT_LIMITS: Record<WeeklyMasteryRarity, number> = {
  common: 5,
  uncommon: 3,
  fine: 3,
  rare: 2,
  epic: 2,
  legendary: 2,
  mythic: 2,
  exotic: 2,
  arcane: 1,
};

/** 各稀有度专精补给的商品元信息（名称 / 单价 / 单次增加进度），上限不在此处 */
export const WEEKLY_MASTERY_META: Record<WeeklyMasteryRarity, { name: string; label: string; price: number; progressQuantity: number }> = {
  common: { name: '普通专精补给', label: '普通', price: 50000, progressQuantity: 1000 },
  uncommon: { name: '罕见专精补给', label: '罕见', price: 100000, progressQuantity: 600 },
  fine: { name: '精良专精补给', label: '精良', price: 120000, progressQuantity: 300 },
  rare: { name: '稀有专精补给', label: '稀有', price: 150000, progressQuantity: 90 },
  epic: { name: '史诗专精补给', label: '史诗', price: 180000, progressQuantity: 24 },
  legendary: { name: '传说专精补给', label: '传说', price: 240000, progressQuantity: 8 },
  mythic: { name: '神话专精补给', label: '神话', price: 300000, progressQuantity: 3 },
  exotic: { name: '奇异专精补给', label: '奇异', price: 600000, progressQuantity: 1 },
  arcane: { name: '奥秘专精补给', label: '奥秘', price: 1200000, progressQuantity: 1 },
};

export const WEEKLY_MASTERY_LIMITS_KEY = 'weekly-shop.mastery-limits';

/** 每周兑换上限允许的区间：0 表示本周不可兑换，不设上限（仅防误填超出安全整数） */
export const WEEKLY_MASTERY_LIMIT_MIN = 0;
export const WEEKLY_MASTERY_LIMIT_MAX = Number.MAX_SAFE_INTEGER;

/** 把任意来源的配置对象收敛成完整、合法的上限表（缺项回退默认值） */
export function normalizeWeeklyMasteryLimits(raw: unknown): Record<WeeklyMasteryRarity, number> {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const result = { ...WEEKLY_MASTERY_DEFAULT_LIMITS };
  for (const rarity of WEEKLY_MASTERY_RARITIES) {
    const value = source[rarity];
    const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (!Number.isFinite(num)) continue;
    const int = Math.round(num);
    if (int < WEEKLY_MASTERY_LIMIT_MIN || int > WEEKLY_MASTERY_LIMIT_MAX) continue;
    result[rarity] = int;
  }
  return result;
}
