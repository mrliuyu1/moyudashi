import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { finalizePage, parseOffsetCursor } from '../util/pagination.js';
import { currentWeeklyCycleSequence, weeklyCycleWindow } from './tournamentScoring.js';
import { weeklyRewardForRank } from './jobs.js';
import { hiddenBotPlayerIds } from './botVisibility.js';
import { excludedPlayerIds } from './leaderboardExclusion.js';

type Group = { cycle: number; groupId: number | null };
type Aggregate = { cycle: number; groupId: number; playerId: string; score: string; fishHitCount: number; legendaryHitCount: number; mythicHitCount: number; exoticHitCount: number; arcaneHitCount: number; reachedScoreAt: Date };
const querySchema = z.object({ cursor: z.string().regex(/^\d{1,16}$/).optional(), limit: z.coerce.number().int().min(1).max(50).default(10) });

export async function weeklyTournamentHistory(playerId: string, input: unknown = {}, conn: any = db, now = new Date(), awardedOnly = false) {
  const query = querySchema.parse(input);
  const offset = parseOffsetCursor(query.cursor);
  const cycle = currentWeeklyCycleSequence(now);
  // Prefer the saved group assignment. Catch events and awarded medals retain
  // access to older weeks even if a legacy assignment is missing.
  const candidates = (await conn.execute(sql`
    with memberships as (
      select cycle_sequence as cycle, group_public_id as group_id, 0 as priority
      from weekly_tournament_groups where player_id = ${playerId} and cycle_sequence < ${cycle}
      union all
      select cycle_sequence, group_public_id, 1 from weekly_tournament_catch_events
      where player_id = ${playerId} and cycle_sequence < ${cycle} group by cycle_sequence, group_public_id
      union all
      select cycle_sequence, null::integer, 2 from player_weekly_medals
      where player_id = ${playerId} and cycle_sequence < ${cycle}
    )
    select cycle, (array_agg(group_id order by priority, group_id))[1] as "groupId"
    from memberships
    ${awardedOnly ? sql`where exists (select 1 from player_weekly_medals m where m.player_id = ${playerId} and m.cycle_sequence = memberships.cycle)` : sql``}
    group by cycle order by cycle desc limit ${query.limit + 1} offset ${offset}
  `)).rows as Group[];
  const { items: groups, nextCursor } = finalizePage(candidates, offset, query.limit);
  if (!groups.length) return { items: [], nextCursor: null, serverTime: now.toISOString() };
  const cycles = groups.map(group => group.cycle);
  const grouped = groups.filter((group): group is Group & { groupId: number } => group.groupId !== null);
  const pairCondition = or(...grouped.map(group => and(eq(schema.weeklyTournamentGroups.cycleSequence, group.cycle), eq(schema.weeklyTournamentGroups.groupPublicId, group.groupId))));
  const [aggregates, memberships, medals, definitions, settings, hidden, excluded] = await Promise.all([
    grouped.length ? conn.execute(sql`
      select e.cycle_sequence as cycle, e.group_public_id as "groupId", e.player_id as "playerId",
        sum(e.points)::text as score, count(*)::integer as "fishHitCount",
        count(*) filter (where f.rarity = 'legendary')::integer as "legendaryHitCount",
        count(*) filter (where f.rarity = 'mythic')::integer as "mythicHitCount",
        count(*) filter (where f.rarity = 'exotic')::integer as "exoticHitCount",
        count(*) filter (where f.rarity = 'arcane')::integer as "arcaneHitCount", max(e.caught_at) as "reachedScoreAt"
      from weekly_tournament_catch_events e
      join (values ${sql.join(grouped.map(group => sql`(${group.cycle}::integer, ${group.groupId}::integer)`), sql`, `)}) selected(cycle, group_id)
        on e.cycle_sequence = selected.cycle and e.group_public_id = selected.group_id
      left join fish f on f.id = e.fish_id
      group by e.cycle_sequence, e.group_public_id, e.player_id
    `).then((result: any) => result.rows as Aggregate[]) : Promise.resolve([] as Aggregate[]),
    grouped.length ? conn.select().from(schema.weeklyTournamentGroups).where(pairCondition) : Promise.resolve([]),
    conn.select().from(schema.playerWeeklyMedals).where(inArray(schema.playerWeeklyMedals.cycleSequence, cycles)),
    conn.select().from(schema.weeklyTournamentMedals),
    conn.select().from(schema.globalSettings).where(inArray(schema.globalSettings.key, cycles.map(value => `weekly-settled:${value}`))),
    hiddenBotPlayerIds(), excludedPlayerIds(),
  ]) as [Aggregate[], (typeof schema.weeklyTournamentGroups.$inferSelect)[], (typeof schema.playerWeeklyMedals.$inferSelect)[], (typeof schema.weeklyTournamentMedals.$inferSelect)[], (typeof schema.globalSettings.$inferSelect)[], Set<string>, Set<string>];
  const ids = [...new Set([playerId, ...aggregates.map(row => row.playerId), ...memberships.map(row => row.playerId)])];
  const identities = await conn.select({ player: schema.players, guildTag: schema.guilds.tag, title: schema.titles,
    isSystem: sql<boolean>`${schema.accounts.email} like '%@system.reelax.local'`,
  }).from(schema.players).innerJoin(schema.accounts, eq(schema.players.accountId, schema.accounts.id))
    .leftJoin(schema.guildMembers, eq(schema.guildMembers.playerId, schema.players.id))
    .leftJoin(schema.guilds, eq(schema.guilds.id, schema.guildMembers.guildId))
    .leftJoin(schema.titles, eq(schema.titles.id, schema.players.equippedTitleId)).where(inArray(schema.players.id, ids));
  type Identity = { player: typeof schema.players.$inferSelect; guildTag: string | null; title: typeof schema.titles.$inferSelect | null; isSystem: boolean };
  const identityMap = new Map<string, Identity>((identities as Identity[]).map(row => [row.player.id, row]));
  const medalMap = new Map(medals.map(row => [`${row.cycleSequence}:${row.playerId}`, row]));
  const definitionMap = new Map(definitions.map(row => [row.id, row]));
  const settledCycles = new Set(settings.map(row => row.key));
  const items = groups.map(group => {
    const window = weeklyCycleWindow(group.cycle);
    const zero = (id: string): Aggregate => ({ cycle: group.cycle, groupId: group.groupId ?? 0, playerId: id, score: '0', fishHitCount: 0,
      legendaryHitCount: 0, mythicHitCount: 0, exoticHitCount: 0, arcaneHitCount: 0, reachedScoreAt: window.startAt });
    const participants = new Map(aggregates.filter(row => row.cycle === group.cycle && row.groupId === group.groupId).map(row => [row.playerId, row]));
    for (const row of memberships.filter(row => row.cycleSequence === group.cycle && row.groupPublicId === group.groupId)) {
      if (!participants.has(row.playerId)) participants.set(row.playerId, zero(row.playerId));
    }
    if (!participants.has(playerId)) participants.set(playerId, zero(playerId));
    // Awarded ranks are the authoritative result, including ties and ranks of
    // players currently hidden from leaderboards. Never rerank after filtering.
    const sorted = [...participants.values()].sort((a, b) => Number(b.score) - Number(a.score)
      || new Date(a.reachedScoreAt).getTime() - new Date(b.reachedScoreAt).getTime() || a.playerId.localeCompare(b.playerId));
    const rows = sorted.map((row, index) => {
      const identity = identityMap.get(row.playerId);
      const medal = medalMap.get(`${group.cycle}:${row.playerId}`);
      const rank = medal?.rank ?? index + 1;
      const expected = weeklyRewardForRank(rank);
      const medalId = medal?.medalId ?? expected.medalId;
      const reward = medal || Number(row.score) > 0 ? { relics: expected.relics, fragments: expected.fragments,
        arcaneChestQuantity: 0, mythicChestQuantity: 0, medalType: medalId, medalStatBonus: definitionMap.get(medalId)?.allStatBonus ?? 0 } : null;
      const title = identity?.title;
      return {
        rank, playerId: row.playerId, publicId: identity?.player.publicId ?? 0, nickname: identity?.player.nickname ?? '匿名钓手',
        guildTag: identity?.guildTag ?? null,
        equippedTitle: title ? { id: title.id, name: title.name, description: title.description, imagePath: title.imagePath,
          style: title.textColor ? { textColor: title.textColor, backgroundColor: title.backgroundColor, borderColor: title.borderColor, borderEffect: title.borderEffect } : undefined } : null,
        nameStyle: { mode: identity?.player.nameStyleMode ?? 'default', colors: identity?.player.nameStyleColors ?? [], angle: identity?.player.nameStyleAngle ?? undefined },
        score: Number(row.score), fishHitCount: row.fishHitCount, legendaryHitCount: row.legendaryHitCount,
        mythicHitCount: row.mythicHitCount, exoticHitCount: row.exoticHitCount, arcaneHitCount: row.arcaneHitCount,
        reachedScoreAt: new Date(row.reachedScoreAt).toISOString(), isMe: row.playerId === playerId, isRewardEligible: reward !== null,
        reward, rewardStatus: medal ? 'paid' : reward ? 'pending' : 'none',
      };
    }).sort((a, b) => a.rank - b.rank || b.score - a.score || a.playerId.localeCompare(b.playerId));
    const me = rows.find(row => row.isMe)!;
    const ranking = rows.filter(row => row.isMe || (!hidden.has(row.playerId) && !excluded.has(row.playerId) && !identityMap.get(row.playerId)?.isSystem));
    return { tournamentId: `weekly-${group.cycle}`, sequence: group.cycle, groupPublicId: group.groupId,
      status: settledCycles.has(`weekly-settled:${group.cycle}`) ? 'completed' : 'finalizing', startAt: window.startAt.toISOString(), endAt: window.endAt.toISOString(),
      finalRank: me.rank, score: me.score, fishHitCount: me.fishHitCount, legendaryHitCount: me.legendaryHitCount, mythicHitCount: me.mythicHitCount,
      exoticHitCount: me.exoticHitCount, arcaneHitCount: me.arcaneHitCount, reward: me.reward, rewardStatus: me.rewardStatus, ranking };
  });
  return { items, nextCursor, serverTime: now.toISOString() };
}
