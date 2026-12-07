import { describe, expect, it } from 'vitest';
import { FISH_TITAN_SCALE, compactFishTitanValues, fishTitanMultiplierUnits, fishTitanValueSummary, inventoryFishTitanValues, publicFishTitanValues, splitFishTitanValues } from './fishTitanValue.js';

describe('capture-time Strength sale value', () => {
  it('matches the four requested prices for every eligible rarity', () => {
    for (const rarity of ['legendary', 'mythic', 'exotic', 'arcane']) {
      for (const [strength, multiplier] of [[10500, 2.5], [20000, 2.875], [28000, 3.175], [50000, 4]]) {
        expect(fishTitanMultiplierUnits(strength, rarity) / FISH_TITAN_SCALE).toBe(multiplier);
      }
    }
  });
  it('increases smoothly between anchors and continues above 50000', () => {
    expect(fishTitanMultiplierUnits(15250, 'legendary') / FISH_TITAN_SCALE).toBe(2.6875);
    expect(fishTitanMultiplierUnits(24000, 'legendary') / FISH_TITAN_SCALE).toBe(3.025);
    expect(fishTitanMultiplierUnits(39000, 'legendary') / FISH_TITAN_SCALE).toBe(3.5875);
    expect(fishTitanMultiplierUnits(60000, 'legendary') / FISH_TITAN_SCALE).toBe(4.375);
    for (const strength of [10500, 20000, 28000, 50000]) {
      expect(fishTitanMultiplierUnits(strength - 1, 'arcane')).toBeLessThanOrEqual(fishTitanMultiplierUnits(strength, 'arcane'));
      expect(fishTitanMultiplierUnits(strength + 1, 'arcane')).toBeGreaterThanOrEqual(fishTitanMultiplierUnits(strength, 'arcane'));
    }
  });
  it('keeps lower rarities at 1x and handles absent or negative Strength', () => {
    for (const rarity of ['common', 'uncommon', 'fine', 'rare', 'epic']) expect(fishTitanMultiplierUnits(50000, rarity)).toBe(FISH_TITAN_SCALE);
    for (const strength of [0, -100, NaN, Infinity]) expect(fishTitanMultiplierUnits(strength, 'arcane')).toBe(FISH_TITAN_SCALE);
  });
  it('preserves legacy fish at 1x alongside captured tiers', () => {
    expect(inventoryFishTitanValues([{ titanMultiplierUnits: 250000, quantity: 2 }], 5)).toEqual([
      { titanMultiplierUnits: 100000, quantity: 3 }, { titanMultiplierUnits: 250000, quantity: 2 },
    ]);
  });
  it('consumes cheaper tiers first and preserves exact remaining quantities', () => {
    const split = splitFishTitanValues([{ titanMultiplierUnits: 400000, quantity: 2 }, { titanMultiplierUnits: 250000, quantity: 3 }], 7, 4);
    expect(split.consumed).toEqual([{ titanMultiplierUnits: 100000, quantity: 2 }, { titanMultiplierUnits: 250000, quantity: 2 }]);
    expect(split.remaining).toEqual([{ titanMultiplierUnits: 250000, quantity: 1 }, { titanMultiplierUnits: 400000, quantity: 2 }]);
    expect(compactFishTitanValues(split.consumed)).toEqual([{ titanMultiplierUnits: 250000, quantity: 2 }]);
  });
  it('keeps displayed unit prices and sale totals equal after rounding and talent bonuses', () => {
    const value = [{ titanMultiplierUnits: 287500, quantity: 2 }];
    expect(publicFishTitanValues(value, 2, 13, 1.15)[0].unitSellPrice).toBe(43);
    const summary = fishTitanValueSummary(value, 2, 13, 1.15);
    expect(summary.totalSellValue).toBe(86);
    expect(summary.titanValueSummary.singleValue?.titanMultiplier).toBe(2.875);
    expect(fishTitanValueSummary([...value, { titanMultiplierUnits: 400000, quantity: 1 }], 3, 13).titanValueSummary.singleValue).toBeNull();
  });
  it('conserves quantity and value through repeated partial transfers', () => {
    const original = [{ titanMultiplierUnits: 250000, quantity: 19 }, { titanMultiplierUnits: 317500, quantity: 23 }, { titanMultiplierUnits: 400000, quantity: 29 }];
    let remaining = inventoryFishTitanValues(original, 100), quantity = 100, soldGold = 0;
    for (const take of [1, 7, 20, 3, 17, 52]) {
      const parts = splitFishTitanValues(remaining, quantity, take);
      soldGold += fishTitanValueSummary(parts.consumed, take, 53).totalSellValue;
      remaining = compactFishTitanValues(parts.remaining); quantity -= take;
    }
    expect(quantity).toBe(0); expect(remaining).toEqual([]);
    expect(soldGold).toBe(fishTitanValueSummary(original, 100, 53).totalSellValue);
  });
  it('rejects overdrawn or corrupt valuation records', () => {
    expect(() => splitFishTitanValues([], 1, 2)).toThrow();
    expect(() => inventoryFishTitanValues([{ titanMultiplierUnits: 250000, quantity: 3 }], 2)).toThrow();
    expect(() => inventoryFishTitanValues([{ titanMultiplierUnits: 50000, quantity: 1 }], 2)).toThrow();
  });
});
