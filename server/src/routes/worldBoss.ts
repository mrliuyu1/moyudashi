import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';
import { requireAuth } from '../services/auth.js';
import { AppError } from '../util/errors.js';
import { loadPlayerContext } from '../services/playerState.js';
import { hiddenBotPlayerIds } from '../services/botVisibility.js';
import { BOSS_COLLECTIONS, COLLECTIBLE_BY_ID } from '../config/worldBossCollections.js';
import { lockPlayersTx, withPlayerLock } from '../services/playerLock.js';
import { ensureWorldBossTitles } from '../services/worldBossTitles.js';

const ATTACK_COST_GOLD = 5000;
const ATTACK_COOLDOWN_MS = 30_000;
const WORLD_BOSS_PERIOD_MS = 3 * 3600_000;
const CHINA_TZ_OFFSET_MS = 8 * 3600_000;
const PREPARE_DURATION_MS = 5 * 60_000;
const BATTLE_DURATION_MS = 20 * 60_000;
const DISPLAY_AFTER_END_MS = 5 * 60_000;
const AUTO_ATTACK_INTERVAL_MS = 3_000;

type StatKey = 'strength' | 'intelligence' | 'luck' | 'endurance';

const BOSS_ROSTER: Array<{
  id: string;
  name: string;
  epithet: string;
  description: string;
  imagePath: string;
  weaknessStat: StatKey;
  defenseStat: StatKey;
  maxHealth: number;
}> = [
  {
    id: 'junhai',
    name: '潮渊吞舟兽',
    epithet: '潮渊巨影',
    description: '从深渊暗流浮上的古老巨兽，正沿着沉钟古港的潮汐逼近水面。',
    imagePath: '/world-boss/bosses/junhai.webp',
    weaknessStat: 'strength',
    defenseStat: 'endurance',
    maxHealth: 50_000_000,
  },
  {
    id: 'miguang',
    name: '迷光水母王',
    epithet: '星海幻影',
    description: '散发出致幻星辉的深海灵体，只有敏锐的智慧能识破其核心。',
    imagePath: '/world-boss/bosses/miguang.webp',
    weaknessStat: 'intelligence',
    defenseStat: 'strength',
    maxHealth: 50_000_000,
  },
  {
    id: 'sereia',
    name: '塞壬潮歌者',
    epithet: '雾海妖灵',
    description: '以诡谲潮音扰乱钓线的海妖，凭运气可抓住其破绽。',
    imagePath: '/world-boss/bosses/sereia.webp',
    weaknessStat: 'luck',
    defenseStat: 'intelligence',
    maxHealth: 50_000_000,
  },
  {
    id: 'wumo',
    name: '无末玄龟',
    epithet: '磐石古灵',
    description: '身覆万载玄岩的远古海龟，唯有持久的耐力方能撼动其甲壳。',
    imagePath: '/world-boss/bosses/wumo.webp',
    weaknessStat: 'endurance',
    defenseStat: 'luck',
    maxHealth: 50_000_000,
  },
];

interface ParticipantState {
  selectedStat: StatKey;
  statValue: number;
  damage: number;
  recentDamage: number;
  lastTickMs: number;
  rewarded: boolean;
  goldReward?: number;
  fragmentReward?: number;
}

interface StoredWorldBossSession {
  id: string;
  slotIndex: number;
  bossIndex: number;
  status: 'preparing' | 'active' | 'defeated' | 'escaped' | 'canceled';
  maxHealth: number;
  currentHealth: number;
  prepareAt: string;
  battleAt: string;
  escapeAt: string;
  endedAt: string | null;
  participants: Record<string, ParticipantState>;
  collectibleDrop?: { itemId: string; winnerId: string } | null;
}

async function loadItemCounts(playerId: string, connection: any = db): Promise<Record<string, number>> {
  const row = (await connection.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, `player-items:${playerId}`)))[0];
  return row?.value && typeof row.value === 'object' ? (row.value as Record<string, number>) : {};
}

