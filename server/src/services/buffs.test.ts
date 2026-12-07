import { describe, expect, it } from 'vitest';
import { collapsePlayerBuffs } from './buffs.js';

describe('lighthouse blessing stacking', () => {
  const buff = (source: string, bonusBasisPoints: number, seconds = 3600) => ({
    source, buffType: 'experience', bonusBasisPoints, endsAt: new Date(Date.now() + seconds * 1000),
  });

  it('adds lighthouse experience to both personal shop tiers', () => {
    const active = collapsePlayerBuffs([
      buff('personal_shop', 7500), buff('personal_shop', 2500), buff('lighthouse', 2500),
    ]);
    expect(active).toHaveLength(3);
    expect(active.reduce((sum, row) => sum + row.bonusBasisPoints, 0)).toBe(12500);
  });

  it('keeps one tier per source when grants are renewed', () => {
    const longestLighthouse = buff('lighthouse', 2500, 7200);
    const longestShop = buff('personal_shop', 2500, 7200);
    const active = collapsePlayerBuffs([
      buff('lighthouse', 2500), longestLighthouse,
      buff('player_shop', 2500), longestShop,
    ]);
    expect(active).toEqual([longestLighthouse, longestShop]);
    expect(active.reduce((sum, row) => sum + row.bonusBasisPoints, 0)).toBe(5000);
  });
});
