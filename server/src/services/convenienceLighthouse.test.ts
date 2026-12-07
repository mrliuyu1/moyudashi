import { describe, expect, it, vi } from 'vitest';
vi.mock('../db/client.js', () => ({ db: {} }));
import { routeAssistantEnabled } from './convenienceLighthouse.js';

const light = {
  isLit: true,
  cycleStartedAt: '2026-12-05T08:00:00.000Z',
  litUntil: '2026-12-05T09:00:00.000Z',
};
const preference = (value: boolean, updatedAt: string) => ({ value, updatedAt: new Date(updatedAt) });

describe('lighthouse route assistant activation', () => {
  it('automatically enables access without a purchase or saved preference', () => {
    expect(routeAssistantEnabled(light, false)).toBe(true);
  });
  it('starts with a new light even if the personal switch was previously off', () => {
    expect(routeAssistantEnabled(light, false, preference(false, '2026-12-05T07:00:00Z'))).toBe(true);
  });
  it('respects a manual opt-out during this lighting period', () => {
    expect(routeAssistantEnabled(light, false, preference(false, '2026-12-05T08:10:00Z'))).toBe(false);
  });
  it('keeps a manual opt-out when the same light is extended', () => {
    expect(routeAssistantEnabled({ ...light, litUntil: '2026-12-06T09:00:00Z' }, true,
      preference(false, '2026-12-05T08:10:00Z'))).toBe(false);
  });
  it('can be manually re-enabled during free access', () => {
    expect(routeAssistantEnabled(light, false, preference(true, '2026-12-05T08:15:00Z'))).toBe(true);
  });
  it('requires paid access and the personal switch after the light ends', () => {
    const dark = { ...light, isLit: false };
    expect(routeAssistantEnabled(dark, false, preference(true, '2026-12-05T08:15:00Z'))).toBe(false);
    expect(routeAssistantEnabled(dark, true, preference(true, '2026-12-05T08:15:00Z'))).toBe(true);
    expect(routeAssistantEnabled(dark, true, preference(false, '2026-12-05T08:15:00Z'))).toBe(false);
  });
});
