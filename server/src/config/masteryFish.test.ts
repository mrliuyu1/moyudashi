import { describe, expect, it } from 'vitest';
import { planMasteryFishAssignments } from './masteryFish.js';

const targets = [
  { id: 'b1_common_0', biomeId: 'b1', rarity: 'common', fishId: 'common_a', levelIndex: 0, requiredQuantity: 100 },
  { id: 'b1_common_1', biomeId: 'b1', rarity: 'common', fishId: 'common_b', levelIndex: 1, requiredQuantity: 200 },
  { id: 'b1_arcane_0', biomeId: 'b1', rarity: 'arcane', fishId: 'arcane_a', levelIndex: 0, requiredQuantity: 1 },
  { id: 'b2_arcane_0', biomeId: 'b2', rarity: 'arcane', fishId: 'other_map', levelIndex: 0, requiredQuantity: 1 },
];
const fish = [
  { id: 'common_a', biomeId: 'b1', rarity: 'common' }, { id: 'common_b', biomeId: 'b1', rarity: 'common' },
  { id: 'arcane_a', biomeId: 'b1', rarity: 'arcane' }, { id: 'arcane_b', biomeId: 'b1', rarity: 'arcane' },
  { id: 'other_map', biomeId: 'b2', rarity: 'arcane' },
];

describe('personal mastery fish selection', () => {
  it('draws only within the same map and rarity, preserving quantities and every template', () => {
    const before = structuredClone(targets);
    const planned = planMasteryFishAssignments(targets, [], [], fish, length => length - 1);
    expect(planned).toEqual([
      { targetId: 'b1_arcane_0', fishId: 'arcane_b' }, { targetId: 'b1_common_0', fishId: 'common_b' },
      { targetId: 'b2_arcane_0', fishId: 'other_map' },
    ]);
    expect(targets).toEqual(before);
    expect(planned.some(row => row.targetId === 'b1_common_1')).toBe(false);
  });
  it('uses independent draws, allowing players to receive different species', () => {
    const a = planMasteryFishAssignments(targets, [], [], fish, () => 0);
    const b = planMasteryFishAssignments(targets, [], [], fish, length => length - 1);
    expect(a.find(row => row.targetId === 'b1_common_0')?.fishId).not.toBe(b.find(row => row.targetId === 'b1_common_0')?.fishId);
    expect(a.find(row => row.targetId === 'b1_arcane_0')?.fishId).not.toBe(b.find(row => row.targetId === 'b1_arcane_0')?.fishId);
  });
  it('never redraws persisted objectives on refresh', () => {
    const assigned = planMasteryFishAssignments(targets, [], [], fish, () => 0);
    expect(planMasteryFishAssignments(targets, [], assigned, fish, () => { throw Error('redraw'); })).toEqual([]);
  });
  it('pins historical partial and completed objectives to their original fish', () => {
    const progress = [{ targetId: 'b1_common_0', contributedQuantity: 70, completedLevel: 0 }, { targetId: 'b1_arcane_0', contributedQuantity: 1, completedLevel: 1 }];
    const planned = planMasteryFishAssignments(targets, progress, [], fish, length => length - 1);
    expect(planned.find(row => row.targetId === 'b1_common_0')?.fishId).toBe('common_a');
    expect(planned.find(row => row.targetId === 'b1_arcane_0')?.fishId).toBe('arcane_a');
  });
  it('draws the next level only after the previous level is complete', () => {
    const progress = [{ targetId: 'b1_common_0', contributedQuantity: 100, completedLevel: 1 }];
    const planned = planMasteryFishAssignments(targets, progress, [{ targetId: 'b1_common_0', fishId: 'common_b' }], fish, () => 0);
    expect(planned.find(row => row.targetId === 'b1_common_1')?.fishId).toBe('common_a');
    expect(planned.some(row => row.targetId === 'b1_common_0')).toBe(false);
  });
  it('allows zero-progress registration rows to receive random fish', () => {
    const progress = targets.map(target => ({ targetId: target.id, contributedQuantity: 0, completedLevel: 0 }));
    const planned = planMasteryFishAssignments(targets, progress, [], fish, length => length - 1);
    expect(planned.find(row => row.targetId === 'b1_common_0')?.fishId).toBe('common_b');
  });
  it('does not replace a personal fish with the global fish after partial progress', () => {
    const progress = [{ targetId: 'b1_common_0', contributedQuantity: 20, completedLevel: 0 }];
    const planned = planMasteryFishAssignments(targets, progress, [{ targetId: 'b1_common_0', fishId: 'common_b' }], fish, () => 0);
    expect(planned.some(row => row.targetId === 'b1_common_0')).toBe(false);
  });
});
