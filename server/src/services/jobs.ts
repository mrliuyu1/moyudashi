import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { eq, desc, asc, sql, lt, and, isNull, isNotNull, lte } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { computeLeaderboard } from '../routes/leaderboards.js';
import { currentWeeklyCycleSequence } from './tournamentScoring.js';
import { loadUnsettledWeeklyScores } from './weeklyScores.js';
import { startBotSimulation } from './botSimulation.js';
import { settleDueWorldBossSessions } from '../routes/worldBoss.js';
import { activateDueTournaments, refreshTournamentStartSchedule, startTournamentStartMonitor } from './tournamentTiming.js';
import {
  activateDuePersonalTournaments,
  ADVANCED_TOURNAMENT_MAP_COUNT,
  PERSONAL_TOURNAMENT_SETTLEMENT_GRACE_MS,
  ROOKIE_TOURNAMENT_MAP_COUNT,
  tryLockPersonalTournamentSettlement,
} from './personalTournaments.js';
import {
  PERSONAL_MEDALS,
  PERSONAL_REWARD_MIN_SCORE,
  GUILD_REWARD_MIN_SCORE,
  personalMedalIdForRank,
  guildTrophyTypeForRank,
  weeklyMedalIdForRank,
} from '../config/tournamentRewards.js';

// Scheduled jobs: leaderboard snapshots, tournament finalization, event rotation.

function chinaDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const china = new Date(d.getTime() + 8 * 3600 * 1000);
  return `${china.getUTCFullYear()}-${p(china.getUTCMonth() + 1)}-${p(china.getUTCDate())}`;
}

async function regenerateLeaderboards() {
  const today = chinaDate();
  const categories = ['level', 'gold_balance', 'relic_balance', 'fishing_gold', 'npc_fish_sold_gold', 'fishing_relics', 'attribute:strength', 'attribute:intelligence', 'attribute:luck', 'attribute:endurance', 'total_casts', 'online_casts', 'offline_casts', 'total_fish_caught', 'npc_fish_sold_quantity', 'chests_dropped', 'gear_dropped', 'discovered_fish', 'arcane_max_dry_casts'];
  for (const category of categories) {
    const rows = await computeLeaderboard(category, 500);
    const entries = rows.map((r, i) => ({ playerId: r.playerId, rank: i + 1, value: Number(r.value), secondaryValue: Number((r as any).secondaryValue ?? 0) }));
    await db.insert(schema.leaderboardSnapshots).values({ category, date: today, generatedAt: new Date(), entries })
      .onConflictDoUpdate({ target: [schema.leaderboardSnapshots.category, schema.leaderboardSnapshots.date], set: { entries, generatedAt: new Date() } });
  }
  console.log('[job] leaderboards regenerated for', today);
}

export async function generateScheduledTournaments() {
  const now = new Date();
  await activateDueTournaments('guild');

  const [allTournaments, biomes, fish, unlockedBiomeRows] = await Promise.all([
    db.select().from(schema.tournaments).orderBy(asc(schema.tournaments.sequence)),
    db.select().from(schema.biomes).orderBy(asc(schema.biomes.orderIndex)),
    db.select().from(schema.fish),
    db.selectDistinct({ biomeId: schema.playerBiomes.biomeId })
      .from(schema.playerBiomes)
      .where(eq(schema.playerBiomes.isUnlocked, true)),
  ]);
  if (!biomes.length || !fish.length) return;
  const unlockedBiomeIds = new Set<string>(['b_001', ...unlockedBiomeRows.map((r) => r.biomeId)]);
  const eligibleBiomes = biomes.filter((b) => unlockedBiomeIds.has(b.id));
  const biomePool = eligibleBiomes.length > 0 ? eligibleBiomes : [biomes[0]!];
  const rookieBiomePool = biomePool.filter((b) => b.orderIndex < ROOKIE_TOURNAMENT_MAP_COUNT);
  const advancedBiomePool = biomePool.filter((b) => b.orderIndex < ADVANCED_TOURNAMENT_MAP_COUNT);
  const existing = new Set(allTournaments.map((item) => `${item.type}:${item.startAt.getTime()}`));
  const scheduledCount = { personal: 0, guild: 0 };
  for (const item of allTournaments) {
    if (item.status === 'scheduled' && item.startAt > now && (item.type === 'personal' || item.type === 'guild')) scheduledCount[item.type] += 1;
  }
  let sequence = allTournaments.reduce((max, item) => Math.max(max, item.sequence), 0);
  const schedules = {
    personal: [{ count: 8, hours: [10, 15] }],
    guild: [{ count: 4, hours: [20] }],
  } as const;

  for (const type of ['personal', 'guild'] as const) {
    const config = schedules[type][0];
    for (let dayOffset = 0; dayOffset < 21 && scheduledCount[type] < config.count; dayOffset += 1) {
      for (const chinaHour of config.hours) {
        if (scheduledCount[type] >= config.count) break;
        const startAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset, chinaHour - 8, 0, 0));
        const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
        if (startAt <= now) continue;
        const key = `${type}:${startAt.getTime()}`;
        if (existing.has(key)) continue;
        sequence += 1;
        const rookieBiome = type === 'personal' ? rookieBiomePool[(sequence * 7) % rookieBiomePool.length] : undefined;
        const biome = type === 'personal'
          ? advancedBiomePool[(sequence * 7) % advancedBiomePool.length]
          : biomePool[(sequence * 7 + 3) % biomePool.length];
        if (!biome || (type === 'personal' && !rookieBiome)) continue;
        await db.insert(schema.tournaments).values({
          type,
          sequence,
          status: 'scheduled',
          biomeId: biome.id,
          startAt,
          endAt,
          minimumGuilds: type === 'guild' ? 2 : 1,
          targets: tournamentTargets(biome.id, fish),
          rookieBiomeId: rookieBiome?.id,
          rookieTargets: rookieBiome && tournamentTargets(rookieBiome.id, fish),
        });
        existing.add(key);
        scheduledCount[type] += 1;
      }
    }
  }
  await refreshTournamentStartSchedule();
  console.log('[job] tournament schedule ready', scheduledCount);
}

