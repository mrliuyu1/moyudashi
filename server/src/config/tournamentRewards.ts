/**
 * 赛事奖励与奖杯/奖牌定义（个人赛 / 公会赛 / 周赛）
 *
 * 规则来源：客户端更新日志
 * - v0.9.0：个人赛门槛 10 分；第 1 名钻石、第 2–3 铂金、第 4–5 黄金、第 6–7 白银、第 8–10 青铜、第 11 名起参与；
 *           个人赛奖牌钻石 +5、铂金 +4、黄金 +3、其余 +2，有效全属性累计上限 1,000。
 * - v0.9.2：公会赛门槛 10 分；10–99 分按得分比例结算基础奖励，100 分以上沿用原阶梯；达标即得公会奖杯。
 * - v0.17.5：周赛六档奖牌。
 */

export const PERSONAL_REWARD_MIN_SCORE = 10;
export const GUILD_REWARD_MIN_SCORE = 10;
export const MEDAL_STAT_BONUS_CAP = 1000;

export const PERSONAL_MEDALS = [
  { id: 'diamond', name: '钻石奖牌', allStatBonus: 10, orderIndex: 0 },
  { id: 'platinum', name: '铂金奖牌', allStatBonus: 8, orderIndex: 1 },
  { id: 'gold', name: '黄金奖牌', allStatBonus: 6, orderIndex: 2 },
  { id: 'silver', name: '白银奖牌', allStatBonus: 4, orderIndex: 3 },
  { id: 'bronze', name: '青铜奖牌', allStatBonus: 2, orderIndex: 4 },
  { id: 'participation', name: '参与奖牌', allStatBonus: 1, orderIndex: 5 },
] as const;

export function personalMedalIdForRank(rank: number): string {
  if (rank <= 1) return 'diamond';
  if (rank <= 3) return 'platinum';
  if (rank <= 5) return 'gold';
  if (rank <= 7) return 'silver';
  if (rank <= 10) return 'bronze';
  return 'participation';
}

export const GUILD_TROPHIES = [
  { type: 'diamond', name: '钻石奖杯', bonusPerTrophy: 20 },
  { type: 'platinum', name: '白金奖杯', bonusPerTrophy: 16 },
  { type: 'gold', name: '黄金奖杯', bonusPerTrophy: 12 },
  { type: 'silver', name: '白银奖杯', bonusPerTrophy: 8 },
  { type: 'bronze', name: '青铜奖杯', bonusPerTrophy: 4 },
  { type: 'participation', name: '参与奖杯', bonusPerTrophy: 0 },
] as const;

export function guildTrophyTypeForRank(rank: number): string {
  if (rank <= 1) return 'diamond';
  if (rank <= 3) return 'platinum';
  if (rank <= 5) return 'gold';
  if (rank <= 7) return 'silver';
  if (rank <= 10) return 'bronze';
  return 'participation';
}

export function guildTrophyBonusOf(type: string): number {
  return GUILD_TROPHIES.find((t) => t.type === type)?.bonusPerTrophy ?? 0;
}

export const WEEKLY_MEDALS = [
  { id: 'champion', name: '周赛冠军奖牌', allStatBonus: 20, orderIndex: 0 },
  { id: 'runner_up', name: '周赛亚军奖牌', allStatBonus: 18, orderIndex: 1 },
  { id: 'third', name: '周赛季军奖牌', allStatBonus: 16, orderIndex: 2 },
  { id: 'fourth', name: '周赛第四名奖牌', allStatBonus: 14, orderIndex: 3 },
  { id: 'fifth', name: '周赛第五名奖牌', allStatBonus: 12, orderIndex: 4 },
  { id: 'participation', name: '周赛参与奖牌', allStatBonus: 10, orderIndex: 5 },
] as const;

export function weeklyMedalIdForRank(rank: number): string {
  if (rank <= 1) return 'champion';
  if (rank === 2) return 'runner_up';
  if (rank === 3) return 'third';
  if (rank === 4) return 'fourth';
  if (rank === 5) return 'fifth';
  return 'participation';
}
