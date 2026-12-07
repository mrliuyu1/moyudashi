import { randomInt } from 'node:crypto';
import { and, countDistinct, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { AppError } from '../util/errors.js';

export const ROOKIE_TOURNAMENT_MAP_COUNT = 4;
export const ADVANCED_TOURNAMENT_MAP_COUNT = 12;
export const PERSONAL_TOURNAMENT_SETTLEMENT_GRACE_MS = 5_000;

export type PersonalTournamentGroupId = 'rookie' | 'wave' | 'tide';
type Tournament = typeof schema.tournaments.$inferSelect;
type Courses = Pick<Tournament, 'biomeId' | 'targets' | 'rookieBiomeId' | 'rookieTargets'>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Entrant = { playerId: string; level: number; round: number };
type AdvancedGroupCounts = { wave: number; tide: number };
const PERSONAL_TOURNAMENT_LOCK_NAMESPACE = 1_430_099_799;

export function isPersonalTournamentCatchInWindow(tournament: Pick<Tournament, 'startAt' | 'endAt'>, caughtAt: string | Date) {
  const timestamp = new Date(caughtAt).getTime();
  return timestamp >= tournament.startAt.getTime() && timestamp < tournament.endAt.getTime();
}

export async function tryLockPersonalTournamentSettlement(tx: Transaction, tournamentId: string) {
  const result = await tx.execute<{ locked: boolean }>(sql`
    SELECT pg_try_advisory_xact_lock(${PERSONAL_TOURNAMENT_LOCK_NAMESPACE}, hashtext(${tournamentId})) AS locked
  `);
  return result.rows[0].locked;
}

export async function canRecordPersonalTournamentScore(tx: Transaction, tournamentId: string) {
  // Scoring already holds player rows. Wait-free locking avoids competing with reward updates.
  const result = await tx.execute<{ locked: boolean }>(sql`
    SELECT pg_try_advisory_xact_lock_shared(${PERSONAL_TOURNAMENT_LOCK_NAMESPACE}, hashtext(${tournamentId})) AS locked
  `);
  if (!result.rows[0].locked) return false;
  const [tournament] = await tx.select({ status: schema.tournaments.status }).from(schema.tournaments)
    .where(eq(schema.tournaments.id, tournamentId));
  return tournament?.status === 'active';
}

export function isRookieTournamentPlayer(level: number, reincarnationRound: number) {
  return level < 2_000 && reincarnationRound === 0;
}

export function personalTournamentCourse(tournament: Courses, groupId: string | null | undefined) {
  if (groupId === 'rookie' && tournament.rookieBiomeId && tournament.rookieTargets) {
    return { biomeId: tournament.rookieBiomeId, targets: tournament.rookieTargets };
  }
  return { biomeId: tournament.biomeId, targets: tournament.targets };
}

export function assignPersonalTournamentGroups(
  entrants: readonly Entrant[],
  existingCounts: AdvancedGroupCounts = { wave: 0, tide: 0 },
) {
  const groups = new Map<string, PersonalTournamentGroupId>();
  const advanced: string[] = [];
  for (const { playerId, level, round } of entrants) {
    if (isRookieTournamentPlayer(level, round)) groups.set(playerId, 'rookie');
    else advanced.push(playerId);
  }

  for (let index = advanced.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [advanced[index], advanced[other]] = [advanced[other], advanced[index]];
  }

  const counts = { ...existingCounts };
  for (const playerId of advanced) {
    const group = pickAdvancedGroup(counts);
    groups.set(playerId, group);
    counts[group] += 1;
  }
  return groups;
}

function pickAdvancedGroup({ wave, tide }: AdvancedGroupCounts) {
  if (wave === tide) return randomInt(2) === 0 ? 'wave' : 'tide';
  return wave < tide ? 'wave' : 'tide';
}

function isRegistrationOpen(tournament: Tournament, now: number) {
  return (tournament.status === 'scheduled' || tournament.status === 'active') && tournament.endAt.getTime() > now;
}

function lockPersonalTournament(tx: Transaction, tournamentId: string) {
  return tx.select().from(schema.tournaments).where(and(
    eq(schema.tournaments.id, tournamentId),
    eq(schema.tournaments.type, 'personal'),
  )).for('update');
}

async function activatePersonalTournament(tx: Transaction, tournament: Tournament) {
  const entrants = await tx.selectDistinct({
    playerId: schema.players.id,
    level: schema.players.level,
    round: schema.playerReincarnations.round,
  }).from(schema.tournamentRegistrations)
    .innerJoin(schema.players, eq(schema.players.id, schema.tournamentRegistrations.playerId))
    .leftJoin(schema.playerReincarnations, eq(schema.playerReincarnations.playerId, schema.players.id))
    .where(eq(schema.tournamentRegistrations.tournamentId, tournament.id));
  const groups = assignPersonalTournamentGroups(entrants.map((entrant) => ({ ...entrant, round: entrant.round ?? 0 })));
  const playersByGroup: Record<PersonalTournamentGroupId, string[]> = { rookie: [], wave: [], tide: [] };
  for (const [playerId, group] of groups) playersByGroup[group].push(playerId);
  for (const group of ['rookie', 'wave', 'tide'] as const) {
    if (!playersByGroup[group].length) continue;
    await tx.update(schema.tournamentRegistrations).set({ groupId: group }).where(and(
      eq(schema.tournamentRegistrations.tournamentId, tournament.id),
      inArray(schema.tournamentRegistrations.playerId, playersByGroup[group]),
    ));
  }
  const [active] = await tx.update(schema.tournaments).set({ status: 'active' })
    .where(eq(schema.tournaments.id, tournament.id)).returning();
  return active;
}

export async function activateDuePersonalTournaments() {
  const now = new Date();
  const due = await db.select({ id: schema.tournaments.id }).from(schema.tournaments).where(and(
    eq(schema.tournaments.type, 'personal'),
    eq(schema.tournaments.status, 'scheduled'),
    lte(schema.tournaments.startAt, now),
    gt(schema.tournaments.endAt, now),
  ));
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [tournament] = await lockPersonalTournament(tx, id);
      const lockedAt = Date.now();
      if (tournament?.status !== 'scheduled' || tournament.startAt.getTime() > lockedAt || tournament.endAt.getTime() <= lockedAt) return;
      await activatePersonalTournament(tx, tournament);
    });
  }
}