function tournamentTargets(biomeId: string, fish: Array<typeof schema.fish.$inferSelect>) {
  const pointsByRarity: Record<string, number> = {
    common: 1, uncommon: 2, fine: 5, rare: 10, epic: 25,
    legendary: 50, mythic: 100, exotic: 250, arcane: 500,
  };
  const fishByRarity = new Map<string, string>();
  for (const entry of fish) {
    if (entry.biomeId === biomeId && !fishByRarity.has(entry.rarity)) fishByRarity.set(entry.rarity, entry.id);
  }
  const rarityOrder = Object.keys(pointsByRarity);
  return [...fishByRarity.entries()]
    .sort(([left], [right]) => rarityOrder.indexOf(left) - rarityOrder.indexOf(right))
    .map(([rarity, fishId]) => ({ fishId, rarity, pointsPerFish: pointsByRarity[rarity] ?? 1 }));
}

export function personalTournamentRewardForRank(rank: number) {
  if (rank === 1) return { gold: 500_000, relics: 300, fragments: 30 };
  if (rank === 2) return { gold: 300_000, relics: 200, fragments: 20 };
  if (rank === 3) return { gold: 200_000, relics: 120, fragments: 12 };
  if (rank <= 10) return { gold: 100_000, relics: 60, fragments: 6 };
  return { gold: 30_000, relics: 20, fragments: 2 };
}

function guildTournamentRewardForRank(rank: number) {
  if (rank === 1) return { treasuryGold: 2_000_000, guildExp: 5000, memberGold: 300_000, memberRelics: 200, memberFragments: 20 };
  if (rank === 2) return { treasuryGold: 1_200_000, guildExp: 3000, memberGold: 200_000, memberRelics: 120, memberFragments: 12 };
  if (rank === 3) return { treasuryGold: 800_000, guildExp: 2000, memberGold: 120_000, memberRelics: 80, memberFragments: 8 };
  return { treasuryGold: 300_000, guildExp: 1000, memberGold: 50_000, memberRelics: 30, memberFragments: 3 };
}

export function weeklyRewardForRank(rank: number) {
  const medalId = weeklyMedalIdForRank(rank);
  if (rank === 1) return { medalId, relics: 500, fragments: 50 };
  if (rank === 2) return { medalId, relics: 350, fragments: 35 };
  if (rank === 3) return { medalId, relics: 250, fragments: 25 };
  if (rank <= 5) return { medalId, relics: 150, fragments: 15 };
  if (rank <= 10) return { medalId, relics: 80, fragments: 8 };
  return { medalId, relics: 40, fragments: 4 };
}

