import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { AppError } from '../util/errors.js';

type ExperienceBuff = { buffType: string; bonusBasisPoints: number; source?: string; purchaserId?: string | null };
export function isEventExperienceBuff(buff: ExperienceBuff): boolean {
  return buff.buffType === 'experience' && (buff.source === 'admin_event' || buff.source === 'reincarnation_catch_up'
    || ('purchaserId' in buff && buff.purchaserId === null));
}

export function experienceBuffPartitions(buffs: ExperienceBuff[]) {
  let shopBasisPoints = 0, eventBasisPoints = 0;
  for (const buff of buffs) {
    if (buff.buffType !== 'experience') continue;
    if (isEventExperienceBuff(buff)) eventBasisPoints += buff.bonusBasisPoints;
    else shopBasisPoints += buff.bonusBasisPoints;
  }
  return { shopBasisPoints, eventBasisPoints };
}

export async function experienceEventNames(ids: string[], conn: any = db): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows: { key: string; value: unknown }[] = await conn.select().from(schema.globalSettings)
    .where(inArray(schema.globalSettings.key, ids.map(id => `experience-event:${id}`)));
  return new Map(rows.map(row => {
    const value = row.value as { name?: unknown } | null;
    return [row.key.slice('experience-event:'.length), typeof value?.name === 'string' ? value.name : '活动经验加成'];
  }));
}

export async function listExperienceEvents() {
  const now = new Date();
  const rows = await db.select().from(schema.globalBuffs).where(and(
    eq(schema.globalBuffs.buffType, 'experience'), isNull(schema.globalBuffs.purchaserId), gt(schema.globalBuffs.endsAt, now),
  )).orderBy(desc(schema.globalBuffs.startsAt));
  const names = await experienceEventNames(rows.map(row => row.id));
  const items = rows.map(row => ({
    id: row.id, name: names.get(row.id) ?? '活动经验加成',
    bonusBasisPoints: row.bonusBasisPoints, bonusPercent: row.bonusBasisPoints / 100,
    startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(),
    status: row.startsAt <= now ? 'active' : 'scheduled',
  }));
  const activeBasisPoints = items.filter(item => item.status === 'active').reduce((sum, item) => sum + item.bonusBasisPoints, 0);
  return { items, activeBasisPoints, multiplier: Math.max(0, 1 + activeBasisPoints / 10000), serverTime: now.toISOString() };
}

export async function createExperienceEvent(input: { name: string; bonusPercent: number; durationHours: number }, actor: string) {
  const startsAt = new Date();
  const endsAt = new Date(startsAt.getTime() + Math.round(input.durationHours * 3600000));
  await db.transaction(async tx => {
    const [row] = await tx.insert(schema.globalBuffs).values({
      buffType: 'experience', bonusBasisPoints: Math.round(input.bonusPercent * 100), purchaserId: null, startsAt, endsAt,
    }).returning();
    await tx.insert(schema.globalSettings).values({ key: `experience-event:${row.id}`, value: { name: input.name } });
    await tx.insert(schema.adminAuditLogs).values({
      actor, action: 'experience_event.create', targetType: 'experience_event', targetId: row.id,
      details: { ...input, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
    });
  });
  return listExperienceEvents();
}

export async function revokeExperienceEvent(id: string, actor: string) {
  await db.transaction(async tx => {
    const [row] = await tx.select().from(schema.globalBuffs).where(and(
      eq(schema.globalBuffs.id, id), eq(schema.globalBuffs.buffType, 'experience'), isNull(schema.globalBuffs.purchaserId),
    )).for('update');
    if (!row) throw new AppError('EXPERIENCE_EVENT_NOT_FOUND', '活动经验加成不存在。', 404);
    if (row.endsAt <= new Date()) return;
    await tx.update(schema.globalBuffs).set({ endsAt: new Date() }).where(eq(schema.globalBuffs.id, id));
    await tx.insert(schema.adminAuditLogs).values({ actor, action: 'experience_event.revoke', targetType: 'experience_event', targetId: id, details: {} });
  });
  return listExperienceEvents();
}
