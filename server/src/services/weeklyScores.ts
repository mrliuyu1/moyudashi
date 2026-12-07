import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

export type WeeklyGroupScore = {
  playerId: string; score: string; fishHitCount: number; legendaryHitCount: number;
  mythicHitCount: number; exoticHitCount: number; arcaneHitCount: number; reachedScoreAt: Date;
};

/** Return one row per player, keeping raw catch records in PostgreSQL. */
export async function loadWeeklyGroupScores(cycle: number, groupId: number, conn: any = db): Promise<WeeklyGroupScore[]> {
  return (await conn.execute(sql`
    select e.player_id as "playerId", sum(e.points)::text as score,
      count(*)::integer as "fishHitCount",
      count(*) filter (where f.rarity='legendary')::integer as "legendaryHitCount",
      count(*) filter (where f.rarity='mythic')::integer as "mythicHitCount",
      count(*) filter (where f.rarity='exotic')::integer as "exoticHitCount",
      count(*) filter (where f.rarity='arcane')::integer as "arcaneHitCount",
      max(e.caught_at) as "reachedScoreAt"
    from weekly_tournament_catch_events e left join fish f on f.id=e.fish_id
    where e.cycle_sequence=${cycle} and e.group_public_id=${groupId}
    group by e.player_id order by min(e.caught_at), e.player_id
  `)).rows;
}

export async function loadWeeklyEarnedPoints(playerId: string, conn: any = db): Promise<number> {
  const result = await conn.select({ total: sql<string>`coalesce(sum(${schema.weeklyTournamentCatchEvents.points}),0)::text` })
    .from(schema.weeklyTournamentCatchEvents).where(eq(schema.weeklyTournamentCatchEvents.playerId, playerId));
  return Number(result[0]?.total ?? 0);
}

export type UnsettledWeeklyScore = { cycleSequence: number; groupPublicId: number; playerId: string; points: string };

/** An index lookup of the week range skips completed weeks before reading their catch details. */
export async function loadUnsettledWeeklyScores(currentCycle: number, conn: any = db): Promise<UnsettledWeeklyScore[]> {
  const [range, settled] = await Promise.all([
    conn.execute(sql`
      select min(cycle_sequence) as first, max(cycle_sequence) as last
      from weekly_tournament_catch_events where cycle_sequence < ${currentCycle}
    `),
    conn.select({ key: schema.globalSettings.key }).from(schema.globalSettings)
      .where(sql`${schema.globalSettings.key} like 'weekly-settled:%'`),
  ]);
  const bounds = range.rows[0];
  if (bounds?.first == null || bounds?.last == null) return [];
  const done = new Set(settled.map((row: { key: string }) => Number(row.key.slice('weekly-settled:'.length))));
  const pending: number[] = [];
  for (let cycle = Number(bounds.first); cycle <= Number(bounds.last); cycle++) if (!done.has(cycle)) pending.push(cycle);
  if (!pending.length) return [];
  return (await conn.execute(sql`
    select e.cycle_sequence as "cycleSequence", e.group_public_id as "groupPublicId",
      e.player_id as "playerId", sum(e.points)::text as points
    from weekly_tournament_catch_events e
    where e.cycle_sequence in (${sql.join(pending.map(cycle => sql`${cycle}`), sql`, `)})
    group by e.cycle_sequence, e.group_public_id, e.player_id
    order by e.cycle_sequence, e.group_public_id, min(e.caught_at), e.player_id
  `)).rows;
}
