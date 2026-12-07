import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { GUILD_TROPHIES } from '../config/tournamentRewards.js';

export type GuildTrophySummary = {
  trophies: Array<{ type: string; name: string; bonusPerTrophy: number; count: number; totalBonus: number }>;
  items: Array<{ trophyType: string; tournamentId: string; rank: number; awardedAt: string }>;
  counts: Record<string, number>;
  totalStatBonus: number;
};

/** 公会奖杯按类型汇总：奖杯属于公会，持续强化所有现任成员 */
export async function guildTrophySummary(guildId: string | null | undefined): Promise<GuildTrophySummary> {
  const rows = guildId
    ? await db.select().from(schema.guildTrophies).where(eq(schema.guildTrophies.guildId, guildId))
    : [];
  const counts: Record<string, number> = Object.fromEntries(GUILD_TROPHIES.map((t) => [t.type, 0]));
  for (const row of rows) {
    if (row.trophyType in counts) counts[row.trophyType] += 1;
  }
  const trophies = GUILD_TROPHIES.map((def) => ({
    type: def.type,
    name: def.name,
    bonusPerTrophy: def.bonusPerTrophy,
    count: counts[def.type] ?? 0,
    totalBonus: (counts[def.type] ?? 0) * def.bonusPerTrophy,
  }));
  return {
    trophies,
    items: rows.map((row) => ({
      trophyType: row.trophyType,
      tournamentId: row.tournamentId,
      rank: row.rank,
      awardedAt: row.awardedAt.toISOString(),
    })),
    counts,
    totalStatBonus: trophies.reduce((sum, t) => sum + t.totalBonus, 0),
  };
}
