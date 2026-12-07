import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_BUYBACK_ENABLED,
  getOfficialFishBuybackPrice,
  isOfficialBuybackRarity,
  mergeOfficialBuybackIntoLevels,
  resolveFishOrderExecutionPrice,
} from './officialFishBuyback.js';

describe('official fish buyback', () => {
  it('disables official buyback quotes for every rarity', () => {
    expect(OFFICIAL_BUYBACK_ENABLED).toBe(false);
    for (const rarity of ['common', 'uncommon', 'fine', 'rare', 'epic', 'legendary', 'mythic', 'exotic', 'arcane']) {
      expect(isOfficialBuybackRarity(rarity)).toBe(false);
      expect(getOfficialFishBuybackPrice({ rarity, sellPrice: 100_000 })).toBeNull();
    }
    expect(getOfficialFishBuybackPrice(null)).toBeNull();
  });

  it('does not provide a system bid for any existing fish', () => {
    const contentPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../seed/content.json');
    const content = JSON.parse(readFileSync(contentPath, 'utf8')) as {
      fish: Array<{ id: string; rarity: string; sellPrice: number }>;
    };
    expect(content.fish.filter(fish => getOfficialFishBuybackPrice(fish) !== null)).toEqual([]);
  });

  it('keeps real player bids without adding the virtual 100,000 quantity', () => {
    const fish = { rarity: 'arcane', sellPrice: 1_700_000 };
    expect(mergeOfficialBuybackIntoLevels(fish, [], { includeMyOrderIds: true })).toEqual([]);
    expect(mergeOfficialBuybackIntoLevels(fish, [
      { unitPrice: 5_100_000, quantity: 2, orderCount: 1, myOrderIds: ['player-a'] },
      { unitPrice: 3_000_000, quantity: 7, orderCount: 1, myOrderIds: ['player-b'] },
      { unitPrice: 5_100_000, quantity: 3, orderCount: 1, myOrderIds: ['player-c'] },
    ], { includeMyOrderIds: true })).toEqual([
      { unitPrice: 5_100_000, quantity: 5, orderCount: 2, myOrderIds: ['player-a', 'player-c'] },
      { unitPrice: 3_000_000, quantity: 7, orderCount: 1, myOrderIds: ['player-b'] },
    ]);
    expect(mergeOfficialBuybackIntoLevels(fish, [
      { unitPrice: 3_000_000, quantity: 2, orderCount: 1 },
      { unitPrice: 4_000_000, quantity: 5, orderCount: 1 },
    ], { limit: 1 })).toEqual([{ unitPrice: 4_000_000, quantity: 5, orderCount: 1 }]);
  });

  it('resolves P2P execution price by resting-order time priority', () => {
    const t1 = new Date('2026-11-28T10:00:00Z');
    const t2 = new Date('2026-11-28T10:01:00Z');

    // Resting buy order placed earlier -> executes at higher resting buy price
    expect(resolveFishOrderExecutionPrice({
      buyPrice: 3_500_000,
      sellPrice: 3_000_000,
      buyCreatedAt: t1,
      sellCreatedAt: t2,
    })).toBe(3_500_000);

    // Resting sell order placed earlier -> executes at lower resting sell price
    expect(resolveFishOrderExecutionPrice({
      buyPrice: 3_500_000,
      sellPrice: 3_000_000,
      buyCreatedAt: t2,
      sellCreatedAt: t1,
    })).toBe(3_000_000);
  });
});
