import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { and, desc, eq, gt, inArray, isNotNull, ne, sql } from 'drizzle-orm';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function grantPlayerBuff(
  tx: Tx,
  input: { playerId: string; source: string; buffType: string; bonusBasisPoints: number; durationSeconds: number },
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'player-buffs:' + input.playerId})::bigint)`);
  const now = new Date();
  const isPersonalShop = input.source === 'personal_shop' || input.source === 'player_shop';
  // 灯塔祝福单独叠加；同来源、同档位只延长时长，不增加叠加层数。
  const sourceCondition = input.source === 'lighthouse'
    ? eq(schema.playerBuffs.source, 'lighthouse')
    : ne(schema.playerBuffs.source, 'lighthouse');
  const rows = await tx.select().from(schema.playerBuffs).where(and(
    eq(schema.playerBuffs.playerId, input.playerId),
    eq(schema.playerBuffs.buffType, input.buffType),
    eq(schema.playerBuffs.bonusBasisPoints, input.bonusBasisPoints),
    sourceCondition,
  )).orderBy(schema.playerBuffs.endsAt);

  const remainingMs = rows.reduce((total, row) => total + Math.max(0, row.endsAt.getTime() - now.getTime()), 0);
  const endsAt = new Date(now.getTime() + remainingMs + input.durationSeconds * 1000);
  if (rows.length) {
    await tx.delete(schema.playerBuffs).where(inArray(schema.playerBuffs.id, rows.map(row => row.id)));
  }
  const hasShopRow = rows.some((row) => row.source === 'personal_shop' || row.source === 'player_shop');
  const inserted = (await tx.insert(schema.playerBuffs).values({
    playerId: input.playerId,
    source: isPersonalShop || hasShopRow ? 'personal_shop' : input.source,
    buffType: input.buffType,
    bonusBasisPoints: input.bonusBasisPoints,
    startsAt: now,
    endsAt,
  }).returning())[0];
  return inserted;
}

export async function grantGlobalBuff(
  tx: Tx,
  input: { purchaserId: string; buffType: string; bonusBasisPoints: number; durationSeconds: number },
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'global-buff-queue:' + input.buffType})::bigint)`);
  const now = new Date();
  const rows = await tx.select().from(schema.globalBuffs).where(and(
    eq(schema.globalBuffs.buffType, input.buffType),
    isNotNull(schema.globalBuffs.purchaserId),
    gt(schema.globalBuffs.endsAt, now),
  )).orderBy(desc(schema.globalBuffs.endsAt));
  // Each purchase keeps its owner and starts after the last player purchase of this effect type.
  const startsAt = new Date(Math.max(now.getTime(), rows[0]?.endsAt.getTime() ?? 0));
  const endsAt = new Date(startsAt.getTime() + input.durationSeconds * 1000);
  const inserted = (await tx.insert(schema.globalBuffs).values({
    buffType: input.buffType,
    bonusBasisPoints: input.bonusBasisPoints,
    purchaserId: input.purchaserId,
    startsAt,
    endsAt,
  }).returning())[0];
  return { ...inserted, queuePosition: rows.length + 1 };
}

export async function globalBuffPurchaserIdentities(playerIds: string[], conn: any = db) {
  const ids = [...new Set(playerIds)];
  if (!ids.length) return new Map<string, any>();
  const players: (typeof schema.players.$inferSelect)[] = await conn.select().from(schema.players).where(inArray(schema.players.id, ids));
  const avatarIds = [...new Set(players.map(player => player.avatarId))];
  const avatars: (typeof schema.avatars.$inferSelect)[] = avatarIds.length
    ? await conn.select().from(schema.avatars).where(inArray(schema.avatars.id, avatarIds))
    : [];
  const avatarMap = new Map(avatars.map(avatar => [avatar.id, avatar]));
  return new Map(players.map(player => {
    const avatar = avatarMap.get(player.avatarId);
    return [player.id, {
      publicId: player.publicId,
      nickname: player.nickname,
      guildTag: null,
      level: player.level,
      avatar: {
        id: player.avatarId,
        name: avatar?.name ?? '钓手',
        imagePath: avatar?.imagePath ?? `/api/avatars/${encodeURIComponent(player.avatarId)}/image`,
        isActive: true,
      },
      equippedTitle: null,
      nameStyle: { mode: player.nameStyleMode, colors: player.nameStyleColors ?? [], angle: player.nameStyleAngle ?? undefined },
    }];
  }));
}

export function nextGlobalBuffChangeAt(rows: { startsAt: Date; endsAt: Date }[], now: Date) {
  const times = rows.flatMap(row => [row.startsAt.getTime(), row.endsAt.getTime()]).filter(time => time > now.getTime());
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}

export function collapsePlayerBuffs<T extends { source?: string; buffType: string; bonusBasisPoints: number; endsAt: Date | null }>(rows: T[]): T[] {
  const grouped = new Map<string, T>();
  for (const row of rows) {
    const sourceGroup = row.source === 'lighthouse' || row.source === 'admin_event' || row.source === 'reincarnation_catch_up' ? row.source : 'shared';
    const key = `${sourceGroup}:${row.buffType}:${row.bonusBasisPoints}`;
    const existing = grouped.get(key);
    if (!existing || (row.endsAt?.getTime() ?? 0) > (existing.endsAt?.getTime() ?? 0)) grouped.set(key, row);
  }
  return [...grouped.values()];
}

/** Use the same effective attribute in fishing settlement and its displayed probability estimates. */
export function effectiveFishingAttribute(base: number, attribute: 'strength' | 'luck', buffs: { buffType: string; bonusBasisPoints: number }[]): number {
  const basisPoints = buffs.filter(buff => buff.buffType === attribute)
    .reduce((sum, buff) => sum + Number(buff.bonusBasisPoints ?? 0), 0);
  return Math.floor(Math.max(0, Number(base ?? 0)) * (10_000 + Math.max(0, basisPoints)) / 10_000);
}
