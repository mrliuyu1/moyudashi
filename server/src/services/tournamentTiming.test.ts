import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTournamentStartMonitor } from './tournamentTiming.js';

describe('tournament start deadlines', () => {
  const stops: Array<() => void> = [];
  const start = (activate: () => Promise<unknown>, read: () => Promise<number | null>) => {
    const stop = startTournamentStartMonitor(activate, read);
    stops.push(stop);
    return stop;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T13:00:00Z'));
  });
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('sleeps through idle hours and wakes once per match at its deadline', async () => {
    const startedAt = Date.now();
    const first = startedAt + 10 * 3600000;
    const second = first + 5 * 3600000;
    const activate = vi.fn(async () => undefined);
    const read = vi.fn(async () => Date.now() < first ? first : Date.now() < second ? second : null);
    start(activate, read);
    await vi.advanceTimersByTimeAsync(0);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(first - startedAt - 1);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(second - first);
    expect(activate).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(9 * 3600000);
    expect(activate).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sets no periodic timer when there are no upcoming matches', async () => {
    const activate = vi.fn(async () => undefined);
    const read = vi.fn(async () => null);
    start(activate, read);
    await vi.advanceTimersByTimeAsync(24 * 3600000);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries a failed database operation after five seconds and then resumes sleeping', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const activate = vi.fn<() => Promise<unknown>>().mockRejectedValueOnce(new Error('database unavailable')).mockResolvedValue(undefined);
    const read = vi.fn(async () => Date.now() + 3600000);
    start(activate, read);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4999);
    expect(activate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000000);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it('does not repeat or overlap a slow activation', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const activate = vi.fn(() => gate);
    const read = vi.fn(async () => null);
    start(activate, read);
    await vi.advanceTimersByTimeAsync(24 * 3600000);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('cancels its pending deadline when stopped', async () => {
    const activate = vi.fn(async () => undefined);
    const read = vi.fn(async () => Date.now() + 3600000);
    const stop = start(activate, read);
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(24 * 3600000);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