/** 同分同名次（1,2,2,4 式），名次由分数决定而不是数组下标 */
function assignTieRanks<T>(sorted: T[], scoreOf: (item: T) => number): Array<{ item: T; rank: number }> {
  let prevScore: number | null = null;
  let prevRank = 0;
  return sorted.map((item, index) => {
    const score = scoreOf(item);
    const rank = prevScore !== null && score === prevScore ? prevRank : index + 1;
    prevScore = score;
    prevRank = rank;
    return { item, rank };
  });
}

export async function finalizeEndedTournaments(type: 'personal' | 'guild') {
  const cutoff = new Date(Date.now() - (type === 'personal' ? PERSONAL_TOURNAMENT_SETTLEMENT_GRACE_MS : 0));
  const isDue = and(
    eq(schema.tournaments.type, type),
    sql`${schema.tournaments.status} IN ('active', 'scheduled')`,
    lte(schema.tournaments.endAt, cutoff),
  );
  // 服务停机时跨过比赛时段的场次可能仍为 scheduled，也需要结算。
  const ended = await db.select().from(schema.tournaments)
    .where(isDue).orderBy(asc(schema.tournaments.endAt));
  for (const t of ended) {
    const participantCount = await db.transaction(async (tx) => {
      if (type === 'personal' && !await tryLockPersonalTournamentSettlement(tx, t.id)) return;
      // Guard against duplicate settlement
      const [marked] = await tx.update(schema.tournaments)
        .set({ status: 'completed' })
        .where(and(eq(schema.tournaments.id, t.id), isDue))
        .returning();
      if (!marked) return;
      const regs = await tx.select().from(schema.tournamentRegistrations).where(eq(schema.tournamentRegistrations.tournamentId, t.id));

      if (t.type === 'personal') {
        if (regs.some((reg) => reg.groupId && reg.score >= PERSONAL_REWARD_MIN_SCORE)) {
          await tx.insert(schema.personalTournamentMedals).values(PERSONAL_MEDALS.map((medal) => ({ ...medal })))
            .onConflictDoNothing();
        }
        const byGroup = new Map<string, typeof regs>();
        for (const reg of regs) {
          if (!reg.groupId) continue;
          const list = byGroup.get(reg.groupId) ?? [];
          list.push(reg);
          byGroup.set(reg.groupId, list);
        }
        for (const [, groupRegs] of byGroup) {
          const sorted = [...groupRegs].sort((a, b) => Number(b.score) - Number(a.score));
          const ranked = assignTieRanks(sorted, (reg) => Number(reg.score ?? 0));
          // 名次照常写回（含未达标者），但奖励与奖牌只发给达到 10 分门槛的玩家
          for (const { item: reg, rank } of ranked) {
            await tx.update(schema.tournamentRegistrations).set({ rank }).where(eq(schema.tournamentRegistrations.id, reg.id));
          }
          for (const { item: reg, rank } of ranked) {
            if (Number(reg.score ?? 0) < PERSONAL_REWARD_MIN_SCORE) continue;
            const reward = personalTournamentRewardForRank(rank);
            await tx.update(schema.players).set({
              gold: sql`${schema.players.gold} + ${reward.gold}`,
              relics: sql`${schema.players.relics} + ${reward.relics}`,
              fragments: sql`${schema.players.fragments} + ${reward.fragments}`,
            }).where(eq(schema.players.id, reg.playerId));
            await tx.insert(schema.playerStats).values({
              playerId: reg.playerId,
              personalTournaments: 1,
            }).onConflictDoUpdate({
              target: [schema.playerStats.playerId],
              set: { personalTournaments: sql`${schema.playerStats.personalTournaments} + 1` },
            });
            await tx.insert(schema.playerPersonalMedals).values({
              playerId: reg.playerId,
              medalId: personalMedalIdForRank(rank),
              tournamentId: t.id,
              rank,
            }).onConflictDoNothing();
          }
        }
      } else if (t.type === 'guild') {
        // 同一公会可能有多条报名记录（不同成员报名），结算时按公会去重，取最高分那条
        const byGuild = new Map<string, typeof regs[number]>();
        for (const reg of regs) {
          if (!reg.guildId) continue;
          const prev = byGuild.get(reg.guildId);
          if (!prev || Number(reg.score) > Number(prev.score)) byGuild.set(reg.guildId, reg);
        }
        const sorted = [...byGuild.values()].sort((a, b) => Number(b.score) - Number(a.score));
        const ranked = assignTieRanks(sorted, (reg) => Number(reg.score ?? 0));
        for (const { item: reg, rank } of ranked) {
          await tx.update(schema.tournamentRegistrations).set({ rank }).where(eq(schema.tournamentRegistrations.id, reg.id));
        }
        for (const { item: reg, rank } of ranked) {
          if (!reg.guildId) continue;
          const score = Number(reg.score ?? 0);
          if (score < GUILD_REWARD_MIN_SCORE) continue;
          // 10–99 分按得分比例结算基础奖励，100 分及以上按原阶梯
          const ratio = score >= 100 ? 1 : score / 100;
          const reward = guildTournamentRewardForRank(rank);
          await tx.update(schema.guilds).set({
            treasuryGold: sql`${schema.guilds.treasuryGold} + ${Math.round(reward.treasuryGold * ratio)}`,
            experience: sql`${schema.guilds.experience} + ${Math.round(reward.guildExp * ratio)}`,
          }).where(eq(schema.guilds.id, reg.guildId));
          await tx.insert(schema.guildTrophies).values({
            guildId: reg.guildId,
            trophyType: guildTrophyTypeForRank(rank),
            tournamentId: t.id,
            rank,
          }).onConflictDoNothing();
          const members = await tx.select().from(schema.guildMembers).where(eq(schema.guildMembers.guildId, reg.guildId));
          for (const member of members) {
            await tx.update(schema.players).set({
              gold: sql`${schema.players.gold} + ${Math.round(reward.memberGold * ratio)}`,
              relics: sql`${schema.players.relics} + ${Math.round(reward.memberRelics * ratio)}`,
              fragments: sql`${schema.players.fragments} + ${Math.round(reward.memberFragments * ratio)}`,
            }).where(eq(schema.players.id, member.playerId));
            await tx.insert(schema.playerStats).values({
              playerId: member.playerId,
              guildTournaments: 1,
            }).onConflictDoUpdate({
              target: [schema.playerStats.playerId],
              set: { guildTournaments: sql`${schema.playerStats.guildTournaments} + 1` },
            });
          }
        }
      }
      return regs.length;
    });
    if (participantCount !== undefined) {
      console.log('[job] tournament finalized with rewards:', t.type, t.id, 'participants:', participantCount);
    }
  }
}

