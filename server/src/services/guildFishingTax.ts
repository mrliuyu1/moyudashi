import { and, desc, eq, sql } from 'drizzle-orm';
import * as schema from '../db/schema.js';
import { GUILD_CONFIG } from '../constants.js';

interface FishingGoldResult {
  gold?: number;
  directGoldGross?: number;
  guildTaxGold?: number;
  directGoldNet?: number;
  nonTaxableGold?: number;
  guildTaxRatePercent?: number;
  caughtAt?: string;
}

export function splitFishingGold(directGoldGross: number, taxRatePercent: number, nonTaxableGold = 0) {
  const rate = Math.max(0, Math.min(GUILD_CONFIG.taxRateMaxPercent, taxRatePercent));
  const guildTaxGold = Math.floor(directGoldGross * rate / 100);
  return {
    gold: directGoldGross - guildTaxGold + nonTaxableGold,
    directGoldGross,
    guildTaxGold,
    directGoldNet: directGoldGross - guildTaxGold,
    nonTaxableGold,
    guildTaxRatePercent: rate,
  };
}

export function summarizeFishingGold(results: FishingGoldResult[]) {
  const totals = { gold: 0, directGoldGross: 0, guildTaxGold: 0, directGoldNet: 0, nonTaxableGold: 0 };
  for (const result of results) {
    const gold = Number(result.gold ?? 0);
    const tax = Number(result.guildTaxGold ?? 0);
    const nonTaxable = Number(result.nonTaxableGold ?? 0);
    const net = Number(result.directGoldNet ?? gold - nonTaxable);
    totals.gold += gold;
    totals.directGoldGross += Number(result.directGoldGross ?? net + tax);
    totals.guildTaxGold += tax;
    totals.directGoldNet += net;
    totals.nonTaxableGold += nonTaxable;
  }
  return totals;
}

const taxDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});

// 与玩家奖励、批次进度处于同一事务，重试同步不会重复扣税或重复入库。
export async function applyGuildFishingTaxTx(tx: any, playerId: string, results: FishingGoldResult[]) {
  if (!results.length) return summarizeFishingGold(results);
  const [guild] = await tx.select({
    guildId: schema.guilds.id,
    taxRatePercent: schema.guilds.taxRatePercent,
  }).from(schema.guildMembers)
    .innerJoin(schema.guilds, eq(schema.guilds.id, schema.guildMembers.guildId))
    .where(eq(schema.guildMembers.playerId, playerId));

  const dailyTaxes = new Map<string, number>();
  for (const result of results) {
    // 读取当前公会与税率，不使用开钓时可能已经过期的快照。
    const nonTaxableGold = Number(result.nonTaxableGold ?? 0);
    const directGoldGross = Number(result.directGoldGross ?? Number(result.gold ?? 0) - nonTaxableGold);
    Object.assign(result, splitFishingGold(directGoldGross, Number(guild?.taxRatePercent ?? 0), nonTaxableGold));
    if (!result.guildTaxGold) continue;
    const date = taxDateFormatter.format(result.caughtAt ? new Date(result.caughtAt) : new Date());
    dailyTaxes.set(date, (dailyTaxes.get(date) ?? 0) + result.guildTaxGold);
  }
  const totals = summarizeFishingGold(results);
  if (!guild || totals.guildTaxGold <= 0) return totals;

  await tx.update(schema.guilds).set({
    treasuryGold: sql`${schema.guilds.treasuryGold} + ${totals.guildTaxGold}`,
  }).where(eq(schema.guilds.id, guild.guildId));
  await tx.update(schema.guildMembers).set({
    totalTaxContributed: sql`${schema.guildMembers.totalTaxContributed} + ${totals.guildTaxGold}`,
  }).where(and(
    eq(schema.guildMembers.guildId, guild.guildId),
    eq(schema.guildMembers.playerId, playerId),
  ));
  // 固定日期顺序，跨日批次并发结算时保持相同的加锁顺序。
  for (const [date, amount] of [...dailyTaxes].sort(([a], [b]) => a.localeCompare(b))) {
    await tx.insert(schema.guildDailyTaxes).values({ guildId: guild.guildId, date, amount })
      .onConflictDoUpdate({
        target: [schema.guildDailyTaxes.guildId, schema.guildDailyTaxes.date],
        set: { amount: sql`${schema.guildDailyTaxes.amount} + ${amount}` },
      });
  }
  return totals;
}

export async function loadRecentGuildTaxes(conn: any, guildId: string) {
  return conn.select({ date: schema.guildDailyTaxes.date, amount: schema.guildDailyTaxes.amount })
    .from(schema.guildDailyTaxes)
    .where(eq(schema.guildDailyTaxes.guildId, guildId))
    .orderBy(desc(schema.guildDailyTaxes.date))
    .limit(7);
}
