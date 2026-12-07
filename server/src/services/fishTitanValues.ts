import { and, eq } from 'drizzle-orm';
import * as schema from '../db/schema.js';
import { compactFishTitanValues, inventoryFishTitanValues, splitFishTitanValues, type FishTitanValue } from '../config/fishTitanValue.js';

/** Call inside the same transaction, immediately after the conditional quantity debit. */
export async function takeFishTitanValuesAfterDebitTx(tx: any, playerId: string, fishId: string, quantity: number): Promise<FishTitanValue[]> {
  const condition = and(eq(schema.playerInventoryFish.playerId, playerId), eq(schema.playerInventoryFish.fishId, fishId));
  const [row]: (typeof schema.playerInventoryFish.$inferSelect)[] = await tx.select().from(schema.playerInventoryFish).where(condition).for('update');
  if (!row) throw new Error('Missing fish inventory during valuation debit');
  const { consumed, remaining } = splitFishTitanValues(row.titanValues, Number(row.quantity) + quantity, quantity);
  if (row.titanValues.length) await tx.update(schema.playerInventoryFish).set({ titanValues: compactFishTitanValues(remaining) }).where(condition);
  return consumed;
}

/** Quantity must already have been credited by an upsert in this transaction. */
export async function addFishTitanValuesAfterCreditTx(tx: any, playerId: string, fishId: string, values: readonly FishTitanValue[]): Promise<void> {
  const credited = compactFishTitanValues(values);
  if (!credited.length) return;
  const condition = and(eq(schema.playerInventoryFish.playerId, playerId), eq(schema.playerInventoryFish.fishId, fishId));
  const [row]: (typeof schema.playerInventoryFish.$inferSelect)[] = await tx.select().from(schema.playerInventoryFish).where(condition).for('update');
  if (!row) throw new Error('Missing fish inventory during valuation credit');
  const combined = compactFishTitanValues([...row.titanValues, ...credited]);
  inventoryFishTitanValues(combined, Number(row.quantity));
  await tx.update(schema.playerInventoryFish).set({ titanValues: combined }).where(condition);
}
