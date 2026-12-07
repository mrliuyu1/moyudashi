import { describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema.js';
import { recordWeeklyTournamentScoresTx } from './tournamentScoring.js';

function scoringTransaction() {
  const values = vi.fn().mockResolvedValue(undefined);
  const tx = {
    select: vi.fn(() => ({
      from: () => ({ where: () => ({ limit: async () => [{ groupPublicId: 7 }] }) }),
    })),
    insert: vi.fn(() => ({ values })),
  };
  return { tx, values };
}

describe('weekly fish points', () => {
  it('awards the configured score once per cast across all nine rarities', async () => {
    const { tx, values } = scoringTransaction();
    const rarities = ['common', 'uncommon', 'fine', 'rare', 'epic', 'legendary', 'mythic', 'exotic', 'arcane'];
    const caughtAt = '2026-12-05T12:00:00.000Z';
    await recordWeeklyTournamentScoresTx(tx, 'angler', rarities.map((rarity) => ({
      kind: 'fish', fishId: `fish-${rarity}`, rarity, quantity: 100,
      mode: 'offline', caughtAt, competitionBonusBasisPoints: 10000,
    })));

    expect(tx.insert).toHaveBeenCalledWith(schema.weeklyTournamentCatchEvents);
    const events = values.mock.calls[0][0];
    expect(events.map((event: { points: number }) => event.points)).toEqual([1, 1, 1, 1, 1, 500, 2500, 12000, 50000]);
    expect(events.reduce((sum: number, event: { points: number }) => sum + event.points, 0)).toBe(65005);
    expect(events).toHaveLength(9);
    expect(events.every((event: { playerId: string; groupPublicId: number; caughtAt: Date }) =>
      event.playerId === 'angler' && event.groupPublicId === 7 && event.caughtAt.toISOString() === caughtAt,
    )).toBe(true);
  });

  it('gives identical points for one fish and many fish, online or offline', async () => {
    const { tx, values } = scoringTransaction();
    await recordWeeklyTournamentScoresTx(tx, 'angler', [
      { kind: 'fish', fishId: 'fish-rare', rarity: 'rare', quantity: 1, mode: 'online' },
      { kind: 'fish', fishId: 'fish-rare', rarity: 'rare', quantity: 1000, mode: 'offline' },
      { kind: 'fish', fishId: 'fish-arcane', rarity: 'arcane', quantity: 1, mode: 'online' },
      { kind: 'fish', fishId: 'fish-arcane', rarity: 'arcane', quantity: 20, mode: 'offline' },
    ]);
    expect(values.mock.calls[0][0].map((event: { points: number }) => event.points)).toEqual([1, 1, 50000, 50000]);
  });

  it('only records valid fish catches and skips other fishing rewards', async () => {
    const { tx, values } = scoringTransaction();
    await recordWeeklyTournamentScoresTx(tx, 'angler', [
      { kind: 'relic', rarity: 'arcane', quantity: 1 },
      { kind: 'chest', rarity: 'arcane', quantity: 1 },
      { kind: 'gear', rarity: 'arcane', quantity: 1 },
      { kind: 'artifact', rarity: 'arcane', quantity: 1 },
      { kind: 'fish', fishId: null, rarity: 'arcane', quantity: 1 },
      { kind: 'fish', fishId: 'fish-arcane', rarity: 'arcane', quantity: 0 },
    ]);
    expect(tx.select).not.toHaveBeenCalled();
    expect(values).not.toHaveBeenCalled();
  });
});