async function addItemCount(tx: any, playerId: string, itemId: string, qty: number): Promise<void> {
  await tx.insert(schema.globalSettings).values({ key: `player-items:${playerId}`, value: { [itemId]: qty } })
    .onConflictDoUpdate({ target: schema.globalSettings.key, set: {
      value: sql`jsonb_set(${schema.globalSettings.value}, ARRAY[${itemId}]::text[], to_jsonb(coalesce((${schema.globalSettings.value}->>${itemId})::bigint, 0) + ${qty}::bigint), true)`,
      updatedAt: new Date(),
    } });
}

async function loadRegisteredCollectibles(playerId: string, connection: any = db): Promise<string[]> {
  const row = (await connection.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, `wb-registered:${playerId}`)))[0];
  return Array.isArray(row?.value) ? (row!.value as string[]) : [];
}

function currentSlotInfo(nowMs = Date.now()) {
  const slotIndex = Math.floor((nowMs + CHINA_TZ_OFFSET_MS) / WORLD_BOSS_PERIOD_MS);
  return worldBossSlotInfo(slotIndex);
}

function worldBossSlotInfo(slotIndex: number) {
  const prepareAtMs = slotIndex * WORLD_BOSS_PERIOD_MS - CHINA_TZ_OFFSET_MS;
  const battleAtMs = prepareAtMs + PREPARE_DURATION_MS;
  const escapeAtMs = battleAtMs + BATTLE_DURATION_MS;
  const hideAtMs = escapeAtMs + DISPLAY_AFTER_END_MS;
  const nextPrepareAtMs = (slotIndex + 1) * WORLD_BOSS_PERIOD_MS - CHINA_TZ_OFFSET_MS;
  return { slotIndex, prepareAtMs, battleAtMs, escapeAtMs, hideAtMs, nextPrepareAtMs };
}

function nextWorldBossPrepareAt(nowMs = Date.now()): string {
  const { nextPrepareAtMs } = currentSlotInfo(nowMs);
  return new Date(nextPrepareAtMs).toISOString();
}

function sessionKey(slotIndex: number) {
  return `wb-session:${slotIndex}`;
}

