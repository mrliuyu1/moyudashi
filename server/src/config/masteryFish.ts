import { randomInt } from 'node:crypto';

type Target = { id: string; biomeId: string; rarity: string; fishId: string; levelIndex: number };
type Progress = { targetId: string; contributedQuantity: number; completedLevel: number };
type Assignment = { targetId: string; fishId: string };
type Fish = { id: string; biomeId: string; rarity: string };

/** Only assign current objectives and historical progress; future levels are drawn when reached. */
export function planMasteryFishAssignments(
  targets: readonly Target[], progress: readonly Progress[], assignments: readonly Assignment[], fish: readonly Fish[],
  choose: (poolSize: number) => number = randomInt,
): Assignment[] {
  const existing = new Set(assignments.map(row => row.targetId));
  const progressById = new Map(progress.map(row => [row.targetId, row]));
  const seen = new Set<string>();
  const pools = new Map<string, string[]>();
  for (const row of fish) {
    const group = `${row.biomeId}:${row.rarity}`;
    const pool = pools.get(group) ?? []; pool.push(row.id); pools.set(group, pool);
  }
  const result: Assignment[] = [];
  const ordered = [...targets].sort((a, b) => a.levelIndex - b.levelIndex || a.id.localeCompare(b.id));
  for (const target of ordered) {
    const group = `${target.biomeId}:${target.rarity}`;
    const record = progressById.get(target.id);
    const hasProgress = Number(record?.contributedQuantity ?? 0) > 0 || Number(record?.completedLevel ?? 0) > 0;
    const current = !seen.has(group) && Number(record?.completedLevel ?? 0) < 1;
    if (current) seen.add(group);
    if (existing.has(target.id) || (!hasProgress && !current)) continue;
    if (hasProgress) {
      result.push({ targetId: target.id, fishId: target.fishId });
      continue;
    }
    const pool = pools.get(group);
    if (!pool?.length) throw new Error(`No fish candidates for mastery ${group}`);
    result.push({ targetId: target.id, fishId: pool[choose(pool.length)] });
  }
  return result.sort((a, b) => a.targetId.localeCompare(b.targetId));
}
