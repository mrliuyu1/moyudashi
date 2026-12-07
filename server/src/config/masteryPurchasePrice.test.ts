import { describe, expect, it } from 'vitest';
import { masteryPurchaseUnitPrice } from './masteryPurchasePrice.js';

describe('mastery gold purchase pricing', () => {
  it('starts at twice the initial price and reaches eight times at level 9', () => {
    expect(masteryPurchaseUnitPrice(137, 0)).toBe(274);
    expect(masteryPurchaseUnitPrice(137, 9)).toBe(1096);
    expect(masteryPurchaseUnitPrice(2200000, 9)).toBe(17600000);
  });

  it('rises smoothly across the whole level range with gentler ends', () => {
    const prices = Array.from({ length: 10 }, (_, level) => masteryPurchaseUnitPrice(729, level));
    expect(prices).toEqual([1458, 1608, 2010, 2592, 3282, 4008, 4698, 5280, 5682, 5832]);
    const steps = prices.slice(1).map((price, index) => price - prices[index]);
    expect(steps.every(step => step > 0)).toBe(true);
    expect(steps[0]).toBeLessThan(steps[4]);
    expect(steps[8]).toBeLessThan(steps[4]);
  });

  it('rounds fractional coins up while preserving exact whole-coin prices', () => {
    expect(masteryPurchaseUnitPrice(1, 1)).toBe(3);
    expect(masteryPurchaseUnitPrice(81, 3)).toBe(288);
    expect(masteryPurchaseUnitPrice(81, 6)).toBe(522);
  });

  it('caps out-of-range levels and disables fish without a valid initial price', () => {
    expect(masteryPurchaseUnitPrice(100, -1)).toBe(200);
    expect(masteryPurchaseUnitPrice(100, 10)).toBe(800);
    expect(masteryPurchaseUnitPrice(0, 0)).toBe(0);
    expect(masteryPurchaseUnitPrice(-1, 0)).toBe(0);
    expect(masteryPurchaseUnitPrice(NaN, 0)).toBe(0);
  });
});