export async function finalizeEndedWeeklyTournaments() {
  const currentCycle = currentWeeklyCycleSequence();
  const pastEvents = await loadUnsettledWeeklyScores(currentCycle);

  if (!pastEvents.length) return;

  const byCycle = new Map<number, Map<number, Map<string, number>>>();
  for (const ev of pastEvents) {
    const groups = byCycle.get(ev.cycleSequence) ?? new Map<number, Map<string, number>>();
    const scores = groups.get(ev.groupPublicId) ?? new Map<string, number>();
    scores.set(ev.playerId, (scores.get(ev.playerId) ?? 0) + Number(ev.points ?? 0));
    groups.set(ev.groupPublicId, scores);
    byCycle.set(ev.cycleSequence, groups);
  }

  for (const [cycleSeq, groups] of byCycle) {
    const settledKey = `weekly-settled:${cycleSeq}`;
    const already = (await db.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, settledKey)))[0];
    if (already) continue;

    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'weekly-settlement:' + cycleSeq})::bigint)`);
      const checkAgain = (await tx.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, settledKey)))[0];
      if (checkAgain) return;
      await tx.insert(schema.globalSettings).values({ key: settledKey, value: { settledAt: new Date().toISOString() } });

      for (const [, scores] of groups) {
        const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);
        for (let i = 0; i < sorted.length; i++) {
          const rank = i + 1;
          const [playerId] = sorted[i];
          const reward = weeklyRewardForRank(rank);
          await tx.insert(schema.playerWeeklyMedals).values({
            playerId,
            medalId: reward.medalId,
            cycleSequence: cycleSeq,
            rank,
          }).onConflictDoNothing();
          await tx.update(schema.players).set({
            relics: sql`${schema.players.relics} + ${reward.relics}`,
            fragments: sql`${schema.players.fragments} + ${reward.fragments}`,
          }).where(eq(schema.players.id, playerId));
        }
      }
    });
    console.log('[job] weekly tournament finalized with medals & rewards for cycle:', cycleSeq);
  }
}

const SACRIFICE_NEXT_TYPES = ['fish', 'gold', 'relic'];
const SACRIFICE_BASE_TARGETS: Record<string, number> = { fish: 4862900, gold: 185403000, relic: 250000 };
const SACRIFICE_MAX_ROUNDS_PER_DAY = 2;
const SACRIFICE_SETTLE_DELAY_MS = 60 * 60 * 1000;
const SACRIFICE_SURGE_MS = 4 * 60 * 60 * 1000;

function shuffleTake<T>(items: T[], count: number): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, count));
}

/**
 * 幸运奖抽取：除榜首外、贡献达到目标 1% 的玩家，每 randomGroupSize 人一组，每组随机 1 人；
 * 不足一组仍单独成组；候选充足时至少 minimumWinnerCount 人获奖，少于该人数时全部获奖；
 * 总人数受 randomWinnerLimit 上限约束。
 */
function pickRandomWinners(ids: string[], groupSize: number, minimumWinnerCount: number, winnerLimit: number): string[] {
  if (ids.length === 0) return [];
  const shuffled = shuffleTake(ids, ids.length);
  const groups: string[][] = [];
  for (let i = 0; i < shuffled.length; i += groupSize) groups.push(shuffled.slice(i, i + groupSize));
  const target = Math.min(winnerLimit, Math.max(groups.length, Math.min(minimumWinnerCount, ids.length)));
  const picks: string[] = [];
  for (const group of groups) {
    if (picks.length >= target) break;
    const pick = group[randomInt(group.length)];
    if (!picks.includes(pick)) picks.push(pick);
  }
  for (const id of shuffled) {
    if (picks.length >= target) break;
    if (!picks.includes(id)) picks.push(id);
  }
  return picks;
}

/**
 * 奥术献祭结算：宽限期（reward_settles_at）到期的轮次定榜发奖。
 * 发放「奥术追逐者」（榜首）、「被奥术追逐者」（幸运抽取）、「奥术研究员」（参与 0.5%）；
 * 结算进度 150% / 200% / 300% 时按最高档一次性延长奥秘涌流 30 / 60 / 120 分钟。
 */
export async function settleSacrificeRounds() {
  const now = new Date();
  const due = await db.select().from(schema.arcaneSacrificeRounds).where(and(
    eq(schema.arcaneSacrificeRounds.status, 'open'),
    isNotNull(schema.arcaneSacrificeRounds.rewardSettlesAt),
    lte(schema.arcaneSacrificeRounds.rewardSettlesAt, now),
  ));
  for (const round of due) {
    let awarded: string | null = null;
    await db.transaction(async (tx) => {
      const [claimed] = await tx.update(schema.arcaneSacrificeRounds)
        .set({ status: 'completed', settledAt: now })
        .where(and(eq(schema.arcaneSacrificeRounds.id, round.id), isNull(schema.arcaneSacrificeRounds.settledAt)))
        .returning();
      if (!claimed) return;

      const contribs = await tx.select().from(schema.arcaneSacrificeContributions)
        .where(eq(schema.arcaneSacrificeContributions.roundId, round.id));
      const totals = new Map<string, number>();
      for (const c of contribs) totals.set(c.playerId, (totals.get(c.playerId) ?? 0) + Number(c.amount ?? 0));
      const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
      const target = Math.max(1, Number(claimed.target));

      const leaderId = sorted[0]?.[0] ?? null;
      if (leaderId) {
        await tx.insert(schema.playerTrophies).values({ playerId: leaderId, trophyId: 'arcane_chaser' }).onConflictDoNothing();
      }

      // 幸运奖候选：除榜首外，贡献达到目标 1% 的玩家
      const candidates = sorted.slice(1).filter(([, amount]) => amount * 100 >= target).map(([pid]) => pid);
      const luckyWinners = pickRandomWinners(candidates, 15, 3, 3);
      for (const pid of luckyWinners) {
        await tx.insert(schema.playerTrophies).values({ playerId: pid, trophyId: 'arcane_chased' }).onConflictDoNothing();
      }

      // 参与奖牌：榜首 + 贡献达到目标 0.5% 的玩家
      const participants = sorted.filter(([pid, amount]) => pid === leaderId || amount * 200 >= target).map(([pid]) => pid);
      for (const pid of participants) {
        await tx.insert(schema.playerTrophies).values({ playerId: pid, trophyId: 'arcane_researcher' }).onConflictDoNothing();
      }

      // 结算进度达到 150% / 200% / 300% 时按最高档延长一次涌流
      const ratio = Number(claimed.progress) / target;
      const extraMs = ratio >= 3 ? 120 * 60000 : ratio >= 2 ? 60 * 60000 : ratio >= 1.5 ? 30 * 60000 : 0;
      if (extraMs > 0) {
        const base = claimed.effectEndsAt ?? new Date(now.getTime() + SACRIFICE_SURGE_MS);
        await tx.update(schema.arcaneSacrificeRounds)
          .set({ effectEndsAt: new Date(base.getTime() + extraMs) })
          .where(eq(schema.arcaneSacrificeRounds.id, round.id));
      }

      awarded = `leader=${leaderId ? 1 : 0} lucky=${luckyWinners.length} participants=${participants.length} ratio=${ratio.toFixed(2)} extraMin=${extraMs / 60000}`;
    });
    if (awarded) console.log('[job] sacrifice round settled:', round.dayDate, `#${round.roundNumber}`, awarded);
  }
}

