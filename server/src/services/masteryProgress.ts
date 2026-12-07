import { and, eq } from 'drizzle-orm';
import * as schema from '../db/schema.js';
import { masteryRewardBasisPoints } from '../config/masteryRewards.js';
import { AppError } from '../util/errors.js';
import { loadPlayerMasteryTargets } from './personalMastery.js';

const MASTERY_RARITIES = ['common', 'uncommon', 'fine', 'rare', 'epic', 'legendary', 'mythic', 'exotic', 'arcane'];

/** Call inside the player's transaction, after acquiring their advisory lock. */
export async function loadMasteryObjectiveTx(tx: any, playerId: string, selector: { targetId?: string; biomeId?: string; rarity?: string }) {
  const [targets, progress]: [(typeof schema.masteryTargets.$inferSelect)[], (typeof schema.playerMasteryProgress.$inferSelect)[]] = await Promise.all([
    loadPlayerMasteryTargets(playerId, tx),
    tx.select().from(schema.playerMasteryProgress).where(eq(schema.playerMasteryProgress.playerId, playerId)),
  ]);
  const progressMap = new Map(progress.map(row => [row.targetId, row]));
  const target = selector.targetId ? targets.find(row => row.id === selector.targetId) : targets.find(row =>
    row.biomeId === selector.biomeId && row.rarity === selector.rarity && (progressMap.get(row.id)?.completedLevel ?? 0) < 1);
  if (!target) throw new AppError('TARGET_NOT_FOUND', '专精目标不存在或已完成。');
  const [playerBiome] = await tx.select().from(schema.playerBiomes).where(and(
    eq(schema.playerBiomes.playerId, playerId), eq(schema.playerBiomes.biomeId, target.biomeId),
  ));
  if (target.biomeId !== 'b_001' && !playerBiome?.isUnlocked) throw new AppError('BIOME_LOCKED', '请先解锁该地图。');
  const biomeTargets = targets.filter(row => row.biomeId === target.biomeId);
  const completedByRarity = new Map(MASTERY_RARITIES.map(rarity => [rarity, 0]));
  for (const row of biomeTargets) if ((progressMap.get(row.id)?.completedLevel ?? 0) >= 1) {
    completedByRarity.set(row.rarity, (completedByRarity.get(row.rarity) ?? 0) + 1);
  }
  const biomeLevel = Math.min(...MASTERY_RARITIES.map(rarity => completedByRarity.get(rarity) ?? 0));
  if ((progressMap.get(target.id)?.completedLevel ?? 0) >= 1) throw new AppError('TARGET_COMPLETED', '该专精目标已完成，请刷新后重试。');
  const activeTarget = biomeTargets.find(row => row.rarity === target.rarity && (progressMap.get(row.id)?.completedLevel ?? 0) < 1);
  if (activeTarget?.id !== target.id) throw new AppError('TARGET_NOT_ACTIVE', '请先完成当前等级的专精目标。');
  if ((completedByRarity.get(target.rarity) ?? 0) >= biomeLevel + 3) {
    throw new AppError('MASTERY_WAITING', `该稀有度已领先当前地图最低等级（Lv ${biomeLevel}）3 级，请先推进其他稀有度。`);
  }
  const [fish] = await tx.select().from(schema.fish).where(eq(schema.fish.id, target.fishId));
  if (!fish) throw new AppError('FISH_NOT_FOUND', '专精目标鱼种不存在。');
  const contributedQuantity = Number(progressMap.get(target.id)?.contributedQuantity ?? 0);
  const requiredQuantity = Number(target.requiredQuantity);
  return { target, fish: fish as typeof schema.fish.$inferSelect, playerBiome, biomeTargets, progressMap, biomeLevel,
    contributedQuantity, requiredQuantity, remainingQuantity: Math.max(0, requiredQuantity - contributedQuantity) };
}

/** Shared completion/reward path for inventory fish, gold and weekly supplies. */
export async function advanceMasteryTx(tx: any, playerId: string, objective: Awaited<ReturnType<typeof loadMasteryObjectiveTx>>, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > objective.remainingQuantity) {
    throw new AppError('MASTERY_QUANTITY_CHANGED', '数量超出当前专精剩余需求，请刷新后重试。');
  }
  const { target, progressMap, biomeTargets } = objective;
  const contributedQuantity = objective.contributedQuantity + quantity;
  const completedLevel = contributedQuantity >= objective.requiredQuantity ? 1 : 0;
  await tx.insert(schema.playerMasteryProgress).values({ playerId, targetId: target.id, contributedQuantity, completedLevel })
    .onConflictDoUpdate({ target: [schema.playerMasteryProgress.playerId, schema.playerMasteryProgress.targetId], set: { contributedQuantity, completedLevel } });

  let biomeLevelsGained = 0;
  if (completedLevel) {
    const counts = new Map(MASTERY_RARITIES.map(rarity => [rarity, 0]));
    let xpBonusBasisPoints = 0, directGoldBonusBasisPoints = 0;
    for (const row of biomeTargets) {
      if ((row.id === target.id ? completedLevel : progressMap.get(row.id)?.completedLevel ?? 0) < 1) continue;
      counts.set(row.rarity, (counts.get(row.rarity) ?? 0) + 1);
      xpBonusBasisPoints += Number(row.xpBonusBasisPointsPerLevel ?? masteryRewardBasisPoints(row.rarity));
      directGoldBonusBasisPoints += Number(row.directGoldBonusBasisPointsPerLevel ?? masteryRewardBasisPoints(row.rarity));
    }
    const masteryLevel = Math.min(...MASTERY_RARITIES.map(rarity => counts.get(rarity) ?? 0));
    biomeLevelsGained = Math.max(0, masteryLevel - objective.biomeLevel);
    const effects = { masteryLevel, xpBonusBasisPoints, directGoldBonusBasisPoints };
    await tx.insert(schema.playerBiomes).values({ playerId, biomeId: target.biomeId,
      isUnlocked: objective.playerBiome?.isUnlocked ?? (target.biomeId === 'b_001'), ...effects,
    }).onConflictDoUpdate({ target: [schema.playerBiomes.playerId, schema.playerBiomes.biomeId], set: effects });
    const runningRuns = await tx.select().from(schema.fishingRuns).where(and(
      eq(schema.fishingRuns.playerId, playerId), eq(schema.fishingRuns.status, 'running'), eq(schema.fishingRuns.biomeId, target.biomeId),
    ));
    for (const run of runningRuns) {
      const snapshot = { ...(run.snapshot ?? {}) };
      snapshot.effects = { ...(snapshot.effects ?? {}), mapMasteryLevel: masteryLevel,
        mapXpBonusBasisPoints: xpBonusBasisPoints, mapDirectGoldBonusBasisPoints: directGoldBonusBasisPoints };
      await tx.update(schema.fishingRuns).set({ snapshot }).where(eq(schema.fishingRuns.id, run.id));
    }
  }
  return { biomeId: target.biomeId, rarity: target.rarity, targetId: target.id, fishId: target.fishId,
    fishName: objective.fish.name, contributed: quantity, contributedQuantity,
    requiredQuantity: objective.requiredQuantity, completedLevel, rarityCompleted: completedLevel >= 1, biomeLevelsGained };
}
