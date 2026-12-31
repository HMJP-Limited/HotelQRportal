import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScopedThrottlerStorage } from './scoped-throttler-storage.js';

describe('Independent throttling windows', () => {
  let storage: ScopedThrottlerStorage;
  beforeEach(() => {
    vi.useFakeTimers();
    storage = new ScopedThrottlerStorage();
  });
  afterEach(() => {
    storage.onApplicationShutdown();
    vi.useRealTimers();
  });

  it('expires approvals even when a telemetry block ends in the same window', async () => {
    const beacon = () => storage.increment('telemetry-ip', 60_000, 120, 60_000, 'default');
    const approve = () => storage.increment('staff-mfa', 60_000, 10, 300_000, 'default');
    for (let i = 0; i < 120; i++) expect((await beacon()).isBlocked).toBe(false);
    expect((await beacon()).isBlocked).toBe(true);
    vi.advanceTimersByTime(30_000);
    for (let i = 0; i < 10; i++) expect((await approve()).isBlocked).toBe(false);
    vi.advanceTimersByTime(30_001);
    expect((await beacon()).isBlocked).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(await approve()).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('keeps the full MFA block in effect only for the blocked account', async () => {
    const approve = (key: string) => storage.increment(key, 60_000, 10, 300_000, 'default');
    for (let i = 0; i < 10; i++) expect((await approve('first')).isBlocked).toBe(false);
    expect((await approve('first')).isBlocked).toBe(true);
    vi.advanceTimersByTime(299_999);
    expect((await approve('first')).isBlocked).toBe(true);
    expect((await approve('second')).isBlocked).toBe(false);
    vi.advanceTimersByTime(2);
    expect((await approve('first')).isBlocked).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect((await approve('second')).totalHits).toBe(1);
  });
});
