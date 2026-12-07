import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { MEDAL_STAT_BONUS_CAP } from '../config/tournamentRewards.js';
import { weeklyTournamentHistory } from './weeklyHistory.js';

export async function weeklyMedalCollection(playerId: string, conn: any = db) {
  const now = new Date();
  const [owned, definitions] = await Promise.all([
    conn.select().from(schema.playerWeeklyMedals).where(eq(schema.playerWeeklyMedals.playerId, playerId)),
    conn.select().from(schema.weeklyTournamentMedals).orderBy(schema.weeklyTournamentMedals.orderIndex, schema.weeklyTournamentMedals.id),
  ]) as [(typeof schema.playerWeeklyMedals.$inferSelect)[], (typeof schema.weeklyTournamentMedals.$inferSelect)[]];
  const counts = new Map<string, number>();
  for (const medal of owned) counts.set(medal.medalId, (counts.get(medal.medalId) ?? 0) + 1);
  // Use the exact definition IDs and values consumed by loadPlayerContext;
  // legacy rank buckets must not change either a medal's type or its bonus.
  const medals = definitions.map(definition => ({
    type: definition.id, name: definition.name, count: counts.get(definition.id) ?? 0,
    bonusPerMedal: definition.allStatBonus, rawBonus: (counts.get(definition.id) ?? 0) * definition.allStatBonus,
  }));
  const rawStatBonus = medals.reduce((total, medal) => total + medal.rawBonus, 0);
  const recent = owned.length ? (await weeklyTournamentHistory(playerId, { limit: 5 }, conn, now, true)).items : [];
  return { medals, rawStatBonus, effectiveStatBonus: Math.min(MEDAL_STAT_BONUS_CAP, rawStatBonus), statBonusCap: MEDAL_STAT_BONUS_CAP,
    recent, serverTime: now.toISOString() };
}
