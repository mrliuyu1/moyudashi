import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { and, desc, gt, inArray, isNull, lte, or } from 'drizzle-orm';

export const WEATHER_CYCLE_MS = 2 * 60 * 60 * 1000;

type WeatherDef = typeof schema.weather.$inferSelect;

export function cycleStartTime(): Date {
  return new Date(Math.floor(Date.now() / WEATHER_CYCLE_MS) * WEATHER_CYCLE_MS);
}

export function nextCycleStart(): Date {
  return new Date((Math.floor(Date.now() / WEATHER_CYCLE_MS) + 1) * WEATHER_CYCLE_MS);
}

let weatherCache: Map<string, WeatherDef> | null = null;
let weatherCacheAt = 0;

async function loadWeather(): Promise<Map<string, WeatherDef>> {
  if (!weatherCache || Date.now() - weatherCacheAt > 60_000) {
    const rows = await db.select().from(schema.weather).orderBy(schema.weather.orderIndex);
    weatherCache = new Map(rows.map((r) => [r.id, r]));
    weatherCacheAt = Date.now();
  }
  return weatherCache;
}

const UINT32_RANGE = 2 ** 32;

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mix32(value: number): number {
  let n = value >>> 0;
  n ^= n >>> 16;
  n = Math.imul(n, 2146121005);
  n ^= n >>> 15;
  n = Math.imul(n, 2221713035);
  n ^= n >>> 16;
  return n >>> 0;
}

function firstPrngRoll(seedStr: string): number {
  const seed = hashSeed(seedStr);
  return mix32(seed ^ Math.imul(1, 2654435761)) / UINT32_RANGE;
}

function naturalWeather(defs: Map<string, WeatherDef>, biomeId: string, cycleIndex: number): WeatherDef {
  // Must match frontend Wg() / C9 / iM deterministic weather roll
  const candidates: WeatherDef[] = [];
  for (const w of defs.values()) {
    if (w.refreshWeight <= 0) continue;
    if ((w.excludedBiomeIds ?? []).includes(biomeId)) continue;
    candidates.push(w);
  }
  if (candidates.length === 0) {
    return defs.get('clear')!;
  }
  const totalWeight = candidates.reduce((s, w) => s + Math.max(0, w.refreshWeight), 0);
  let roll = firstPrngRoll(`weather:${biomeId}:${String(cycleIndex)}`) * totalWeight;
  let chosen: WeatherDef = candidates[candidates.length - 1];
  for (const w of candidates) {
    roll -= Math.max(0, w.refreshWeight);
    if (roll < 0) {
      chosen = w;
      break;
    }
  }
  return chosen;
}

type BiomeWeather = { weather: WeatherDef; startedAt: Date; endsAt: Date };

export async function getWeatherForBiomes(biomeIds: string[]): Promise<Map<string, BiomeWeather>> {
  const now = new Date();
  const nowMs = now.getTime();
  const cycleIndex = Math.floor(nowMs / WEATHER_CYCLE_MS);
  const cycle = new Date(cycleIndex * WEATHER_CYCLE_MS);
  const naturalEnd = new Date((cycleIndex + 1) * WEATHER_CYCLE_MS);
  const [defs, overrideRows, surgeRows] = await Promise.all([
    loadWeather(),
    db.select().from(schema.globalSettings).where(inArray(schema.globalSettings.key, [
      'weatherOverride:all', ...biomeIds.map(id => `weatherOverride:${id}`),
    ])),
    db.select().from(schema.arcaneSacrificeRounds).where(and(
      gt(schema.arcaneSacrificeRounds.effectEndsAt, now),
      lte(schema.arcaneSacrificeRounds.opensAt, now),
      or(isNull(schema.arcaneSacrificeRounds.completedAt), lte(schema.arcaneSacrificeRounds.completedAt, now)),
    )).orderBy(desc(schema.arcaneSacrificeRounds.effectEndsAt)).limit(1),
  ]);
  const overrides = new Map<string, BiomeWeather>();
  for (const row of overrideRows) {
    const value = row.value as { weatherId?: unknown; setAt?: unknown } | null;
    if (typeof value?.weatherId !== 'string' || !defs.has(value.weatherId)) continue;
    const expiresAt = typeof value.setAt === 'string' ? Date.parse(value.setAt) + 24 * 3600_000 : null;
    if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= nowMs)) continue;
    overrides.set(row.key, {
      weather: defs.get(value.weatherId)!,
      startedAt: typeof value.setAt === 'string' ? new Date(value.setAt) : cycle,
      endsAt: expiresAt === null ? naturalEnd : new Date(expiresAt),
    });
  }
  const surge = surgeRows[0];
  const result = new Map<string, BiomeWeather>();
  for (const biomeId of biomeIds) {
    // Explicit administrator settings retain their existing priority.
    const override = overrides.get(`weatherOverride:${biomeId}`) ?? overrides.get('weatherOverride:all');
    if (override) result.set(biomeId, override);
    else if (surge?.effectEndsAt && defs.has('arcane_surge')) result.set(biomeId, {
      weather: defs.get('arcane_surge')!,
      startedAt: surge.completedAt ?? surge.opensAt,
      endsAt: surge.effectEndsAt,
    });
    else result.set(biomeId, { weather: naturalWeather(defs, biomeId, cycleIndex), startedAt: cycle, endsAt: naturalEnd });
  }
  return result;
}

export async function getWeatherForBiome(biomeId: string): Promise<BiomeWeather> {
  return (await getWeatherForBiomes([biomeId])).get(biomeId)!;
}