async function lockWorldBossSessionTx(tx: any, slotIndex: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(842103, ${slotIndex}::integer)`);
}

async function loadOrCreateSession(nowMs = Date.now(), connection?: any): Promise<{ session: StoredWorldBossSession | null; nextPrepareAt: string }> {
  const info = currentSlotInfo(nowMs);
  const nextPrepareAt = new Date(info.nextPrepareAtMs).toISOString();
  if (nowMs < info.prepareAtMs || nowMs >= info.hideAtMs) {
    return { session: null, nextPrepareAt };
  }
  const advance = async (tx: any) => {
    await lockWorldBossSessionTx(tx, info.slotIndex);
    return { session: await advanceWorldBossSessionTx(tx, info.slotIndex, nowMs, true), nextPrepareAt };
  };
  return connection ? advance(connection) : db.transaction(advance);
}

async function advanceWorldBossSessionTx(tx: any, slotIndex: number, nowMs: number, allowCreate = false): Promise<StoredWorldBossSession | null> {
  const info = worldBossSlotInfo(slotIndex);
  const key = sessionKey(slotIndex);
  const row = (await tx.select().from(schema.globalSettings).where(eq(schema.globalSettings.key, key)))[0];
  if (!row && !allowCreate) return null;
  const bossIndex = Math.abs(info.slotIndex) % BOSS_ROSTER.length;
  const boss = BOSS_ROSTER[bossIndex]!;

  let state: StoredWorldBossSession = row?.value && typeof row.value === 'object'
    ? (row.value as StoredWorldBossSession)
    : {
        id: `wb-${info.slotIndex}`,
        slotIndex: info.slotIndex,
        bossIndex,
        status: nowMs < info.battleAtMs ? 'preparing' : 'active',
        maxHealth: boss.maxHealth,
        currentHealth: boss.maxHealth,
        prepareAt: new Date(info.prepareAtMs).toISOString(),
        battleAt: new Date(info.battleAtMs).toISOString(),
        escapeAt: new Date(info.escapeAtMs).toISOString(),
        endedAt: null,
        participants: {},
      };

  let dirty = !row;

  // Advance status and simulate 3-second auto-attack ticks
  if (state.status === 'preparing' && nowMs >= info.battleAtMs) {
    state.status = 'active';
    dirty = true;
  }

  if (state.status === 'active') {
    const effectiveNow = Math.min(nowMs, info.escapeAtMs);
    for (const [, p] of Object.entries(state.participants)) {
      const startTick = Math.max(info.battleAtMs, p.lastTickMs || info.battleAtMs);
      const ticks = Math.floor((effectiveNow - startTick) / AUTO_ATTACK_INTERVAL_MS);
      if (ticks > 0 && state.currentHealth > 0) {
        const mult = p.selectedStat === boss.weaknessStat ? 2.0 : p.selectedStat === boss.defenseStat ? 0.5 : 1.0;
        const perTick = Math.max(100, Math.round((p.statValue * 12 + 500) * mult));
        const dealt = Math.min(state.currentHealth, perTick * ticks);
        p.damage += dealt;
        p.recentDamage = perTick;
        p.lastTickMs = startTick + ticks * AUTO_ATTACK_INTERVAL_MS;
        state.currentHealth = Math.max(0, state.currentHealth - dealt);
        dirty = true;
      }
    }

    if (state.currentHealth <= 0) {
      state.status = 'defeated';
      state.endedAt = new Date(Math.min(nowMs, info.escapeAtMs)).toISOString();
      dirty = true;
    } else if (nowMs >= info.escapeAtMs) {
      state.status = 'escaped';
      state.endedAt = new Date(info.escapeAtMs).toISOString();
      dirty = true;
    }
  }

  // Distribute rewards once when session ends
  if (state.status === 'defeated' || state.status === 'escaped') {
    const eligible = Object.entries(state.participants).filter(([, p]) => p.damage > 0);
    const entries = eligible.filter(([, p]) => !p.rewarded);
    if (entries.length > 0 || (state.status === 'defeated' && !state.collectibleDrop && eligible.length > 0)) {
      await lockPlayersTx(tx, eligible.map(([pid]) => pid));
    }
    if (entries.length > 0) {
      const avgDamage = eligible.reduce((sum, [, p]) => sum + p.damage, 0) / eligible.length;
      for (const [pid, p] of entries) {
        const ratio = Math.min(2, Math.max(0.5, p.damage / Math.max(1, avgDamage)));
        const goldReward = Math.round(250_000 * ratio);
        const fragmentReward = Math.round(15 * ratio);
        await tx.update(schema.players).set({
          gold: sql`${schema.players.gold} + ${goldReward}`,
          fragments: sql`${schema.players.fragments} + ${fragmentReward}`,
        }).where(eq(schema.players.id, pid));
        p.rewarded = true;
        p.goldReward = goldReward;
        p.fragmentReward = fragmentReward;
        dirty = true;
      }
    }
    // 击败后全服掉落 1 件遗珍：前 20% 与前十名额外权重，其他有效参与者也有机会
    if (state.status === 'defeated' && !state.collectibleDrop && eligible.length > 0) {
      const sorted = [...eligible].sort((a, b) => b[1].damage - a[1].damage);
      const topCount = Math.max(1, Math.ceil(sorted.length * 0.2));
      const weights = sorted.map(([pid, p], idx) => {
        const base = Math.max(1, Math.round(p.damage / 100_000));
        return { pid, w: base * (idx < topCount || idx < 10 ? 3 : 1) };
      });
      const totalW = weights.reduce((s, x) => s + x.w, 0);
      let roll = Math.random() * totalW;
      let winner = weights[0]!.pid;
      for (const x of weights) { roll -= x.w; if (roll <= 0) { winner = x.pid; break; } }
      const def = BOSS_COLLECTIONS.find((b) => b.id === boss.id);
      if (def) {
        const item = def.collectibles[Math.floor(Math.random() * def.collectibles.length)]!;
        await addItemCount(tx, winner, item.id, 1);
        state.collectibleDrop = { itemId: item.id, winnerId: winner };
        dirty = true;
      }
    }
  }

  if (dirty) {
    await tx.insert(schema.globalSettings).values({ key, value: state })
      .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value: state, updatedAt: new Date() } });
  }

  return state;
}

export async function settleDueWorldBossSessions(nowMs = Date.now()): Promise<number> {
  const rows = await db.select().from(schema.globalSettings).where(and(
    sql`${schema.globalSettings.key} like 'wb-session:%'`,
    sql`${schema.globalSettings.value}->>'battleAt' <= ${new Date(nowMs).toISOString()}`,
    sql`(${schema.globalSettings.value}->>'status' in ('preparing', 'active') or (
      ${schema.globalSettings.value}->>'status' in ('defeated', 'escaped') and exists (
        select 1 from jsonb_each(${schema.globalSettings.value}->'participants') participant
        where coalesce((participant.value->>'damage')::bigint, 0) > 0
          and not coalesce((participant.value->>'rewarded')::boolean, false)
      )
    ))`,
  ));
  for (const row of rows) {
    const session = row.value as StoredWorldBossSession;
    await db.transaction(async (tx) => {
      await lockWorldBossSessionTx(tx, session.slotIndex);
      await advanceWorldBossSessionTx(tx, session.slotIndex, nowMs);
    });
  }
  return rows.length;
}

async function formatWorldBossOverview(playerId: string, nowMs = Date.now()) {
  const [{ session, nextPrepareAt }, playerCtx] = await Promise.all([
    loadOrCreateSession(nowMs),
    loadPlayerContext(playerId),
  ]);
  const serverTime = new Date(nowMs).toISOString();
  if (!session) {
    return { session: null, nextPrepareAt, serverTime };
  }

  const boss = BOSS_ROSTER[session.bossIndex] ?? BOSS_ROSTER[0]!;
  // 人机功能关闭后，世界 BOSS 榜单与参与人数中不再出现人机
  const hiddenBots = await hiddenBotPlayerIds();
  const visibleParticipants = Object.entries(session.participants)
    .filter(([pid]) => pid === playerId || !hiddenBots.has(pid));
  const participantIds = visibleParticipants.map(([pid]) => pid);
  const players = participantIds.length ? await db.select().from(schema.players) : [];
  const pMap = new Map(players.map((p) => [p.id, p]));

  const sorted = visibleParticipants.sort((a, b) => b[1].damage - a[1].damage);
  const totalDamage = sorted.reduce((sum, [, p]) => sum + p.damage, 0);

  const topLeaderboard = sorted.slice(0, 10).map(([pid, p], idx) => {
    const row = pMap.get(pid);
    return {
      rank: idx + 1,
      identity: {
        publicId: row?.publicId ?? 0,
        nickname: row?.nickname ?? '匿名钓手',
        guildTag: null,
        level: row?.level ?? 1,
        avatar: { id: row?.avatarId ?? 'default', name: row?.avatarId ?? 'default', imagePath: `/api/avatars/${row?.avatarId ?? 'default'}/image`, isActive: true },
        equippedTitle: null,
        nameStyle: { mode: row?.nameStyleMode ?? 'default', colors: row?.nameStyleColors ?? [], angle: row?.nameStyleAngle ?? undefined },
      },
      damage: p.damage,
      damageShare: totalDamage > 0 ? p.damage / totalDamage : 0,
      selectedStat: p.selectedStat,
      isCurrentPlayer: pid === playerId,
      isMe: pid === playerId,
    };
  });

  const me = session.participants[playerId];
  const myRankIdx = sorted.findIndex(([pid]) => pid === playerId);
  const multiplierBasisPoints = me
    ? (me.selectedStat === boss.weaknessStat ? 20_000 : me.selectedStat === boss.defenseStat ? 5_000 : 10_000)
    : 10_000;
  return {
    session: {
      id: session.id,
      status: session.status,
      prepareAt: session.prepareAt,
      battleAt: session.battleAt,
      escapeAt: session.escapeAt,
      endedAt: session.endedAt,
      reminderAt: session.prepareAt,
      maxHealth: session.maxHealth,
      currentHealth: session.currentHealth,
      participantCount: participantIds.length,
      boss: { ...boss, ...((() => { const d = BOSS_COLLECTIONS.find((b) => b.id === boss.id); return d ? { name: d.name, epithet: d.epithet, title: d.title } : {}; })()) },
      player: {
        selectedStat: me?.selectedStat ?? null,
        multiplierBasisPoints,
        isLocked: session.status !== 'preparing' && session.status !== 'active',
        stats: {
          strength: Number(playerCtx.stats.total.strength ?? 0),
          intelligence: Number(playerCtx.stats.total.intelligence ?? 0),
          luck: Number(playerCtx.stats.total.luck ?? 0),
          endurance: Number(playerCtx.stats.total.endurance ?? 0),
        },
        damage: me?.damage ?? 0,
        damageShare: me && totalDamage > 0 ? me.damage / totalDamage : 0,
        rank: myRankIdx >= 0 ? myRankIdx + 1 : null,
        recentDamage: me?.recentDamage ?? 0,
        dropWeight: me && me.damage > 0 ? Math.max(1, Math.round(me.damage / 100_000)) : null,
        settlement: me?.rewarded ? {
          rewardStatus: 'paid',
          goldReward: me.goldReward ?? 0,
          fragmentReward: me.fragmentReward ?? 0,
          collectible: session.collectibleDrop && session.collectibleDrop.winnerId === playerId
            ? (() => { const c = COLLECTIBLE_BY_ID.get(session.collectibleDrop!.itemId)?.item; return c ? { id: c.id, name: c.name, imagePath: c.imagePath } : null; })()
            : null,
        } : null,
      },
      topLeaderboard,
      nearbyLeaderboard: [],
    },
    nextPrepareAt,
    serverTime,
  };
}

export async function joinWorldBossAsBot(
  playerId: string,
  preferredStats: Record<StatKey, number>,
  preferWeakness = true,
  nowMs = Date.now(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { session } = await loadOrCreateSession(nowMs, tx);
    if (!session || (session.status !== 'preparing' && session.status !== 'active')) {
      return false;
    }
    if (session.participants[playerId]) {
      return false;
    }
    const boss = BOSS_ROSTER[session.bossIndex] ?? BOSS_ROSTER[0]!;
    let stat: StatKey = boss.weaknessStat;
    if (!preferWeakness) {
      const ordered = (['strength', 'intelligence', 'luck', 'endurance'] as StatKey[])
        .filter((k) => k !== boss.defenseStat)
        .sort((a, b) => (preferredStats[b] ?? 0) - (preferredStats[a] ?? 0));
      stat = ordered[0] ?? boss.weaknessStat;
    }
    const statValue = Math.max(100, Number(preferredStats[stat] ?? 100));
    session.participants[playerId] = {
      selectedStat: stat,
      statValue,
      damage: 0,
      recentDamage: 0,
      lastTickMs: Math.max(Date.parse(session.battleAt), nowMs),
      rewarded: false,
    };
    await tx.insert(schema.globalSettings).values({ key: sessionKey(session.slotIndex), value: session })
      .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value: session, updatedAt: new Date() } });
    return true;
  });
}

export async function registerWorldBossRoutes(app: FastifyInstance) {
  await ensureWorldBossTitles();
  app.get('/api/events/world-boss', async (req, reply) => {
    const player = await requireAuth(req, reply);
    return formatWorldBossOverview(player.id);
  });

  app.get('/api/events/world-boss/history', async (req, reply) => {
    const player = await requireAuth(req, reply);
    const q = (req.query ?? {}) as any;
    const limit = Math.min(50, Math.max(1, Number(q.limit ?? 20)));
    const cursorSlot = q.cursor !== undefined && q.cursor !== '' && Number.isFinite(Number(q.cursor))
      ? Number(q.cursor)
      : null;

    const rows = await db.select().from(schema.globalSettings).where(sql`${schema.globalSettings.key} LIKE 'wb-session:%'`);
    const sessions = rows
      .map((row) => row.value as StoredWorldBossSession)
      .filter((s) => s && typeof s === 'object' && (s.status === 'defeated' || s.status === 'escaped' || s.status === 'canceled'))
      .filter((s) => cursorSlot === null || Number(s.slotIndex) < cursorSlot)
      .sort((a, b) => Number(b.slotIndex) - Number(a.slotIndex));

    const page = sessions.slice(0, limit);
    const hasMore = sessions.length > limit;
    const nextCursor = hasMore && page.length > 0 ? String(page[page.length - 1]!.slotIndex) : null;

    const winnerIds = [...new Set(page.map((s) => s.collectibleDrop?.winnerId).filter((x): x is string => !!x))];
    const winnerRows = winnerIds.length ? await db.select().from(schema.players).where(sql`${schema.players.id} IN (${sql.join(winnerIds.map((id) => sql`${id}`), sql`, `)})`) : [];

    const items = page.map((session) => {
      const boss = BOSS_ROSTER[session.bossIndex] ?? BOSS_ROSTER[0]!;
      const participants = session.participants ?? {};
      const sorted = Object.entries(participants).sort((a, b) => b[1].damage - a[1].damage);
      const me = participants[player.id];
      const rankIdx = sorted.findIndex(([pid]) => pid === player.id);
      return {
        sessionId: session.id,
        status: session.status,
        battleAt: session.battleAt,
        endedAt: session.endedAt,
        boss: {
          id: boss.id,
          name: BOSS_COLLECTIONS.find((b) => b.id === boss.id)?.name ?? boss.name,
          epithet: BOSS_COLLECTIONS.find((b) => b.id === boss.id)?.epithet ?? boss.epithet,
          imagePath: boss.imagePath,
        },
        selectedStat: me?.selectedStat ?? null,
        finalRank: rankIdx >= 0 && (me?.damage ?? 0) > 0 ? rankIdx + 1 : null,
        finalDamage: Number(me?.damage ?? 0),
        goldReward: Number(me?.goldReward ?? 0),
        fragmentReward: Number(me?.fragmentReward ?? 0),
        dropWeight: me && me.damage > 0 ? Math.max(1, Math.round(me.damage / 100_000)) : 0,
        collectibleDrop: session.collectibleDrop ? (() => { const c = COLLECTIBLE_BY_ID.get(session.collectibleDrop!.itemId)?.item; return c ? { id: c.id, name: c.name, imagePath: c.imagePath } : null; })() : null,
        collectibleWinner: session.collectibleDrop ? (() => {
          const w = winnerRows.find((p) => p.id === session.collectibleDrop!.winnerId);
          return w ? { publicId: w.publicId, nickname: w.nickname, level: w.level, avatar: { id: w.avatarId, name: w.avatarId, imagePath: `/api/avatars/${w.avatarId}/image`, isActive: true }, equippedTitle: null, nameStyle: { mode: 'default' } } : null;
        })() : null,
      };
    });

    return { items, nextCursor, serverTime: new Date().toISOString() };
  });

  app.get('/api/events/world-boss/collections', async (req, reply) => {
    const player = await requireAuth(req, reply);
    const [counts, registered] = await Promise.all([loadItemCounts(player.id), loadRegisteredCollectibles(player.id)]);
    const regSet = new Set(registered);
    const sets = BOSS_COLLECTIONS.map((def) => {
      const roster = BOSS_ROSTER.find((b) => b.id === def.id);
      const items = def.collectibles.map((c) => ({
        id: c.id, position: c.position, name: c.name, description: c.description, imagePath: c.imagePath,
        isRegistered: regSet.has(c.id),
        inventoryQuantity: Number(counts[c.id] ?? 0),
      }));
      return {
        boss: { id: def.id, name: def.name, epithet: def.epithet, imagePath: roster?.imagePath ?? `/world-boss/bosses/${def.id}.webp` },
        registeredCount: items.filter((i) => i.isRegistered).length,
        items,
        isTitleUnlocked: items.every((i) => i.isRegistered),
        title: def.title,
      };
    });
    return { sets, serverTime: new Date().toISOString() };
  });

  app.post('/api/events/world-boss/collections/register', async (req, reply) => {
    const player = await requireAuth(req, reply);
    const itemId = String((req.body as any)?.itemId ?? '');
    const entry = COLLECTIBLE_BY_ID.get(itemId);
    if (!entry) throw new AppError('COLLECTIBLE_NOT_FOUND', '收藏品不存在。', 404);
    const def = BOSS_COLLECTIONS.find((b) => b.id === entry.bossId)!;
    const unlockedTitleId = await withPlayerLock(player.id, async (tx) => {
      const registered = await loadRegisteredCollectibles(player.id, tx);
      if (!registered.includes(itemId)) {
        const counts = await loadItemCounts(player.id, tx);
        if (Number(counts[itemId] ?? 0) < 1) throw new AppError('COLLECTIBLE_NOT_OWNED', `尚未持有收藏品 ${entry.item.name}，无法登记。`, 409);
        registered.push(itemId);
        await addItemCount(tx, player.id, itemId, -1);
        await tx.insert(schema.globalSettings).values({ key: `wb-registered:${player.id}`, value: registered })
          .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value: registered, updatedAt: new Date() } });
      }
      if (def.collectibles.every((c) => registered.includes(c.id))) {
        await tx.insert(schema.titles).values({
          id: def.title.id, name: def.title.name, description: def.title.description, imagePath: def.title.imagePath,
          textColor: '#355A78', backgroundColor: '#EDF6FC', borderColor: '#78ACCF', borderEffect: 'wave', isInternal: false,
        }).onConflictDoUpdate({ target: schema.titles.id, set: { name: def.title.name, description: def.title.description, imagePath: def.title.imagePath } });
        return def.title.id;
      }
      return null;
    });
    const [newCounts, newReg] = await Promise.all([loadItemCounts(player.id), loadRegisteredCollectibles(player.id)]);
    const regSet = new Set(newReg);
    const sets = BOSS_COLLECTIONS.map((d) => {
      const roster = BOSS_ROSTER.find((b) => b.id === d.id);
      const items = d.collectibles.map((c) => ({
        id: c.id, position: c.position, name: c.name, description: c.description, imagePath: c.imagePath,
        isRegistered: regSet.has(c.id), inventoryQuantity: Number(newCounts[c.id] ?? 0),
      }));
      return {
        boss: { id: d.id, name: d.name, epithet: d.epithet, imagePath: roster?.imagePath ?? `/world-boss/bosses/${d.id}.webp` },
        registeredCount: items.filter((i) => i.isRegistered).length,
        items,
        isTitleUnlocked: items.every((i) => i.isRegistered),
        title: d.title,
      };
    });
    return { collections: { sets, serverTime: new Date().toISOString() }, registeredItemId: itemId, unlockedTitleId };
  });

  app.post('/api/events/world-boss/selection', async (req, reply) => {
    const player = await requireAuth(req, reply);
    const stat = z.enum(['strength', 'intelligence', 'luck', 'endurance']).parse((req.body as any)?.stat ?? 'strength');
    const nowMs = Date.now();
    const ctx = await loadPlayerContext(player.id);
    const statValue = Number(ctx.stats.total[stat] ?? 100);
    await db.transaction(async (tx) => {
      const { session } = await loadOrCreateSession(nowMs, tx);
      if (!session || (session.status !== 'preparing' && session.status !== 'active')) {
        throw new AppError('WORLD_BOSS_NOT_ACTIVE', '当前不在围猎报名或战斗阶段。');
      }
      const existing = session.participants[player.id];
      session.participants[player.id] = {
        selectedStat: stat,
        statValue,
        damage: existing?.damage ?? 0,
        recentDamage: existing?.recentDamage ?? 0,
        lastTickMs: existing?.lastTickMs ?? Math.max(Date.parse(session.battleAt), nowMs),
        rewarded: existing?.rewarded ?? false,
      };
      await tx.insert(schema.globalSettings).values({ key: sessionKey(session.slotIndex), value: session })
        .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value: session, updatedAt: new Date() } });
    });
    return { overview: await formatWorldBossOverview(player.id, nowMs) };
  });

  app.post('/api/events/world-boss/attack', async (req, reply) => {
    const player = await requireAuth(req, reply);
    const boss = (await db.select().from(schema.worldBosses).where(eq(schema.worldBosses.status, 'active')).limit(1))[0];
    if (!boss) throw new AppError('WORLD_BOSS_NOT_ACTIVE', '当前没有进行中的世界首领。');
    if (boss.endsAt < new Date()) throw new AppError('WORLD_BOSS_ENDED', '世界首领已经离开。');
    if (boss.currentHp <= 0) throw new AppError('WORLD_BOSS_DEFEATED', '世界首领已被击退。');
    if (player.gold < ATTACK_COST_GOLD) throw new AppError('INSUFFICIENT_GOLD', '金币不足。');
    const existing = (await db.select().from(schema.worldBossDamage).where(and(eq(schema.worldBossDamage.bossId, boss.id), eq(schema.worldBossDamage.playerId, player.id))))[0];
    const remaining = existing ? ATTACK_COOLDOWN_MS - (Date.now() - existing.updatedAt.getTime()) : 0;
    if (remaining > 0) throw new AppError('WORLD_BOSS_COOLDOWN', `钓组仍在整备，请 ${Math.ceil(remaining / 1000)} 秒后再试。`);

    const context = await loadPlayerContext(player.id);
    const stats = context.stats.total;
    const base = player.level * 45 + (stats.strength + stats.intelligence + stats.luck + stats.endurance) * 2.5;
    const damage = Math.max(100, Math.round(base * (0.8 + Math.random() * 0.45)));
    await db.transaction(async (tx) => {
      await tx.update(schema.players).set({ gold: sql`${schema.players.gold} - ${ATTACK_COST_GOLD}` }).where(eq(schema.players.id, player.id));
      if (existing) {
        await tx.update(schema.worldBossDamage).set({
          damage: sql`${schema.worldBossDamage.damage} + ${damage}`,
          attacks: sql`${schema.worldBossDamage.attacks} + 1`,
          updatedAt: new Date(),
        }).where(and(eq(schema.worldBossDamage.bossId, boss.id), eq(schema.worldBossDamage.playerId, player.id)));
      } else {
        await tx.insert(schema.worldBossDamage).values({ bossId: boss.id, playerId: player.id, damage, attacks: 1 });
      }
      const newHp = Math.max(0, boss.currentHp - damage);
      await tx.update(schema.worldBosses).set({
        currentHp: newHp,
        status: newHp <= 0 ? 'completed' : 'active',
      }).where(eq(schema.worldBosses.id, boss.id));
    });
    return { success: true, damage, costGold: ATTACK_COST_GOLD, remainingHp: Math.max(0, boss.currentHp - damage), defeated: boss.currentHp - damage <= 0 };
  });
}
