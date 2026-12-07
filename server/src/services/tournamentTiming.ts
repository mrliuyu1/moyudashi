import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

type TournamentType = 'personal' | 'guild';
type TournamentWindow = { startAt: Date; endAt: Date };
const TOURNAMENT_TYPES: TournamentType[] = ['personal', 'guild'];
const scheduleListeners = new Set<(nextStart: number | null) => void>();
let scheduledStarts: Map<TournamentType, number> | null = null;
let scheduleRefreshVersion = 0;

function nextCachedStart() {
  return scheduledStarts?.size ? Math.min(...scheduledStarts.values()) : null;
}

// Schedule generation calls this after writing matches; the existing maintenance job is the fallback.
export async function refreshTournamentStartSchedule() {
  const version = ++scheduleRefreshVersion;
  const rows = await db.select({ type: schema.tournaments.type, startAt: schema.tournaments.startAt })
    .from(schema.tournaments).where(and(
      inArray(schema.tournaments.type, TOURNAMENT_TYPES),
      eq(schema.tournaments.status, 'scheduled'),
      gt(schema.tournaments.endAt, new Date()),
    )).orderBy(asc(schema.tournaments.startAt));
  if (version !== scheduleRefreshVersion) return nextCachedStart();
  const starts = new Map<TournamentType, number>();
  for (const row of rows) {
    const type = row.type as TournamentType;
    if (!starts.has(type)) starts.set(type, row.startAt.getTime());
  }
  const previous = nextCachedStart();
  scheduledStarts = starts;
  const next = nextCachedStart();
  if (next !== previous) console.log('[job] next tournament start', { startAt: next === null ? null : new Date(next).toISOString() });
  for (const listener of scheduleListeners) listener(next);
  return next;
}

export async function activateDueTournaments(type?: TournamentType) {
  const now = new Date();
  // Overview reads need no UPDATE while the cached schedule says no match is due.
  const types = type ? [type] : TOURNAMENT_TYPES;
  if (scheduledStarts && types.every(value => !scheduledStarts!.has(value) || scheduledStarts!.get(value)! > now.getTime())) return [];
  const activated = await db.update(schema.tournaments).set({ status: 'active' }).where(and(
    type ? eq(schema.tournaments.type, type) : inArray(schema.tournaments.type, ['personal', 'guild']),
    eq(schema.tournaments.status, 'scheduled'),
    lte(schema.tournaments.startAt, now),
    gt(schema.tournaments.endAt, now),
  )).returning({ id: schema.tournaments.id, type: schema.tournaments.type, startAt: schema.tournaments.startAt });
  if (activated.length) console.log('[job] tournaments started', { activatedAt: now.toISOString(), tournaments: activated });
  return activated;
}

// Sleep until the next start; idle hours produce no activation queries or repeated timer ticks.
export function startTournamentStartMonitor(
  activate: () => Promise<unknown> = activateDueTournaments,
  readNextStart: () => Promise<number | null> = refreshTournamentStartSchedule,
) {
  let running = false;
  let stopped = false;
  let wakeRequested = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const arm = (nextStart: number | null) => {
    clearTimer();
    if (stopped || nextStart === null) return;
    const delay = Math.min(2_147_483_647, Math.max(0, nextStart - Date.now()));
    timer = setTimeout(() => { timer = null; void wake(); }, delay);
    timer.unref();
  };
  const wake = async () => {
    if (stopped) return;
    if (running) { wakeRequested = true; return; }
    running = true;
    clearTimer();
    try {
      await activate();
      const next = await readNextStart();
      failures = 0;
      arm(next);
    } catch (error) {
      console.error('[job] tournament start error', error);
      arm(Date.now() + Math.min(60_000, 5_000 * 2 ** Math.min(failures++, 4)));
    } finally {
      running = false;
      if (wakeRequested && !stopped) {
        wakeRequested = false;
        void wake();
      }
    }
  };
  const listen = readNextStart === refreshTournamentStartSchedule;
  if (listen) scheduleListeners.add(arm);
  void wake();
  return () => {
    stopped = true;
    clearTimer();
    if (listen) scheduleListeners.delete(arm);
  };
}

export function isTournamentCatchInWindow(tournament: TournamentWindow, caughtAt: string | Date) {
  const timestamp = new Date(caughtAt).getTime();
  return timestamp >= tournament.startAt.getTime() && timestamp < tournament.endAt.getTime();
}

export function tournamentStatusAt(tournament: TournamentWindow & { status: string }, now = new Date()) {
  if ((tournament.status === 'scheduled' || tournament.status === 'active') && tournament.endAt <= now) return 'finalizing';
  return tournament.status;
}
