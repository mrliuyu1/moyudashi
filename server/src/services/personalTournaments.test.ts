import { describe, expect, it } from 'vitest';
import { assignPersonalTournamentGroups, isPersonalTournamentCatchInWindow, personalTournamentCourse } from './personalTournaments.js';

describe('personal tournament groups', () => {
  it('separates unreborn players below level 2000 and balances all other players', () => {
    const groups = assignPersonalTournamentGroups([
      { playerId: 'rookie', level: 1999, round: 0 },
      { playerId: 'boundary', level: 2000, round: 0 },
      { playerId: 'reborn', level: 1, round: 1 },
      { playerId: 'advanced', level: 4500, round: 0 },
    ]);

    expect(groups.get('rookie')).toBe('rookie');
    const advancedGroups = [...groups.values()].filter((group) => group !== 'rookie').sort();
    expect(advancedGroups).toHaveLength(3);
    expect(new Set(advancedGroups)).toEqual(new Set(['wave', 'tide']));
  });

  it('fills the smaller group when advanced players register after the start', () => {
    const groups = assignPersonalTournamentGroups([
      { playerId: 'late', level: 2000, round: 0 },
    ], { wave: 5, tide: 4 });

    expect(groups.get('late')).toBe('tide');
  });

  it('resolves each course and supports races created before rookie courses were stored', () => {
    const advanced = { biomeId: 'b_008', targets: [{ fishId: 'advanced', rarity: 'rare', pointsPerFish: 10 }] };
    const rookie = { biomeId: 'b_004', targets: [{ fishId: 'rookie', rarity: 'common', pointsPerFish: 1 }] };
    const tournament = { ...advanced, rookieBiomeId: rookie.biomeId, rookieTargets: rookie.targets };

    expect(personalTournamentCourse(tournament, 'rookie')).toEqual(rookie);
    expect(personalTournamentCourse(tournament, 'wave')).toEqual(advanced);
    expect(personalTournamentCourse(tournament, 'tide')).toEqual(advanced);
    expect(personalTournamentCourse({ ...advanced, rookieBiomeId: null, rookieTargets: null }, 'rookie')).toEqual(advanced);
  });

  it('only counts catches between the tournament start and its end', () => {
    const startAt = new Date('2026-12-05T02:00:00Z');
    const endAt = new Date('2026-12-05T03:00:00Z');
    const tournament = { startAt, endAt };

    expect(isPersonalTournamentCatchInWindow(tournament, new Date(startAt.getTime() - 1))).toBe(false);
    expect(isPersonalTournamentCatchInWindow(tournament, startAt)).toBe(true);
    expect(isPersonalTournamentCatchInWindow(tournament, '2026-12-05T02:59:59.999Z')).toBe(true);
    expect(isPersonalTournamentCatchInWindow(tournament, endAt)).toBe(false);
  });
});