export async function rotateSacrificeRounds() {
  // close stale open rounds from previous days（宽限期未结束的轮次保留，交给结算任务处理）
  const today = chinaDate();
  await db.update(schema.arcaneSacrificeRounds)
    .set({ status: 'closed', completedAt: new Date() })
    .where(sql`${schema.arcaneSacrificeRounds.status} = 'open'
      AND ${schema.arcaneSacrificeRounds.dayDate} < ${today}
      AND (${schema.arcaneSacrificeRounds.rewardSettlesAt} IS NULL OR ${schema.arcaneSacrificeRounds.rewardSettlesAt} <= now())`);

  const rounds = await db.select().from(schema.arcaneSacrificeRounds)
    .where(eq(schema.arcaneSacrificeRounds.dayDate, today))
    .orderBy(asc(schema.arcaneSacrificeRounds.roundNumber));
  const open = rounds.filter((r) => r.status === 'open');
  if (open.length > 0) return;                              // 有开放轮（含宽限期），等待结算
  if (rounds.length >= SACRIFICE_MAX_ROUNDS_PER_DAY) return; // 当日轮次已排满
  const last = rounds[rounds.length - 1];
  if (last && last.status !== 'completed') return;           // 上一轮还没真正结算完成
  if (last?.effectEndsAt && last.effectEndsAt > new Date()) return; // 涌流结束前不开下一轮

  const resourceType = SACRIFICE_NEXT_TYPES[rounds.length % SACRIFICE_NEXT_TYPES.length];
  await db.insert(schema.arcaneSacrificeRounds).values({
    dayDate: today,
    roundNumber: rounds.length + 1,
    cycleOrdinal: rounds.length + 1,
    resourceType,
    target: SACRIFICE_BASE_TARGETS[resourceType],
    progress: 0,
    status: 'open',
    opensAt: new Date(),
  });
  console.log('[job] sacrifice round opened:', resourceType);
}

