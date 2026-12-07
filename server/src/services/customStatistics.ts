import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { AppError } from '../util/errors.js';
import { RARITY_ORDER } from '../constants.js';

/**
 * 自定义统计（钓鱼页「自定义统计」面板）。
 *
 * 玩家设定时长后从开始时刻单独累计鱼获/其他收获/金币收支，到时自动结算进历史。
 * 数据存放在 global_settings 的 `custom-statistics:<playerId>` 键下，无需建表：
 *   { current: Session | null, history: Session[] }
 */

export type CustomStatisticsHarvest = {
  casts: number;
  fishByRarity: Record<string, number>;
  gear: number;
  chests: number;
  relics: number;
  artifactLevels: number;
  goldIncome: number;
  baitCost: number;
  netGold: number;
};

export type CustomStatisticsSession = {
  id: string;
  status: 'active' | 'completed' | 'stopped';
  durationHours: number;
  startedAt: string;
  scheduledEndAt: string;
  endedAt: string | null;
  harvest: CustomStatisticsHarvest;
};

type CustomStatisticsSetting = {
  current: CustomStatisticsSession | null;
  history: CustomStatisticsSession[];
};

export const CUSTOM_STATISTICS_MAX_HISTORY = 20;
export const CUSTOM_STATISTICS_MAX_DURATION_HOURS = 24;

function keyOf(playerId: string): string {
  return `custom-statistics:${playerId}`;
}

export function emptyCustomStatisticsHarvest(): CustomStatisticsHarvest {
  return {
    casts: 0,
    fishByRarity: Object.fromEntries(RARITY_ORDER.map((rarity) => [rarity, 0])),
    gear: 0,
    chests: 0,
    relics: 0,
    artifactLevels: 0,
    goldIncome: 0,
    baitCost: 0,
    netGold: 0,
  };
}

function normalizeSession(raw: any): CustomStatisticsSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const status = raw.status === 'active' || raw.status === 'stopped' || raw.status === 'completed' ? raw.status : null;
  if (!status || typeof raw.startedAt !== 'string' || typeof raw.scheduledEndAt !== 'string') return null;
  const harvest = emptyCustomStatisticsHarvest();
  const rawHarvest = raw.harvest ?? {};
  harvest.casts = Math.max(0, Math.floor(Number(rawHarvest.casts ?? 0)));
  harvest.gear = Math.max(0, Math.floor(Number(rawHarvest.gear ?? 0)));
  harvest.chests = Math.max(0, Math.floor(Number(rawHarvest.chests ?? 0)));
  harvest.relics = Math.max(0, Math.floor(Number(rawHarvest.relics ?? 0)));
  harvest.artifactLevels = Math.max(0, Math.floor(Number(rawHarvest.artifactLevels ?? 0)));
  harvest.goldIncome = Number(rawHarvest.goldIncome ?? 0);
  harvest.baitCost = Number(rawHarvest.baitCost ?? 0);
  harvest.netGold = Number(rawHarvest.netGold ?? harvest.goldIncome - harvest.baitCost);
  const rawByRarity = rawHarvest.fishByRarity ?? {};
  for (const rarity of RARITY_ORDER) {
    harvest.fishByRarity[rarity] = Math.max(0, Math.floor(Number(rawByRarity[rarity] ?? 0)));
  }
  return {
    id: String(raw.id ?? ''),
    status,
    durationHours: Math.max(1, Math.min(CUSTOM_STATISTICS_MAX_DURATION_HOURS, Number(raw.durationHours ?? 1))),
    startedAt: raw.startedAt,
    scheduledEndAt: raw.scheduledEndAt,
    endedAt: typeof raw.endedAt === 'string' ? raw.endedAt : null,
    harvest,
  };
}

async function readSetting(playerId: string, conn: any = db): Promise<CustomStatisticsSetting> {
  const row = (await conn.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, keyOf(playerId))))[0];
  const value = (row?.value ?? {}) as any;
  const current = normalizeSession(value.current);
  const history = Array.isArray(value.history)
    ? value.history.map(normalizeSession).filter(Boolean) as CustomStatisticsSession[]
    : [];
  return { current, history: history.slice(0, CUSTOM_STATISTICS_MAX_HISTORY) };
}

async function writeSetting(playerId: string, setting: CustomStatisticsSetting, conn: any = db): Promise<void> {
  const key = keyOf(playerId);
  const value = { current: setting.current, history: setting.history.slice(0, CUSTOM_STATISTICS_MAX_HISTORY) };
  await conn.insert(schema.globalSettings).values({ key, value })
    .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value, updatedAt: new Date() } });
}

function archive(setting: CustomStatisticsSetting, session: CustomStatisticsSession): void {
  setting.history = [session, ...setting.history.filter((item) => item.id !== session.id)]
    .slice(0, CUSTOM_STATISTICS_MAX_HISTORY);
}

