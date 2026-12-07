import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

/**
 * 榜单排除名单：名单内的玩家不出现在任何排行榜中（实时榜、历史快照榜、赛事榜、签到榜、献祭榜）。
 * 只影响榜单展示，不影响其游戏数据、结算与奖励。
 * 名单存放在 global_settings 的 leaderboard.excludedPublicIds，便于后台随时增减。
 */
const CONFIG_KEY = 'leaderboard.excludedPublicIds';
const CACHE_TTL_MS = 10_000;

let cachedIds: Set<string> = new Set();
let loadedAt = 0;
let inflight: Promise<Set<string>> | null = null;

async function loadExcludedPlayerIds(force = false): Promise<Set<string>> {
  if (!force && Date.now() - loadedAt < CACHE_TTL_MS) return cachedIds;
  if (inflight) return inflight;
  inflight = (async () => {
    const row = (await db.select().from(schema.globalSettings).where(sql`${schema.globalSettings.key} = ${CONFIG_KEY}`))[0];
    const value = row?.value as any;
    const publicIds: number[] = Array.isArray(value) ? value.map((v) => Number(v)).filter((v) => Number.isFinite(v)) : [];
    if (!publicIds.length) {
      cachedIds = new Set();
    } else {
      const rows = await db.select({ id: schema.players.id }).from(schema.players)
        .where(sql`${schema.players.publicId} IN (${sql.join(publicIds.map((n) => sql`${n}`), sql`, `)})`);
      cachedIds = new Set(rows.map((r) => r.id));
    }
    loadedAt = Date.now();
    return cachedIds;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** SQL 过滤条件：排除名单内玩家（用于 players 表查询） */
export function leaderboardExcludedCond() {
  return sql`NOT EXISTS (
    SELECT 1 FROM global_settings gs, jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(gs.value) = 'array' THEN gs.value ELSE '[]'::jsonb END
    ) AS ex(v)
    WHERE gs.key = ${CONFIG_KEY} AND ex.v::bigint = ${schema.players.publicId}
  )`;
}

/** 内存过滤用：名单内玩家 id 集合（带 10 秒缓存） */
export async function excludedPlayerIds(): Promise<Set<string>> {
  return loadExcludedPlayerIds();
}

/** 名单变更后立即生效 */
export function resetLeaderboardExclusionCache(): void {
  loadedAt = 0;
  cachedIds = new Set();
}
