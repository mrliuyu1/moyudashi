import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { BOSS_COLLECTIONS } from '../config/worldBossCollections.js';

export const WORLD_BOSS_TITLES = BOSS_COLLECTIONS.map((boss, index) => ({
  ...boss.title,
  isInternal: false,
  orderIndex: 5100 + index,
}));

export async function ensureWorldBossTitles() {
  await db.insert(schema.titles).values(WORLD_BOSS_TITLES).onConflictDoUpdate({
    target: schema.titles.id,
    set: {
      name: sql`excluded.name`,
      description: sql`excluded.description`,
      imagePath: sql`excluded.image_path`,
      orderIndex: sql`excluded.order_index`,
      isInternal: false,
    },
  });
}

export async function ownedWorldBossTitleIds(playerId: string): Promise<string[]> {
  const [row] = await db.select().from(schema.globalSettings)
    .where(eq(schema.globalSettings.key, `wb-registered:${playerId}`));
  const registered = new Set(Array.isArray(row?.value) ? row.value : []);
  return BOSS_COLLECTIONS.filter(boss => boss.collectibles.every(item => registered.has(item.id)))
    .map(boss => boss.title.id);
}
