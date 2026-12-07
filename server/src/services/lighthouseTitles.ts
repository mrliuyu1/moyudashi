import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

export const LIGHTHOUSE_TITLES = [
  { id: 'lighthouse_keeper', name: '守灯人', description: '灯塔祈愿限定称号。曾为协会灯塔守住一束照亮航线的光。', imagePath: '/titles/lighthouse-keeper.svg', orderIndex: 5000 },
  { id: 'mist_sea_lantern_bearer', name: '雾海提灯者', description: '灯塔祈愿限定称号。提灯穿过雾海，为后来者留下清晰航迹。', imagePath: '/titles/mist-sea-lantern-bearer.svg', orderIndex: 5001 },
  { id: 'long_night_navigator', name: '长夜领航者', description: '灯塔祈愿限定称号。在漫长夜色中辨认潮向与归途。', imagePath: '/titles/long-night-navigator.svg', orderIndex: 5002 },
  { id: 'undying_beacon', name: '不灭航标', description: '灯塔祈愿限定称号。长夜会过去，而这束航标从未熄灭。', imagePath: '/titles/undying-beacon.svg', orderIndex: 5003 },
];

export async function ensureLighthouseTitles() {
  await db.insert(schema.titles).values(LIGHTHOUSE_TITLES).onConflictDoNothing();
}

export async function ownedLighthouseTitleIds(playerId: string) {
  const [settings, draws] = await Promise.all([
    db.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, `player-lighthouse-titles:${playerId}`)),
    db.selectDistinct({ titleId: schema.lighthouseLotteryDraws.rewardId }).from(schema.lighthouseLotteryDraws).where(and(
      eq(schema.lighthouseLotteryDraws.playerId, playerId),
      eq(schema.lighthouseLotteryDraws.rewardType, 'title'),
      inArray(schema.lighthouseLotteryDraws.rewardId, LIGHTHOUSE_TITLES.map(title => title.id)),
    )),
  ]);
  const stored = Array.isArray(settings[0]?.value) ? settings[0].value : [];
  const owned = new Set([...stored, ...draws.map(draw => draw.titleId)]);
  return LIGHTHOUSE_TITLES.filter(title => owned.has(title.id)).map(title => title.id);
}
