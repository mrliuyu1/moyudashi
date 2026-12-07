import { eq, inArray, sql } from 'drizzle-orm';
import * as schema from '../db/schema.js';

export const ROD_RESET_GIFT_KEY = 'grant:rod-base-stats-reset-20261206';
export const ROD_RESET_GIFT_CREDITS = 2;

export async function grantRodResetGiftTx(tx: any) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ROD_RESET_GIFT_KEY})::bigint)`);
  const [existing] = await tx.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, ROD_RESET_GIFT_KEY));
  if (existing) return { alreadyGranted: true, receipt: existing.value, players: [] };

  const players = await tx.select({ id: schema.players.id, publicId: schema.players.publicId, before: schema.players.freeRodResetCredits })
    .from(schema.players).orderBy(schema.players.id).for('update');
  for (let offset = 0; offset < players.length; offset += 1000) {
    await tx.update(schema.players).set({ freeRodResetCredits: sql`${schema.players.freeRodResetCredits} + ${ROD_RESET_GIFT_CREDITS}` })
      .where(inArray(schema.players.id, players.slice(offset, offset + 1000).map((player: any) => player.id)));
  }
  const receipt = {
    grantedAt: new Date().toISOString(), playerCount: players.length,
    creditsPerPlayer: ROD_RESET_GIFT_CREDITS, totalCredits: players.length * ROD_RESET_GIFT_CREDITS,
    previousCreditsTotal: players.reduce((sum: number, player: any) => sum + player.before, 0),
  };
  await tx.insert(schema.globalSettings).values({ key: ROD_RESET_GIFT_KEY, value: receipt });
  return {
    alreadyGranted: false, receipt,
    players: players.map((player: any) => ({ ...player, after: player.before + ROD_RESET_GIFT_CREDITS })),
  };
}
