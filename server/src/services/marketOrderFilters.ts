import { and, asc, desc, eq, gt, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { RARITY_ORDER } from '../constants.js';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { finalizePage, parseOffsetCursor } from '../util/pagination.js';
import { gearUpgradeMultiplier, type GearStat } from './gearGeneration.js';

const rarity = z.string().refine(value => RARITY_ORDER.includes(value as any), '不支持的稀有度。');
const rarities = z.string().max(128).transform(value => value.split(',').map(value => value.trim()))
  .pipe(z.array(rarity).min(1).max(9)).refine(values => new Set(values).size === values.length, '稀有度不能重复。');
const price = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const querySchema = z.object({
  assetType: z.enum(['fish', 'gear', 'item']).default('fish'),
  side: z.enum(['buy', 'sell']).default('sell'),
  cursor: z.string().regex(/^\d{1,16}$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  fishId: z.string().min(1).max(80).optional(),
  itemId: z.string().min(1).max(80).optional(),
  biomeId: z.string().min(1).max(80).optional(),
  rarity: rarity.optional(),
  rarities: rarities.optional(),
  minPrice: price.optional(),
  maxPrice: price.optional(),
  slot: z.enum(['head', 'chest', 'legs', 'boots', 'gloves', 'ring', 'amulet', 'charm', 'magic_stone']).optional(),
  minQuality: z.coerce.number().int().min(0).max(100).optional(),
  minUpgradeLevel: z.coerce.number().int().min(0).max(10).optional(),
  stat: z.enum(['strength', 'intelligence', 'luck', 'endurance']).optional(),
  excludeOwn: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
  sort: z.enum(['price', 'createdAt', 'rarity', 'quality', 'upgradeLevel', 'strength', 'intelligence', 'luck', 'endurance']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
}).refine(query => !query.rarity || !query.rarities, '不能同时指定单个和多个稀有度。')
  .refine(query => query.minPrice === undefined || query.maxPrice === undefined || query.minPrice <= query.maxPrice, '最低价不能高于最高价。');

function rarityRank(column: typeof schema.gearItems.rarity | typeof schema.fish.rarity) {
  return sql`case ${column} ${sql.join(RARITY_ORDER.map((value, index) => sql`when ${value} then ${index}`), sql` `)} else -1 end`;
}

function effectiveStat(stat: GearStat): SQL {
  const level = sql`least(10, greatest(0, ${schema.gearItems.upgradeLevel}))`;
  const multiplier = sql`case ${level} ${sql.join(Array.from({ length: 11 }, (_, index) =>
    sql`when ${index} then ${gearUpgradeMultiplier(index)}::double precision`), sql` `)} end`;
  // Match gearStatsAtLevel: floor(base * (upgrade multiplier * limit-break multiplier)).
  return sql`floor(coalesce((${schema.gearItems.baseStats}->>${stat})::double precision, 0) *
    ((${multiplier}) * (1 + least(20, greatest(0, ${schema.gearItems.limitBreakPercent}))::double precision / 100)))`;
}

export async function filteredMarketOrders(input: unknown, playerId: string, conn: typeof db = db) {
  const query = querySchema.parse(input);
  const offset = parseOffsetCursor(query.cursor);
  const conditions: SQL[] = [
    eq(schema.marketOrders.assetType, query.assetType), eq(schema.marketOrders.side, query.side), eq(schema.marketOrders.status, 'active'),
    gt(schema.marketOrders.remainingQuantity, 0), gt(schema.marketOrders.expiresAt, new Date()),
  ];
  if (query.fishId) conditions.push(eq(schema.marketOrders.fishId, query.fishId));
  if (query.itemId) conditions.push(eq(schema.marketOrders.itemType, query.itemId));
  if (query.excludeOwn) conditions.push(sql`${schema.marketOrders.ownerId} != ${playerId}`);
  if (query.minPrice !== undefined) conditions.push(gte(schema.marketOrders.limitUnitPrice, query.minPrice));
  if (query.maxPrice !== undefined) conditions.push(lte(schema.marketOrders.limitUnitPrice, query.maxPrice));
  const selectedRarities = query.rarities ?? (query.rarity ? [query.rarity] : []);
  if (query.assetType === 'gear') {
    // A listing must still reference an existing gear item.
    conditions.push(sql`${schema.gearItems.id} is not null`);
    if (selectedRarities.length) conditions.push(inArray(schema.gearItems.rarity, selectedRarities));
    if (query.slot) conditions.push(eq(schema.gearItems.slot, query.slot));
    if (query.minQuality !== undefined) conditions.push(gte(schema.gearItems.quality, query.minQuality));
    if (query.minUpgradeLevel !== undefined) conditions.push(gte(schema.gearItems.upgradeLevel, query.minUpgradeLevel));
    if (query.stat) conditions.push(gt(effectiveStat(query.stat), 0));
  } else if (query.assetType === 'fish') {
    if (selectedRarities.length) conditions.push(inArray(schema.fish.rarity, selectedRarities));
    if (query.biomeId) conditions.push(eq(schema.fish.biomeId, query.biomeId));
  }
  const sortColumns = {
    price: schema.marketOrders.limitUnitPrice,
    createdAt: schema.marketOrders.createdAt,
    rarity: rarityRank(query.assetType === 'gear' ? schema.gearItems.rarity : schema.fish.rarity),
    quality: schema.gearItems.quality,
    upgradeLevel: schema.gearItems.upgradeLevel,
    strength: effectiveStat('strength'), intelligence: effectiveStat('intelligence'),
    luck: effectiveStat('luck'), endurance: effectiveStat('endurance'),
  };
  const sort = query.sort ?? 'price';
  const direction = query.direction ?? (sort === 'price' ? (query.side === 'buy' ? 'desc' : 'asc') : 'desc');
  const rows = await conn.select({ order: schema.marketOrders }).from(schema.marketOrders)
    .leftJoin(schema.gearItems, eq(schema.marketOrders.gearId, schema.gearItems.id))
    .leftJoin(schema.fish, eq(schema.marketOrders.fishId, schema.fish.id))
    .where(and(...conditions))
    .orderBy(direction === 'asc' ? asc(sortColumns[sort]) : desc(sortColumns[sort]), asc(schema.marketOrders.id))
    .limit(query.limit + 1).offset(offset);
  return finalizePage(rows.map(row => row.order), offset, query.limit);
}
