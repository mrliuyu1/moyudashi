import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { MARKET_CONFIG, RARITY_ORDER } from '../constants.js';
import { AppError } from '../util/errors.js';
import { finalizePage, parseOffsetCursor } from '../util/pagination.js';
import { withPlayerLock, withPlayersLock } from './playerLock.js';
import { loadFishMasteryProtection } from '../routes/inventory.js';
import { loadPlayerMasteryTargets } from './personalMastery.js';
import { addFishTitanValuesAfterCreditTx, takeFishTitanValuesAfterDebitTx } from './fishTitanValues.js';
import { compactFishTitanValues, splitFishTitanValues, type FishTitanValue } from '../config/fishTitanValue.js';

type Order = typeof schema.barterOffers.$inferSelect;
type Entry = typeof schema.barterOrderEntries.$inferSelect;
type Trade = typeof schema.barterTrades.$inferSelect;
type FishAmount = { fishId: string; quantity: number };
export type BarterCreation = { requests: FishAmount[]; offers: FishAmount[] };
const fishAmount = z.object({ fishId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(1_000_000) }).strict();
const creationSchema = z.object({ requests: z.array(fishAmount).min(1).max(5), offers: z.array(fishAmount).min(1).max(5) }).strict();
const legacyCreationSchema = z.object({ giveFishId: z.string().min(1).max(64), wantFishId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(1000).default(1) }).strict();
export function parseBarterCreation(input: unknown): BarterCreation {
  const body = z.union([creationSchema, legacyCreationSchema.transform(value => ({ requests: [{ fishId: value.wantFishId, quantity: value.quantity }], offers: [{ fishId: value.giveFishId, quantity: value.quantity }] }))]).parse(input);
  const ids = [...body.requests, ...body.offers].map(row => row.fishId);
  if (new Set(ids).size !== ids.length) throw new AppError('DUPLICATE_BARTER_FISH', '需求鱼种和提供鱼种不能重复。');
  return body;
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const statusOf = (order: Order) => order.status === 'accepted' ? 'filled' : order.status;

async function replay(tx: any, playerId: string, key: string | undefined, signature: string) {
  if (!key) return null;
  const [receipt] = await tx.select().from(schema.barterOperations).where(and(eq(schema.barterOperations.playerId, playerId), eq(schema.barterOperations.key, key)));
  if (receipt && receipt.requestHash !== signature) throw new AppError('IDEMPOTENCY_CONFLICT', '该操作标识已用于其他交换操作，请重新操作。', 409);
  return receipt as typeof schema.barterOperations.$inferSelect | undefined;
}
async function record(tx: any, playerId: string, key: string | undefined, signature: string, orderId: string, tradeId?: string) {
  if (key) await tx.insert(schema.barterOperations).values({ playerId, key, requestHash: signature, orderId, tradeId });
}
async function assertMarketEnabled(tx: any, playerId: string) {
  const [player] = await tx.select().from(schema.players).where(eq(schema.players.id, playerId));
  if (!player || player.marketAccessStatus !== 'enabled') throw new AppError('MARKET_BANNED', '市场功能已被限制。', 403);
}
async function entriesFor(order: Order, conn: any, materialize = false): Promise<Entry[]> {
  const rows: Entry[] = await conn.select().from(schema.barterOrderEntries).where(eq(schema.barterOrderEntries.orderId, order.id)).orderBy(asc(schema.barterOrderEntries.position), asc(schema.barterOrderEntries.fishId));
  if (rows.length) return rows;
  const remaining = statusOf(order) === 'filled' ? 0 : order.quantity;
  const legacy = [
    { orderId: order.id, side: 'request', fishId: order.wantFishId, position: 0, initialQuantity: order.quantity, remainingQuantity: remaining, titanValues: [] },
    { orderId: order.id, side: 'offer', fishId: order.giveFishId, position: 0, initialQuantity: order.quantity, remainingQuantity: remaining, titanValues: [] },
  ];
  if (materialize) await conn.insert(schema.barterOrderEntries).values(legacy);
  return legacy;
}
async function debit(tx: any, playerId: string, fishId: string, quantity: number, protection: Awaited<ReturnType<typeof loadFishMasteryProtection>>) {
  if (protection.isMasteryLocked(fishId)) throw new AppError('FISH_LOCKED', '该鱼受到专精锁保护，请先解除锁定。');
  const [changed] = await tx.update(schema.playerInventoryFish).set({ quantity: sql`${schema.playerInventoryFish.quantity} - ${quantity}` })
    .where(and(eq(schema.playerInventoryFish.playerId, playerId), eq(schema.playerInventoryFish.fishId, fishId), eq(schema.playerInventoryFish.isLocked, false), sql`${schema.playerInventoryFish.quantity} >= ${quantity}`)).returning();
  if (!changed) {
    const [inventory] = await tx.select().from(schema.playerInventoryFish).where(and(eq(schema.playerInventoryFish.playerId, playerId), eq(schema.playerInventoryFish.fishId, fishId)));
    if (inventory?.isLocked) throw new AppError('FISH_LOCKED', '该鱼已锁定，无法用于交换。');
    throw new AppError('INSUFFICIENT_FISH', '可提供的未锁定鱼获数量不足。');
  }
  return takeFishTitanValuesAfterDebitTx(tx, playerId, fishId, quantity);
}
async function credit(tx: any, playerId: string, fishId: string, quantity: number, titanValues: FishTitanValue[] = []) {
  if (quantity <= 0) return;
  // Exchanges and escrow returns change inventory only, never personal catch or discovery counters.
  await tx.insert(schema.playerInventoryFish).values({ playerId, fishId, quantity, totalCaught: 0 })
    .onConflictDoUpdate({ target: [schema.playerInventoryFish.playerId, schema.playerInventoryFish.fishId], set: { quantity: sql`${schema.playerInventoryFish.quantity} + ${quantity}` } });
  await addFishTitanValuesAfterCreditTx(tx, playerId, fishId, titanValues);
}
async function refund(tx: any, order: Order, entries: Entry[]) {
  for (const entry of entries.filter(entry => entry.side === 'offer' && entry.remainingQuantity > 0)) await credit(tx, order.ownerId, entry.fishId, entry.remainingQuantity, entry.titanValues);
}

let refreshExpiry: (() => void) | null = null;
export async function createBarterOrder(playerId: string, body: BarterCreation, key?: string) {
  const signature = hash(['create', body]);
  const outcome = await withPlayerLock(playerId, async tx => {
    const previous = await replay(tx, playerId, key, signature);
    if (previous) return { orderId: previous.orderId, tradeId: previous.tradeId };
    await assertMarketEnabled(tx, playerId);
    const [marketCount] = await tx.select({ count: sql<number>`count(*)::integer` }).from(schema.marketOrders).where(and(eq(schema.marketOrders.ownerId, playerId), eq(schema.marketOrders.status, 'active')));
    const [barterCount] = await tx.select({ count: sql<number>`count(*)::integer` }).from(schema.barterOffers).where(and(eq(schema.barterOffers.ownerId, playerId), eq(schema.barterOffers.status, 'active')));
    if (Number(marketCount.count) + Number(barterCount.count) >= MARKET_CONFIG.maxActiveOrdersPerPlayer) throw new AppError('ORDER_LIMIT', '在售订单数量已达上限。');
    const ids = [...body.requests, ...body.offers].map(entry => entry.fishId);
    const fish: (typeof schema.fish.$inferSelect)[] = await tx.select().from(schema.fish).where(inArray(schema.fish.id, ids));
    if (fish.length !== ids.length) throw new AppError('FISH_NOT_FOUND', '鱼种不存在。');
    const rarities = new Set(fish.map(row => row.rarity));
    if (rarities.size !== 1) throw new AppError('RARITY_MISMATCH', '需求鱼和提供鱼必须为同一稀有度，按一条换一条成交。');
    if (!['mythic', 'exotic', 'arcane'].includes(fish[0].rarity)) throw new AppError('RARITY_REQUIRED', '仅限神话、奇异、奥秘鱼进行交换。');
    const protection = await loadFishMasteryProtection(playerId, tx);
    const escrowValues = new Map<string, FishTitanValue[]>();
    for (const entry of [...body.offers].sort((a, b) => a.fishId.localeCompare(b.fishId))) escrowValues.set(entry.fishId, await debit(tx, playerId, entry.fishId, entry.quantity, protection));
    const [order] = await tx.insert(schema.barterOffers).values({ ownerId: playerId, giveFishId: body.offers[0].fishId, wantFishId: body.requests[0].fishId,
      quantity: Math.min(body.requests.reduce((sum, entry) => sum + entry.quantity, 0), body.offers.reduce((sum, entry) => sum + entry.quantity, 0)),
      expiresAt: new Date(Date.now() + MARKET_CONFIG.orderDurationSeconds * 1000),
    }).returning();
    await tx.insert(schema.barterOrderEntries).values([
      ...body.requests.map((entry, position) => ({ orderId: order.id, side: 'request', fishId: entry.fishId, position, initialQuantity: entry.quantity, remainingQuantity: entry.quantity })),
      ...body.offers.map((entry, position) => ({ orderId: order.id, side: 'offer', fishId: entry.fishId, position, initialQuantity: entry.quantity, remainingQuantity: entry.quantity, titanValues: compactFishTitanValues(escrowValues.get(entry.fishId)!) })),
    ]);
    await record(tx, playerId, key, signature, order.id);
    return { orderId: order.id, tradeId: null };
  });
  refreshExpiry?.(); return outcome;
}

export async function fillBarterOrder(playerId: string, orderId: string, pair: { requestFishId: string; offerFishId: string } | undefined, key?: string) {
  const [initial] = await db.select().from(schema.barterOffers).where(eq(schema.barterOffers.id, orderId));
  if (!initial) throw new AppError('OFFER_NOT_FOUND', '交换单不存在。', 404);
  if (initial.ownerId === playerId) throw new AppError('SELF_TRADE', '不能响应自己的交换单。');
  const signature = hash(['fill', orderId, pair ?? null]);
  const outcome = await withPlayersLock([playerId, initial.ownerId], async tx => {
    const previous = await replay(tx, playerId, key, signature);
    if (previous) return { orderId: previous.orderId, tradeId: previous.tradeId, expired: false };
    await assertMarketEnabled(tx, playerId);
    const [order]: Order[] = await tx.select().from(schema.barterOffers).where(eq(schema.barterOffers.id, orderId)).for('update');
    if (order.status !== 'active') throw new AppError('OFFER_CLOSED', '交换单已关闭，请刷新列表。', 409);
    const entries = await entriesFor(order, tx, true);
    if (order.expiresAt <= new Date()) {
      await refund(tx, order, entries);
      await tx.update(schema.barterOffers).set({ status: 'expired', cancelledAt: new Date() }).where(eq(schema.barterOffers.id, order.id));
      return { orderId: order.id, tradeId: null, expired: true };
    }
    const request = pair ? entries.find(entry => entry.side === 'request' && entry.fishId === pair.requestFishId) : entries.find(entry => entry.side === 'request' && entry.remainingQuantity > 0);
    const offer = pair ? entries.find(entry => entry.side === 'offer' && entry.fishId === pair.offerFishId) : entries.find(entry => entry.side === 'offer' && entry.remainingQuantity > 0);
    if (!request || !offer || request.remainingQuantity <= 0 || offer.remainingQuantity <= 0) throw new AppError('BARTER_PAIR_UNAVAILABLE', '所选鱼种已被换完或不属于该交换单，请刷新后重选。', 409);
    const protection = await loadFishMasteryProtection(playerId, tx);
    const paidValues = await debit(tx, playerId, request.fishId, 1, protection);
    const offeredValues = splitFishTitanValues(offer.titanValues, offer.remainingQuantity, 1);
    offer.titanValues = compactFishTitanValues(offeredValues.remaining);
    await credit(tx, order.ownerId, request.fishId, 1, paidValues);
    await credit(tx, playerId, offer.fishId, 1, offeredValues.consumed);
    for (const entry of [request, offer]) {
      entry.remainingQuantity -= 1;
      await tx.update(schema.barterOrderEntries).set({ remainingQuantity: entry.remainingQuantity, titanValues: entry.titanValues }).where(and(eq(schema.barterOrderEntries.orderId, order.id), eq(schema.barterOrderEntries.side, entry.side), eq(schema.barterOrderEntries.fishId, entry.fishId)));
    }
    if (!entries.some(entry => entry.side === 'request' && entry.remainingQuantity > 0) || !entries.some(entry => entry.side === 'offer' && entry.remainingQuantity > 0)) {
      await refund(tx, order, entries);
      await tx.update(schema.barterOffers).set({ status: 'filled', acceptedAt: new Date() }).where(eq(schema.barterOffers.id, order.id));
    }
    const [trade] = await tx.insert(schema.barterTrades).values({ offerId: order.id, giverId: order.ownerId, receiverId: playerId, giveFishId: offer.fishId, wantFishId: request.fishId, quantity: 1 }).returning();
    await record(tx, playerId, key, signature, order.id, trade.id);
    return { orderId: order.id, tradeId: trade.id, expired: false };
  });
  refreshExpiry?.();
  if (outcome.expired) throw new AppError('OFFER_EXPIRED', '交换单已过期，未成交的提供鱼已返还挂单人。', 409);
  return outcome;
}

export async function closeBarterOrder(playerId: string, orderId: string, expired = false, key?: string) {
  const signature = hash(['cancel', orderId]);
  const outcome = await withPlayerLock(playerId, async tx => {
    const previous = !expired ? await replay(tx, playerId, key, signature) : null;
    if (previous) return { orderId: previous.orderId, tradeId: null };
    const [order]: Order[] = await tx.select().from(schema.barterOffers).where(and(eq(schema.barterOffers.id, orderId), eq(schema.barterOffers.ownerId, playerId))).for('update');
    if (!order) throw new AppError('OFFER_NOT_FOUND', '交换单不存在。', 404);
    if (order.status === 'active' && (!expired || order.expiresAt <= new Date())) {
      const entries = await entriesFor(order, tx, true);
      await refund(tx, order, entries);
      await tx.update(schema.barterOffers).set({ status: expired || order.expiresAt <= new Date() ? 'expired' : 'cancelled', cancelledAt: new Date() }).where(eq(schema.barterOffers.id, order.id));
    }
    if (!expired) await record(tx, playerId, key, signature, order.id);
    return { orderId: order.id, tradeId: null };
  });
  refreshExpiry?.(); return outcome;
}

function fishPublic(fish: typeof schema.fish.$inferSelect | undefined, fishId: string) {
  return { fishId, id: fishId, name: fish?.name ?? fishId, rarity: fish?.rarity ?? 'mythic', biomeId: fish?.biomeId ?? 'b_001', sellPrice: fish?.sellPrice ?? 0, imagePath: fish?.imagePath ?? '' };
}
export async function publicBarterOrders(rows: Order[], playerId: string, conn: any = db) {
  if (!rows.length) return [];
  const orderIds = rows.map(row => row.id);
  const [entries, owners, updates]: [Entry[], (typeof schema.players.$inferSelect)[], { orderId: string; updatedAt: Date }[]] = await Promise.all([
    conn.select().from(schema.barterOrderEntries).where(inArray(schema.barterOrderEntries.orderId, orderIds)).orderBy(asc(schema.barterOrderEntries.position), asc(schema.barterOrderEntries.fishId)),
    conn.select().from(schema.players).where(inArray(schema.players.id, [...new Set(rows.map(row => row.ownerId))])),
    conn.select({ orderId: schema.barterTrades.offerId, updatedAt: sql<Date>`max(${schema.barterTrades.createdAt})` }).from(schema.barterTrades).where(inArray(schema.barterTrades.offerId, orderIds)).groupBy(schema.barterTrades.offerId),
  ]);
  const fishIds = [...new Set([...entries.map(row => row.fishId), ...rows.flatMap(row => [row.giveFishId, row.wantFishId])])];
  const fishRows: (typeof schema.fish.$inferSelect)[] = await conn.select().from(schema.fish).where(inArray(schema.fish.id, fishIds));
  const fish = new Map(fishRows.map(row => [row.id, row]));
  const ownerMap = new Map(owners.map(owner => [owner.id, owner]));
  const updatedMap = new Map(updates.map(row => [row.orderId, new Date(row.updatedAt)]));
  return rows.map(order => {
    const stored = entries.filter(entry => entry.orderId === order.id);
    const remaining = statusOf(order) === 'filled' ? 0 : order.quantity;
    const parts = stored.length ? stored : [
      { side: 'request', fishId: order.wantFishId, initialQuantity: order.quantity, remainingQuantity: remaining },
      { side: 'offer', fishId: order.giveFishId, initialQuantity: order.quantity, remainingQuantity: remaining },
    ];
    const requests = parts.filter(entry => entry.side === 'request').map(entry => ({ fish: fishPublic(fish.get(entry.fishId), entry.fishId), initialQuantity: entry.initialQuantity, remainingQuantity: entry.remainingQuantity }));
    const offers = parts.filter(entry => entry.side === 'offer').map(entry => ({ fish: fishPublic(fish.get(entry.fishId), entry.fishId), initialQuantity: entry.initialQuantity, remainingQuantity: entry.remainingQuantity }));
    const updatedAt = order.acceptedAt ?? order.cancelledAt ?? updatedMap.get(order.id) ?? order.createdAt;
    return { id: order.id, ownerId: order.ownerId, ownerNickname: ownerMap.get(order.ownerId)?.nickname ?? '未知钓手', isOwnOrder: order.ownerId === playerId,
      rarity: offers[0]?.fish.rarity ?? requests[0]?.fish.rarity ?? 'mythic', status: statusOf(order), requests, offers,
      completionReason: requests.every(entry => entry.remainingQuantity === 0) ? 'requests_fulfilled' : offers.every(entry => entry.remainingQuantity === 0) ? 'offers_exhausted' : null,
      giveFishId: order.giveFishId, wantFishId: order.wantFishId, quantity: order.quantity,
      createdAt: order.createdAt.toISOString(), updatedAt: updatedAt.toISOString(), expiresAt: order.expiresAt.toISOString(),
    };
  });
}

export async function publicBarterTrades(rows: Trade[], playerId: string, conn: any = db) {
  if (!rows.length) return [];
  const ids = [...new Set(rows.flatMap(row => [row.giveFishId, row.wantFishId]))];
  const fish: (typeof schema.fish.$inferSelect)[] = await conn.select().from(schema.fish).where(inArray(schema.fish.id, ids));
  const byId = new Map(fish.map(row => [row.id, row]));
  return rows.map(row => ({ id: row.id, orderId: row.offerId, role: row.receiverId === playerId ? 'fulfiller' : 'owner', requestedFish: fishPublic(byId.get(row.wantFishId), row.wantFishId), offeredFish: fishPublic(byId.get(row.giveFishId), row.giveFishId),
    quantity: row.quantity, giveFishId: row.giveFishId, wantFishId: row.wantFishId, createdAt: row.createdAt.toISOString() }));
}
export async function barterMutationResult(outcome: { orderId: string; tradeId?: string | null }, playerId: string) {
  const [rows, trades] = await Promise.all([
    db.select().from(schema.barterOffers).where(eq(schema.barterOffers.id, outcome.orderId)),
    outcome.tradeId ? db.select().from(schema.barterTrades).where(eq(schema.barterTrades.id, outcome.tradeId)) : Promise.resolve([]),
  ]);
  return { success: true, order: (await publicBarterOrders(rows, playerId))[0], trade: (await publicBarterTrades(trades, playerId))[0] ?? null, serverTime: new Date().toISOString() };
}

async function missingMasteryFish(playerId: string, conn: any = db): Promise<Set<string>> {
  const [targets, progress, inventory]: [(typeof schema.masteryTargets.$inferSelect)[], (typeof schema.playerMasteryProgress.$inferSelect)[], (typeof schema.playerInventoryFish.$inferSelect)[]] = await Promise.all([
    loadPlayerMasteryTargets(playerId, conn),
    conn.select().from(schema.playerMasteryProgress).where(eq(schema.playerMasteryProgress.playerId, playerId)),
    conn.select().from(schema.playerInventoryFish).where(eq(schema.playerInventoryFish.playerId, playerId)),
  ]);
  const progressMap = new Map(progress.map(row => [row.targetId, row]));
  const inventoryMap = new Map(inventory.map(row => [row.fishId, row.quantity]));
  const grouped = new Map<string, (typeof targets)>();
  for (const target of targets) {
    const key = `${target.biomeId}:${target.rarity}`;
    const group = grouped.get(key) ?? []; group.push(target); grouped.set(key, group);
  }
  const completed = new Map([...grouped].map(([key, group]) => [key, group.filter(target => (progressMap.get(target.id)?.completedLevel ?? 0) >= 1).length]));
  const biomeLevels = new Map([...new Set(targets.map(target => target.biomeId))].map(biomeId => [biomeId, Math.min(...RARITY_ORDER.map(rarity => completed.get(`${biomeId}:${rarity}`) ?? 0))]));
  const missing = new Set<string>();
  for (const [key, group] of grouped) {
    const target = group.find(target => (progressMap.get(target.id)?.completedLevel ?? 0) < 1);
    if (!target || (completed.get(key) ?? 0) >= (biomeLevels.get(target.biomeId) ?? 0) + 3) continue;
    if (target.requiredQuantity - (progressMap.get(target.id)?.contributedQuantity ?? 0) - (inventoryMap.get(target.fishId) ?? 0) > 0) missing.add(target.fishId);
  }
  return missing;
}
function matchingEntry(side: 'request' | 'offer', predicate: (fishId: SQL) => SQL) {
  const legacyFish = side === 'request' ? schema.barterOffers.wantFishId : schema.barterOffers.giveFishId;
  return sql`(exists (select 1 from barter_order_entries e where e.order_id=${schema.barterOffers.id} and e.side=${side} and e.remaining_quantity>0 and ${predicate(sql`e.fish_id`)})
    or (not exists (select 1 from barter_order_entries e where e.order_id=${schema.barterOffers.id}) and ${schema.barterOffers.quantity}>0 and ${predicate(sql`${legacyFish}`)}))`;
}
export async function listBarterOrders(playerId: string, query: { cursor?: string; limit: number; canFulfill: boolean; offersMastery: boolean; rarity?: string; targetFishId?: string }) {
  const conditions: SQL[] = [eq(schema.barterOffers.status, 'active'), ne(schema.barterOffers.ownerId, playerId), gt(schema.barterOffers.expiresAt, new Date())];
  if (query.rarity) conditions.push(matchingEntry('offer', fishId => sql`exists(select 1 from fish f where f.id=${fishId} and f.rarity=${query.rarity})`));
  if (query.targetFishId) conditions.push(matchingEntry('offer', fishId => sql`${fishId}=${query.targetFishId}`));
  if (query.canFulfill) {
    const protection = await loadFishMasteryProtection(playerId);
    const locked = [...protection.activeMasteryFishIds].filter(id => protection.isMasteryLocked(id));
    conditions.push(matchingEntry('request', fishId => sql`exists(select 1 from player_inventory_fish i where i.player_id=${playerId} and i.fish_id=${fishId} and i.quantity>0 and not i.is_locked ${locked.length ? sql`and i.fish_id not in (${sql.join(locked.map(id => sql`${id}`), sql`, `)})` : sql``})`));
  }
  if (query.offersMastery) {
    const targets = [...await missingMasteryFish(playerId)];
    if (!targets.length) return { orders: [], items: [], nextCursor: null, serverTime: new Date().toISOString() };
    conditions.push(matchingEntry('offer', fishId => sql`${fishId} in (${sql.join(targets.map(id => sql`${id}`), sql`, `)})`));
  }
  const offset = parseOffsetCursor(query.cursor);
  const raw = await db.select().from(schema.barterOffers).where(and(...conditions)).orderBy(desc(schema.barterOffers.createdAt), asc(schema.barterOffers.id)).limit(query.limit + 1).offset(offset);
  const { items, nextCursor } = finalizePage(raw, offset, query.limit);
  const orders = await publicBarterOrders(items, playerId);
  return { orders, items: orders, nextCursor, serverTime: new Date().toISOString() };
}
export async function listOwnBarterOrders(playerId: string, query: { cursor?: string; limit: number; status: string }) {
  const conditions = [eq(schema.barterOffers.ownerId, playerId)];
  if (query.status === 'closed') conditions.push(ne(schema.barterOffers.status, 'active'));
  else if (query.status === 'filled') conditions.push(or(eq(schema.barterOffers.status, 'filled'), eq(schema.barterOffers.status, 'accepted'))!);
  else conditions.push(eq(schema.barterOffers.status, query.status));
  const offset = parseOffsetCursor(query.cursor);
  const raw = await db.select().from(schema.barterOffers).where(and(...conditions)).orderBy(desc(schema.barterOffers.createdAt), asc(schema.barterOffers.id)).limit(query.limit + 1).offset(offset);
  const { items, nextCursor } = finalizePage(raw, offset, query.limit), orders = await publicBarterOrders(items, playerId);
  return { orders, items: orders, nextCursor, serverTime: new Date().toISOString() };
}
export async function listBarterTrades(playerId: string, query: { cursor?: string; limit: number }) {
  const offset = parseOffsetCursor(query.cursor);
  const raw = await db.select().from(schema.barterTrades).where(or(eq(schema.barterTrades.giverId, playerId), eq(schema.barterTrades.receiverId, playerId))).orderBy(desc(schema.barterTrades.createdAt), asc(schema.barterTrades.id)).limit(query.limit + 1).offset(offset);
  const { items, nextCursor } = finalizePage(raw, offset, query.limit), trades = await publicBarterTrades(items, playerId);
  return { trades, items: trades, nextCursor, serverTime: new Date().toISOString() };
}
export async function expireBarterOrders(limit = 100) {
  const rows = await db.select().from(schema.barterOffers).where(and(eq(schema.barterOffers.status, 'active'), lt(schema.barterOffers.expiresAt, new Date()))).orderBy(asc(schema.barterOffers.expiresAt)).limit(limit);
  for (const row of rows) await closeBarterOrder(row.ownerId, row.id, true);
  return rows.length;
}
export function startBarterExpiryScheduler() {
  let stopped = false, busy = false, rerun = false, timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    if (stopped) return;
    if (busy) { rerun = true; return; }
    busy = true;
    void (async () => {
      if (timer) clearTimeout(timer);
      await expireBarterOrders();
      const [next] = await db.select().from(schema.barterOffers).where(eq(schema.barterOffers.status, 'active')).orderBy(asc(schema.barterOffers.expiresAt)).limit(1);
      if (!stopped && next) { timer = setTimeout(refresh, Math.min(2147483647, Math.max(100, next.expiresAt.getTime() - Date.now() + 100))); timer.unref(); }
    })().catch(error => {
      console.error('[barter] expiry processing failed', error);
      if (!stopped) { timer = setTimeout(refresh, 60000); timer.unref(); }
    }).finally(() => { busy = false; if (rerun && !stopped) { rerun = false; queueMicrotask(refresh); } });
  };
  refreshExpiry = refresh; refresh();
  return () => { stopped = true; if (timer) clearTimeout(timer); if (refreshExpiry === refresh) refreshExpiry = null; };
}
