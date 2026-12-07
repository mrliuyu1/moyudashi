import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import * as schema from '../db/schema.js';

const LIGHTHOUSE_KEY = 'lighthouse-lottery-state';
const PAUSE_KEY = 'lighthouse-convenience-pause';
const PRODUCTS = ['unlimited-online-fishing', 'route-assistant'];

type PauseState = { litUntil: string | null; cycleStartedAt: string | null };
export type ConvenienceLighthouse = PauseState & { isLit: boolean };
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function timestamp(value: unknown): number {
  const milliseconds = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(milliseconds) ? milliseconds : 0;
}

function lightWindow(light: any, pause: PauseState | undefined, now: Date): ConvenienceLighthouse {
  const litUntil = timestamp(light?.value?.litUntil) ? light.value.litUntil as string : null;
  return { isLit: timestamp(litUntil) > now.getTime(), litUntil, cycleStartedAt: pause?.cycleStartedAt ?? null };
}

// Apply each added free period once, including renewals while players are offline.
// Paid expiry moves past the free period; purchases during it start after the light ends.
export async function loadConvenienceLighthouse(now = new Date(), connection: typeof db | Transaction = db): Promise<ConvenienceLighthouse> {
  const rows = await connection.select().from(schema.globalSettings)
    .where(inArray(schema.globalSettings.key, [LIGHTHOUSE_KEY, PAUSE_KEY]));
  const light = rows.find((row) => row.key === LIGHTHOUSE_KEY);
  const pause = rows.find((row) => row.key === PAUSE_KEY)?.value as PauseState | undefined;
  const window = lightWindow(light, pause, now);
  if (pause && pause.litUntil === window.litUntil) return window;

  const synchronize = async (tx: Transaction): Promise<ConvenienceLighthouse> => {
    await tx.execute(sql`select pg_advisory_xact_lock(731482901)`);
    const current = await tx.select().from(schema.globalSettings)
      .where(inArray(schema.globalSettings.key, [LIGHTHOUSE_KEY, PAUSE_KEY]));
    const currentLight = current.find((row) => row.key === LIGHTHOUSE_KEY);
    const previous = current.find((row) => row.key === PAUSE_KEY)?.value as PauseState | undefined;
    const next = lightWindow(currentLight, previous, now);
    if (previous && previous.litUntil === next.litUntil) return next;

    const nowMs = now.getTime();
    const oldUntil = timestamp(previous?.litUntil);
    const newUntil = timestamp(next.litUntil);
    const changedAt = Math.min(nowMs, currentLight?.updatedAt?.getTime() ?? nowMs);
    // The first deployment preserves the paid time still remaining at installation.
    const base = previous ? Math.max(oldUntil, changedAt) : nowMs;
    const adjustment = oldUntil > nowMs && newUntil < oldUntil
      ? Math.max(nowMs, newUntil) - oldUntil
      : Math.max(0, newUntil - base);
    if (adjustment !== 0) {
      await tx.update(schema.convenienceEntitlements).set({
        endsAt: sql`${schema.convenienceEntitlements.endsAt} + ${adjustment} * interval '1 millisecond'`,
      }).where(and(
        inArray(schema.convenienceEntitlements.productId, PRODUCTS),
        eq(schema.convenienceEntitlements.isActive, true),
        gt(schema.convenienceEntitlements.endsAt, new Date(adjustment > 0 ? base : oldUntil)),
      ));
    }
    if (newUntil > base && (!previous || oldUntil <= changedAt)) {
      next.cycleStartedAt = new Date(previous ? changedAt : nowMs).toISOString();
    }
    const value: PauseState = { litUntil: next.litUntil, cycleStartedAt: next.cycleStartedAt };
    await tx.insert(schema.globalSettings).values({ key: PAUSE_KEY, value, updatedAt: now })
      .onConflictDoUpdate({ target: schema.globalSettings.key, set: { value, updatedAt: now } });
    return next;
  };
  return connection === db ? db.transaction(synchronize) : synchronize(connection as Transaction);
}

export function routeAssistantEnabled(
  lighthouse: ConvenienceLighthouse,
  paidActive: boolean,
  preference?: { value: unknown; updatedAt: Date },
): boolean {
  if (lighthouse.isLit) {
    // A manual opt-out applies to the current lighting period, including extensions.
    // A setting saved before this period does not prevent automatic activation.
    return preference?.value !== false || preference.updatedAt.getTime() < timestamp(lighthouse.cycleStartedAt);
  }
  return paidActive && preference?.value === true;
}
