import { describe, expect, it } from 'vitest';
import { planQuestReroll } from './questReroll.js';

type Template = Parameters<typeof planQuestReroll>[0][number];
type Quest = Parameters<typeof planQuestReroll>[1][number];
const template = (id: string, objectiveType: string, target: number, extra = {}) => ({
  id, period: 'weekly', slot: 1, category: 'fishing', objectiveType, target,
  descriptionTemplate: '{target}', rewardRelics: 150, rewardGold: 0, weight: 10,
  biomeId: null, weatherId: null, baitTier: null, rarity: null, settlementMode: null, fishId: null,
  ...extra,
}) as Template;
const quest = (t: Template, slot: number, status = 'in_progress') => ({
  ...t, id: `task-${slot}`, templateId: t.id, slot, status, progress: 0,
  baitId: t.baitTier ? `bait_${t.baitTier}` : null,
}) as unknown as Quest;

describe('quest reroll planning', () => {
  it('replaces the remaining fifth task when four fixed templates are complete', () => {
    const templates = [
      template('casts', 'casts_total', 7700),
      template('fine', 'fish_rarity_at_least', 700, { rarity: 'fine' }),
      template('epic', 'fish_rarity_at_least', 325, { rarity: 'epic' }),
      template('online', 'casts_in_mode', 3700, { settlementMode: 'online' }),
      template('biome', 'fish_in_biome', 9600, { biomeId: 'b_002' }),
    ];
    const current = templates.map((t, i) => quest(t, i + 1, i < 4 ? 'claimed' : 'in_progress'));
    const before = structuredClone(current);
    const plan = planQuestReroll(templates, current, new Set(['b_001', 'b_002']), () => 0);
    expect(plan).toHaveLength(1);
    expect(plan![0].questId).toBe('task-5');
    expect(plan![0].template.objectiveType).not.toBe('fish_in_biome');
    expect(current).toEqual(before);
  });

  it('produces distinct new content for every unfinished slot', () => {
    const templates = Array.from({ length: 5 }, (_, i) => template(`casts-${i}`, 'casts_total', 100 + i * 100));
    const current = templates.map((t, i) => quest(t, i + 1));
    const plan = planQuestReroll(templates, current, new Set(['b_001']), () => 0);
    expect(plan).toHaveLength(5);
    expect(new Set(plan!.map(row => row.template.target)).size).toBe(5);
    const oldTargets = new Set(current.map(row => row.target));
    expect(plan!.every(row => !oldTargets.has(row.template.target))).toBe(true);
  });

  it('uses unlocked maps for new exploration objectives', () => {
    const t = template('biome', 'fish_in_biome', 9600, { biomeId: 'b_002' });
    const plan = planQuestReroll([t], [quest(t, 1)], new Set(['b_001']), () => 0.999);
    expect(plan![0].template.biomeId).toBe('b_001');
    expect(plan![0].template.rewardRelics).toBe(150);
  });

  it('returns no plan when content cannot actually change', () => {
    const t = template('one', 'casts_total', 1);
    expect(planQuestReroll([t], [quest(t, 1)], new Set(['b_001']))).toBeNull();
    expect(planQuestReroll([], [quest(t, 1)], new Set(['b_001']))).toBeNull();
    expect(planQuestReroll([t], [quest(t, 1, 'claimed')], new Set(['b_001']))).toEqual([]);
  });
});
