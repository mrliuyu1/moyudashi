import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import {
  WEEKLY_MASTERY_LIMITS_KEY,
  normalizeWeeklyMasteryLimits,
  type WeeklyMasteryRarity,
} from '../config/weeklyShop.js';

export interface WeeklyMasteryLimitsState {
  limits: Record<WeeklyMasteryRarity, number>;
  updatedAt: string | null;
}

/** 读取后台配置的专精兑换上限（缺省回退内置默认值） */
export async function loadWeeklyMasteryLimits(): Promise<WeeklyMasteryLimitsState> {
  const row = (await db.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, WEEKLY_MASTERY_LIMITS_KEY)))[0];
  return {
    limits: normalizeWeeklyMasteryLimits(row?.value),
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

export async function saveWeeklyMasteryLimits(input: unknown): Promise<WeeklyMasteryLimitsState> {
  const limits = normalizeWeeklyMasteryLimits(input);
  const [row] = await db.insert(schema.globalSettings).values({ key: WEEKLY_MASTERY_LIMITS_KEY, value: limits })
    .onConflictDoUpdate({ target: [schema.globalSettings.key], set: { value: limits, updatedAt: new Date() } })
    .returning();
  return {
    limits,
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}
