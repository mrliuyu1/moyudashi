import type * as schema from '../db/schema.js';

type Template = typeof schema.questTemplates.$inferSelect;
type Quest = typeof schema.playerQuests.$inferSelect;
type Objective = Pick<Quest, 'objectiveType' | 'target' | 'biomeId' | 'weatherId' | 'rarity' | 'settlementMode'> & {
  baitId?: string | null;
  baitTier?: string | null;
};

function objectiveKey(quest: Objective, includeTarget = true): string {
  return JSON.stringify([
    quest.objectiveType, includeTarget ? quest.target : null,
    quest.biomeId ?? null, quest.weatherId ?? null,
    quest.baitId ?? (quest.baitTier ? `bait_${quest.baitTier}` : null),
    quest.rarity ?? null, quest.settlementMode ?? null,
  ]);
}

export function planQuestReroll(
  templates: Template[],
  current: Quest[],
  unlockedBiomes: Set<string>,
  random: () => number = Math.random,
): Array<{ questId: string; template: Template }> | null {
  const unfinished = current.filter(quest => quest.status !== 'claimed' && quest.status !== 'completed');
  if (!unfinished.length) return [];
  const forbidden = new Set(current.map(quest => objectiveKey(quest)));
  const options = new Map<string, Template>();
  for (const template of templates) {
    // Reuse each period's configured rewards and difficulty, with bounded target variations.
    // A small fixed catalog must still offer a different objective when four slots are complete.
    let variants = [template];
    if (template.objectiveType === 'fish_in_biome') {
      variants = [...unlockedBiomes].map(biomeId => ({ ...template, biomeId }));
    } else if (template.objectiveType === 'casts_in_mode') {
      variants = ['online', 'offline'].map(settlementMode => ({ ...template, settlementMode }));
    } else if (template.objectiveType === 'casts_in_weather') {
      variants = ['clear', 'rain', 'gale', 'mist', 'heatwave', 'tempest']
        .map(weatherId => ({ ...template, weatherId }));
    }
    for (const variant of variants) {
      if (variant.biomeId && !unlockedBiomes.has(variant.biomeId)) continue;
      for (const multiplier of [0.8, 0.9, 1, 1.1, 1.2]) {
        const target = Math.max(1, Math.round(variant.target * multiplier));
        if (!Number.isSafeInteger(target) || variant.target <= 0) continue;
        const candidate = { ...variant, target };
        const key = objectiveKey(candidate);
        if (!forbidden.has(key)) options.set(key, candidate);
      }
    }
  }
  const planned: Array<{ questId: string; template: Template }> = [];
  for (const quest of [...unfinished].sort((a, b) => a.slot - b.slot)) {
    const choices = [...options.values()];
    if (!choices.length) return null;
    // Prefer a different condition or task type over changing only the required quantity.
    const differentConditions = choices.filter(candidate => objectiveKey(candidate, false) !== objectiveKey(quest, false));
    const pool = differentConditions.length ? differentConditions : choices;
    const totalWeight = pool.reduce((sum, candidate) => sum + Math.max(1, Number(candidate.weight) || 1), 0);
    const sample = random();
    let remaining = Math.min(1 - Number.EPSILON, Math.max(0, Number.isFinite(sample) ? sample : 0.5)) * totalWeight;
    let chosen = pool[pool.length - 1];
    for (const candidate of pool) {
      remaining -= Math.max(1, Number(candidate.weight) || 1);
      if (remaining < 0) { chosen = candidate; break; }
    }
    planned.push({ questId: quest.id, template: chosen });
    options.delete(objectiveKey(chosen));
  }
  return planned;
}
