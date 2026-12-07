import { describe, expect, it } from 'vitest';
import { rollGoldChestReward } from './goldChest.js';

describe('automatic gold chest rewards', () => {
  it('awards between 50 and 100 times the pre-tax cast gold', () => {
    expect(rollGoldChestReward(100, 0, () => 0)).toEqual({ goldMultiplier: 50, chestGoldBonusPercent: 0, chestGold: 5000 });
    expect(rollGoldChestReward(100, 0, () => 0.999999)).toEqual({ goldMultiplier: 100, chestGoldBonusPercent: 0, chestGold: 10000 });
  });

  it('applies the lucky treasure talent once and rounds down to whole gold', () => {
    expect(rollGoldChestReward(1217, 25, () => 0.5)).toEqual({ goldMultiplier: 75, chestGoldBonusPercent: 25, chestGold: 114093 });
  });

  it('uses every multiplier equally and keeps expected additional gold at 37.5% for a 0.5% drop rate', () => {
    const rewards = Array.from({ length: 51 }, (_, index) => rollGoldChestReward(100, 0, () => (index + 0.5) / 51));
    expect(rewards.map((reward) => reward.goldMultiplier)).toEqual(Array.from({ length: 51 }, (_, index) => index + 50));
    expect(rewards.reduce((sum, reward) => sum + reward.chestGold, 0) / 51 * 0.005).toBeCloseTo(37.5);
  });
});