/** 到点自动收尾；返回是否发生了状态变更（需要回写）。 */
function finalizeIfDue(setting: CustomStatisticsSetting, now = Date.now()): boolean {
  const current = setting.current;
  if (!current || current.status !== 'active') return false;
  const endsAt = Date.parse(current.scheduledEndAt);
  if (!Number.isFinite(endsAt) || now < endsAt) return false;
  current.status = 'completed';
  current.endedAt = new Date(endsAt).toISOString();
  archive(setting, { ...current });
  return true;
}

/** 读取当前统计（自动处理到点结束），供 /api/fishing/state 使用。 */
export async function loadCustomStatistics(playerId: string, conn: any = db): Promise<CustomStatisticsSetting> {
  const setting = await readSetting(playerId, conn);
  if (finalizeIfDue(setting)) await writeSetting(playerId, setting, conn);
  return setting;
}

export async function startCustomStatistics(playerId: string, durationHours: number): Promise<CustomStatisticsSetting> {
  const hours = Math.floor(Number(durationHours));
  if (!Number.isFinite(hours) || hours < 1 || hours > CUSTOM_STATISTICS_MAX_DURATION_HOURS) {
    throw new AppError('CUSTOM_STATISTICS_DURATION_INVALID', `统计时长需在 1~${CUSTOM_STATISTICS_MAX_DURATION_HOURS} 小时之间。`);
  }
  const setting = await readSetting(playerId);
  finalizeIfDue(setting);
  if (setting.current && setting.current.status === 'active') {
    throw new AppError('CUSTOM_STATISTICS_ALREADY_ACTIVE', '已有一个进行中的自定义统计。');
  }
  const now = new Date();
  const scheduledEndAt = new Date(now.getTime() + hours * 60 * 60 * 1000);
  setting.current = {
    id: `cs_${playerId.slice(0, 8)}_${now.getTime().toString(36)}`,
    status: 'active',
    durationHours: hours,
    startedAt: now.toISOString(),
    scheduledEndAt: scheduledEndAt.toISOString(),
    endedAt: null,
    harvest: emptyCustomStatisticsHarvest(),
  };
  await writeSetting(playerId, setting);
  return setting;
}

export async function stopCustomStatistics(playerId: string): Promise<CustomStatisticsSetting> {
  const setting = await readSetting(playerId);
  finalizeIfDue(setting);
  const current = setting.current;
  if (!current || current.status !== 'active') {
    throw new AppError('CUSTOM_STATISTICS_NOT_ACTIVE', '当前没有进行中的自定义统计。');
  }
  current.status = 'stopped';
  current.endedAt = new Date().toISOString();
  archive(setting, { ...current });
  await writeSetting(playerId, setting);
  return setting;
}

/**
 * 结算抛竿时累加进当前统计。超出结束时刻的抛竿不计入（与界面上的倒计时一致）。
 * 传入的 delta 与每日统计口径一致：鱼按稀有度累计尾数。
 */
export async function recordCustomStatisticsHarvest(
  conn: any,
  playerId: string,
  delta: {
    casts: number;
    fishByRarity: Record<string, number>;
    gear: number;
    chests: number;
    relics: number;
    artifactLevels: number;
    goldIncome: number;
    baitCost: number;
  },
): Promise<void> {
  if (delta.casts <= 0) return;
  const setting = await readSetting(playerId, conn);
  const current = setting.current;
  if (!current || current.status !== 'active') {
    if (finalizeIfDue(setting)) await writeSetting(playerId, setting, conn);
    return;
  }
  const endsAt = Date.parse(current.scheduledEndAt);
  if (Number.isFinite(endsAt) && Date.now() >= endsAt) {
    finalizeIfDue(setting);
    await writeSetting(playerId, setting, conn);
    return;
  }
  const harvest = current.harvest;
  harvest.casts += delta.casts;
  for (const rarity of RARITY_ORDER) {
    const amount = Math.max(0, Math.floor(Number(delta.fishByRarity[rarity] ?? 0)));
    if (amount > 0) harvest.fishByRarity[rarity] = (harvest.fishByRarity[rarity] ?? 0) + amount;
  }
  harvest.gear += Math.max(0, Math.floor(delta.gear));
  harvest.chests += Math.max(0, Math.floor(delta.chests));
  harvest.relics += Math.max(0, Math.floor(delta.relics));
  harvest.artifactLevels += Math.max(0, Math.floor(delta.artifactLevels));
  harvest.goldIncome += Number(delta.goldIncome ?? 0);
  harvest.baitCost += Number(delta.baitCost ?? 0);
  harvest.netGold = harvest.goldIncome - harvest.baitCost;
  await writeSetting(playerId, setting, conn);
}

export async function customStatisticsHistory(playerId: string): Promise<{ items: CustomStatisticsSession[] }> {
  const setting = await loadCustomStatistics(playerId);
  return { items: setting.history };
}
