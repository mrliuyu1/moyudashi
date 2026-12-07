import { describe, expect, it } from 'vitest';
import { splitFishingGold, summarizeFishingGold } from './guildFishingTax.js';

describe('guild fishing gold', () => {
  it('splits a cast into the player payout and the guild tax', () => {
    expect(splitFishingGold(1217, 5)).toEqual({
      gold: 1157,
      directGoldGross: 1217,
      guildTaxGold: 60,
      directGoldNet: 1157,
      nonTaxableGold: 0,
      guildTaxRatePercent: 5,
    });
  });

  it('keeps the whole reward at zero tax and caps tax at the supported maximum', () => {
    expect(splitFishingGold(1217, 0).gold).toBe(1217);
    expect(splitFishingGold(1217, -5).guildTaxGold).toBe(0);
    expect(splitFishingGold(1217, 50).guildTaxGold).toBe(608);
    expect(splitFishingGold(1217, 100).guildTaxGold).toBe(608);
    expect(splitFishingGold(0, 5).gold).toBe(0);
  });

  it('rounds each cast down so online and offline batches charge the same tax', () => {
    const casts = [19, 1217, 1203].map((gold) => splitFishingGold(gold, 5));
    const totals = summarizeFishingGold(casts);
    expect(totals).toEqual({
      gold: 2319,
      directGoldGross: 2439,
      guildTaxGold: 120,
      directGoldNet: 2319,
      nonTaxableGold: 0,
    });
    expect(totals.gold + totals.guildTaxGold).toBe(totals.directGoldGross);
  });

  it('keeps old untaxed results compatible when combining settlement history', () => {
    expect(summarizeFishingGold([{ gold: 100 }, splitFishingGold(100, 5)])).toEqual({
      gold: 195,
      directGoldGross: 200,
      guildTaxGold: 5,
      directGoldNet: 195,
      nonTaxableGold: 0,
    });
    expect(summarizeFishingGold([]).guildTaxGold).toBe(0);
  });

  it('keeps non-taxable rewards separate from direct gold', () => {
    expect(summarizeFishingGold([{ gold: 145, guildTaxGold: 5, nonTaxableGold: 50 }])).toEqual({
      gold: 145,
      directGoldGross: 100,
      guildTaxGold: 5,
      directGoldNet: 95,
      nonTaxableGold: 50,
    });
  });

  it('pays gold chest rewards in full while taxing the regular cast gold', () => {
    const result = splitFishingGold(100, 5, 5000);
    expect(result).toEqual({ gold: 5095, directGoldGross: 100, guildTaxGold: 5, directGoldNet: 95, nonTaxableGold: 5000, guildTaxRatePercent: 5 });
    expect(summarizeFishingGold([result, splitFishingGold(100, 5)])).toEqual({ gold: 5190, directGoldGross: 200, guildTaxGold: 10, directGoldNet: 190, nonTaxableGold: 5000 });
  });
});