async function rotateEvents() {
  await rotateSacrificeRounds();
}

let started = false;

export function startScheduledJobs() {
  if (started) return;
  started = true;
  console.log('[jobs] scheduled jobs started');
  startTournamentStartMonitor(async () => {
    await activateDuePersonalTournaments();
    await activateDueTournaments('guild');
  });
  let settlingPersonalTournaments = false;
  const settlePersonalTournaments = async () => {
    if (settlingPersonalTournaments) return;
    settlingPersonalTournaments = true;
    try {
      await finalizeEndedTournaments('personal');
    } catch (e) {
      console.error('[job] personal tournament settlement error', e);
    } finally {
      settlingPersonalTournaments = false;
    }
  };
  void settlePersonalTournaments();
  setInterval(settlePersonalTournaments, 5_000);
  let advancingWorldBosses = false;
  const advanceWorldBosses = async () => {
    if (advancingWorldBosses) return;
    advancingWorldBosses = true;
    try {
      await settleDueWorldBossSessions();
    } catch (e) {
      console.error('[job] world boss settlement error', e);
    } finally {
      advancingWorldBosses = false;
    }
  };
  void advanceWorldBosses();
  setInterval(advanceWorldBosses, 5_000);
  const run = async () => {
    try {
      await regenerateLeaderboards();
    } catch (e) { console.error('[job] leaderboard error', e); }
    try {
      await generateScheduledTournaments();
      await finalizeEndedTournaments('guild');
      await finalizeEndedWeeklyTournaments();
    } catch (e) { console.error('[job] tournament error', e); }
    try {
      await settleSacrificeRounds();
    } catch (e) { console.error('[job] sacrifice settle error', e); }
    try {
      await rotateEvents();
    } catch (e) { console.error('[job] event error', e); }
  };
  startBotSimulation();
  // every 10 minutes
  setInterval(run, 10 * 60 * 1000);
  // run once shortly after boot (after initial bot bootstrap)
  setTimeout(run, 12000);
}
