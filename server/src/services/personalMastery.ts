import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { planMasteryFishAssignments } from '../config/masteryFish.js';

/** Resolve every consumer to the same persisted per-player fish selection. */
export async function loadPlayerMasteryTargets(playerId: string, conn: any = db): Promise<(typeof schema.masteryTargets.$inferSelect)[]> {
  const joined: {
    target: typeof schema.masteryTargets.$inferSelect;
    progress: typeof schema.playerMasteryProgress.$inferSelect | null;
    assigned: typeof schema.playerMasteryFish.$inferSelect | null;
  }[] = await conn.select({ target: schema.masteryTargets, progress: schema.playerMasteryProgress, assigned: schema.playerMasteryFish })
    .from(schema.masteryTargets)
    .leftJoin(schema.playerMasteryProgress, and(eq(schema.playerMasteryProgress.playerId, playerId), eq(schema.playerMasteryProgress.targetId, schema.masteryTargets.id)))
    .leftJoin(schema.playerMasteryFish, and(eq(schema.playerMasteryFish.playerId, playerId), eq(schema.playerMasteryFish.targetId, schema.masteryTargets.id)));
  const targets = joined.map(row => row.target);
  const progress = joined.flatMap(row => row.progress ? [row.progress] : []);
  const assigned = joined.flatMap(row => row.assigned ? [row.assigned] : []);
  // Once objectives are assigned, repeated reads do not load fish pools or write anything.
  const existing = new Set(assigned.map(row => row.targetId));
  const progressMap = new Map(progress.map(row => [row.targetId, row]));
  const seen = new Set<string>();
  const ordered = [...targets].sort((a, b) => a.levelIndex - b.levelIndex || a.id.localeCompare(b.id));
  const needsAssignment = ordered.some(target => {
    const group = `${target.biomeId}:${target.rarity}`, record = progressMap.get(target.id);
    const current = !seen.has(group) && Number(record?.completedLevel ?? 0) < 1;
    if (current) seen.add(group);
    return !existing.has(target.id) && (current || Number(record?.contributedQuantity ?? 0) > 0 || Number(record?.completedLevel ?? 0) > 0);
  });
  let rows = assigned;
  if (needsAssignment) {
    const fish: Pick<typeof schema.fish.$inferSelect, 'id' | 'biomeId' | 'rarity'>[] = await conn.select({ id: schema.fish.id, biomeId: schema.fish.biomeId, rarity: schema.fish.rarity }).from(schema.fish);
    const planned = planMasteryFishAssignments(targets, progress, assigned, fish);
    if (planned.length) await conn.insert(schema.playerMasteryFish).values(planned.map(row => ({ playerId, ...row })))
      .onConflictDoNothing({ target: [schema.playerMasteryFish.playerId, schema.playerMasteryFish.targetId] });
    // Concurrent first loads must return the persisted winner, never a discarded random draw.
    rows = await conn.select().from(schema.playerMasteryFish).where(eq(schema.playerMasteryFish.playerId, playerId));
  }
  const byId = new Map(rows.map(row => [row.targetId, row.fishId]));
  return ordered.map(target => ({ ...target, fishId: byId.get(target.id) ?? target.fishId }));
}
