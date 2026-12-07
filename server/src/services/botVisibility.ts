import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { leaderboardExcludedCond } from './leaderboardExclusion.js';

// 人机账号的邮箱域，人机玩家 / 人机公会都通过它们来识别
export const BOT_EMAIL_DOMAIN = '@bot.reelax.local';
export const SYSTEM_EMAIL_DOMAIN = '@system.reelax.local';

const CONFIG_KEY = 'bot.config';
const CACHE_TTL_MS = 5_000;

let botsHidden = false;
let loadedAt = 0;
let inflight: Promise<boolean> | null = null;

/** 人机开关被写入后立即同步内存缓存，避免等待下一次轮询 */
export function setBotsHiddenCache(next: boolean): void {
  botsHidden = Boolean(next);
  loadedAt = Date.now();
}

/** 同步读取当前是否隐藏人机（由服务启动 / 机器人 tick / 后台开关维护） */
export function botsHiddenSync(): boolean {
  return botsHidden;
}

/** 从 global_settings 读取开关状态，带 5 秒缓存 */
export async function loadBotsHidden(force = false): Promise<boolean> {
  if (!force && Date.now() - loadedAt < CACHE_TTL_MS) return botsHidden;
  if (inflight) return inflight;
  inflight = (async () => {
    const row = (await db.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, CONFIG_KEY)))[0];
    const value = (row?.value ?? null) as any;
    botsHidden = value && typeof value.hidden === 'boolean' ? Boolean(value.hidden) : false;
    loadedAt = Date.now();
    return botsHidden;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** 玩家榜单 / 列表用的过滤条件：排除系统账号与榜单排除名单，人机关闭后同时排除人机账号 */
export function playersVisibleCond() {
  const base = botsHidden
    ? sql`NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = ${schema.players.accountId} AND (a.email LIKE ${'%' + SYSTEM_EMAIL_DOMAIN} OR a.email LIKE ${'%' + BOT_EMAIL_DOMAIN}))`
    : sql`NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = ${schema.players.accountId} AND a.email LIKE ${'%' + SYSTEM_EMAIL_DOMAIN})`;
  return sql`${base} AND ${leaderboardExcludedCond()}`;
}

/** 全屏播报 / 稀有渔获公告用的过滤条件：人机关闭后不再展示人机产生的播报 */
export function notificationsVisibleCond() {
  if (!botsHidden) return sql`TRUE`;
  return sql`NOT EXISTS (SELECT 1 FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ${schema.globalNotifications.playerId} AND a.email LIKE ${'%' + BOT_EMAIL_DOMAIN})`;
}

/** 公会列表用的过滤条件：人机关闭后隐藏由人机担任会长的公会 */
export function guildsVisibleCond() {
  if (!botsHidden) return sql`TRUE`;
  return sql`NOT EXISTS (SELECT 1 FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ${schema.guilds.leaderId} AND a.email LIKE ${'%' + BOT_EMAIL_DOMAIN})`;
}

// 下面两个只用于「内存中二次过滤」的场景，未隐藏时直接返回空集合，避免额外查询
const ID_CACHE_TTL_MS = 10_000;
let botPlayerIdCache: { ids: Set<string>; at: number } | null = null;
let botGuildIdCache: { ids: Set<string>; at: number } | null = null;

export async function hiddenBotPlayerIds(): Promise<Set<string>> {
  if (!await loadBotsHidden()) return new Set();
  if (botPlayerIdCache && Date.now() - botPlayerIdCache.at < ID_CACHE_TTL_MS) return botPlayerIdCache.ids;
  const rows = await db.select({ id: schema.players.id })
    .from(schema.players)
    .innerJoin(schema.accounts, eq(schema.players.accountId, schema.accounts.id))
    .where(sql`${schema.accounts.email} LIKE ${'%' + BOT_EMAIL_DOMAIN}`);
  const ids = new Set(rows.map((r) => r.id));
  botPlayerIdCache = { ids, at: Date.now() };
  return ids;
}

export async function hiddenBotGuildIds(): Promise<Set<string>> {
  if (!await loadBotsHidden()) return new Set();
  if (botGuildIdCache && Date.now() - botGuildIdCache.at < ID_CACHE_TTL_MS) return botGuildIdCache.ids;
  const rows = await db.select({ id: schema.guilds.id })
    .from(schema.guilds)
    .where(sql`EXISTS (SELECT 1 FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ${schema.guilds.leaderId} AND a.email LIKE ${'%' + BOT_EMAIL_DOMAIN})`);
  const ids = new Set(rows.map((r) => r.id));
  botGuildIdCache = { ids, at: Date.now() };
  return ids;
}

/** 开关变化时清掉 id 缓存，保证下一次请求立刻生效 */
export function resetBotVisibilityCaches(): void {
  botPlayerIdCache = null;
  botGuildIdCache = null;
}