export async function registerPersonalTournament(tournamentId: string, playerId: string): Promise<{
  tournament: Tournament;
  inserted: boolean;
}> {
  if (!isTournamentId(tournamentId)) throw new AppError('TOURNAMENT_NOT_FOUND', '赛事不存在。', 404);
  return db.transaction(async (tx) => {
    let [tournament] = await lockPersonalTournament(tx, tournamentId);
    if (!tournament) throw new AppError('TOURNAMENT_NOT_FOUND', '赛事不存在。', 404);
    const now = Date.now();
    if (!isRegistrationOpen(tournament, now)) {
      throw new AppError('TOURNAMENT_CLOSED', '该赛事已结束报名。');
    }
    if (tournament.status === 'scheduled' && tournament.startAt.getTime() <= now) {
      tournament = await activatePersonalTournament(tx, tournament);
    }

    const [existing] = await tx.select({ id: schema.tournamentRegistrations.id }).from(schema.tournamentRegistrations).where(and(
      eq(schema.tournamentRegistrations.tournamentId, tournamentId),
      eq(schema.tournamentRegistrations.playerId, playerId),
    )).limit(1);
    if (existing) return { tournament, inserted: false };

    const [player] = await tx.select({
      playerId: schema.players.id,
      level: schema.players.level,
      round: schema.playerReincarnations.round,
    }).from(schema.players)
      .leftJoin(schema.playerReincarnations, eq(schema.playerReincarnations.playerId, schema.players.id))
      .where(eq(schema.players.id, playerId));
    if (!player) throw new AppError('PLAYER_NOT_FOUND', '玩家不存在。', 404);
    const entrant = { ...player, round: player.round ?? 0 };
    const isRookie = isRookieTournamentPlayer(entrant.level, entrant.round);
    const { biomeId } = personalTournamentCourse(tournament, isRookie ? 'rookie' : 'wave');
    if (biomeId !== 'b_001') {
      const [unlocked] = await tx.select({ biomeId: schema.playerBiomes.biomeId }).from(schema.playerBiomes).where(and(
        eq(schema.playerBiomes.playerId, playerId),
        eq(schema.playerBiomes.biomeId, biomeId),
        eq(schema.playerBiomes.isUnlocked, true),
      ));
      if (!unlocked) throw new AppError('BIOME_LOCKED', '比赛地图未解锁。');
    }

    let groupId: PersonalTournamentGroupId | null = null;
    if (tournament.status === 'active') {
      if (isRookie) {
        groupId = 'rookie';
      } else {
        const members = await tx.select({
          count: countDistinct(schema.tournamentRegistrations.playerId),
          groupId: schema.tournamentRegistrations.groupId,
        }).from(schema.tournamentRegistrations).where(and(
          eq(schema.tournamentRegistrations.tournamentId, tournamentId),
          inArray(schema.tournamentRegistrations.groupId, ['wave', 'tide']),
        )).groupBy(schema.tournamentRegistrations.groupId);
        const counts = { wave: 0, tide: 0 };
        for (const { groupId: group, count } of members) {
          if (group === 'wave' || group === 'tide') counts[group] = count;
        }
        groupId = pickAdvancedGroup(counts);
      }
    }
    await tx.insert(schema.tournamentRegistrations).values({ tournamentId, playerId, groupId });
    return { tournament, inserted: true };
  });
}

export async function unregisterPersonalTournament(tournamentId: string, playerId: string) {
  if (!isTournamentId(tournamentId)) throw new AppError('TOURNAMENT_NOT_FOUND', '赛事不存在。', 404);
  await db.transaction(async (tx) => {
    const [tournament] = await lockPersonalTournament(tx, tournamentId);
    if (!tournament) throw new AppError('TOURNAMENT_NOT_FOUND', '赛事不存在。', 404);
    if (!isRegistrationOpen(tournament, Date.now())) {
      throw new AppError('TOURNAMENT_CLOSED', '该赛事已结束报名。');
    }
    await tx.delete(schema.tournamentRegistrations).where(and(
      eq(schema.tournamentRegistrations.tournamentId, tournamentId),
      eq(schema.tournamentRegistrations.playerId, playerId),
    ));
  });
}

function isTournamentId(id: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}
