import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

// 「奥秘指引」道具：使用后让接下来的抛竿必定产出奥秘品质鱼
export const ARCANE_GUIDE_ITEM_ID = 'arcane_guide';

function keyOf(playerId: string): string {
  return `next-cast-arcane:${playerId}`;
}

async function readCharges(playerId: string, conn: any): Promise<{ charges: number; row: any }> {
  const row = (await conn.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, keyOf(playerId))))[0];
  return { charges: Math.max(0, Number((row?.value as any)?.charges ?? 0)), row };
}

async function writeCharges(playerId: string, charges: number, conn: any): Promise<number> {
  const key = keyOf(playerId);
  const value = { charges: Math.max(0, charges), updatedAt: new Date().toISOString() };
  await conn.insert(schema.globalSettings).values({ key, value })
    .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value, updatedAt: new Date() } });
  return value.charges;
}

/** 当前积攒的「必出奥秘」次数 */
export async function loadArcaneGuideCharges(playerId: string, conn: any = db): Promise<number> {
  return (await readCharges(playerId, conn)).charges;
}

/** 使用道具时累加次数 */
export async function addArcaneGuideCharges(playerId: string, charges: number, conn: any = db): Promise<number> {
  const { charges: prev } = await readCharges(playerId, conn);
  return writeCharges(playerId, prev + Math.max(0, charges), conn);
}

/** 抛竿命中奥秘时消耗一次；返回消耗前的剩余次数 */
export async function consumeArcaneGuideCharge(playerId: string, conn: any = db): Promise<number> {
  const { charges } = await readCharges(playerId, conn);
  if (charges <= 0) return 0;
  return writeCharges(playerId, charges - 1, conn);
}
