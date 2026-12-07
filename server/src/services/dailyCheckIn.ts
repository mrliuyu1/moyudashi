import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { loadBotsHidden, playersVisibleCond } from './botVisibility.js';
import { globalBuffPurchaserIdentities } from './buffs.js';

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
export function shiftCheckInDate(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

export function checkInStatistics(dates: string[], today: string) {
  const ordered = [...new Set(dates)].filter(date => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return false;
    const timestamp = Date.parse(`${date}T00:00:00Z`);
    return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
  }).sort();
  let run = 0, longestStreak = 0;
  for (let index = 0; index < ordered.length; index++) {
    run = index > 0 && dayNumber(ordered[index]) - dayNumber(ordered[index - 1]) === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
  }
  const lastDate = ordered.at(-1) ?? null;
  const currentStreak = lastDate && dayNumber(today) - dayNumber(lastDate) <= 1 ? run : 0;
  return { currentStreak, longestStreak, totalCheckIns: ordered.length, lastDate };
}

export async function dailyCheckInLeaderboard(playerId: string, type: 'today' | 'streak', today: string, limit: number) {
  await loadBotsHidden();
  const recent = await db.select({ playerId: schema.dailyCheckIns.playerId }).from(schema.dailyCheckIns)
    .innerJoin(schema.players, eq(schema.players.id, schema.dailyCheckIns.playerId))
    .where(and(
      gte(schema.dailyCheckIns.date, type === 'today' ? today : shiftCheckInDate(today, -1)),
      lte(schema.dailyCheckIns.date, today), playersVisibleCond(),
    ));
  const ids = [...new Set(recent.map(row => row.playerId))];
  const rows = ids.length ? await db.select().from(schema.dailyCheckIns)
    .where(and(inArray(schema.dailyCheckIns.playerId, ids), lte(schema.dailyCheckIns.date, today)))
    .orderBy(schema.dailyCheckIns.date, schema.dailyCheckIns.claimedAt) : [];
  const histories = new Map<string, (typeof rows)>();
  for (const row of rows) {
    const history = histories.get(row.playerId) ?? [];
    history.push(row);
    histories.set(row.playerId, history);
  }
  const ranking = [...histories].map(([id, history]) => {
    const stats = checkInStatistics(history.map(row => row.date), today);
    const checkedInAt = (type === 'today' ? history.find(row => row.date === today) : history.at(-1))!.claimedAt;
    return { id, ...stats, checkedInAt };
  }).filter(entry => type === 'today' || entry.currentStreak > 0);
  ranking.sort((a, b) => (type === 'streak'
    ? b.currentStreak - a.currentStreak || (b.lastDate ?? '').localeCompare(a.lastDate ?? '') : 0)
    || a.checkedInAt.getTime() - b.checkedInAt.getTime() || a.id.localeCompare(b.id));
  const currentIndex = ranking.findIndex(entry => entry.id === playerId);
  const visible = ranking.slice(0, limit);
  const current = currentIndex >= 0 ? ranking[currentIndex] : null;
  const identities = await globalBuffPurchaserIdentities([...visible.map(entry => entry.id), ...(current ? [current.id] : [])]);
  const format = (entry: typeof ranking[number], index: number) => ({
    rank: index + 1,
    position: index + 1,
    identity: identities.get(entry.id),
    currentStreak: entry.currentStreak,
    longestStreak: entry.longestStreak,
    totalCheckIns: entry.totalCheckIns,
    checkedInAt: entry.checkedInAt.toISOString(),
    isCurrentPlayer: entry.id === playerId,
  });
  return {
    chinaDate: today, type,
    entries: visible.map(format),
    currentPlayer: current ? format(current, currentIndex) : null,
    serverTime: new Date().toISOString(),
  };
}
