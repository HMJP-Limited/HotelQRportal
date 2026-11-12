import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadOwnerSetupStatus } from './owner-setup-status.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('owner deployment gate', () => {
  it('accepts a verified existing hotel and rejects malformed ownership state', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ setupAvailable: false, setupConfigured: false, hotelName: 'Hotel' }),
    });
    vi.stubGlobal('fetch', fetch);
    await expect(loadOwnerSetupStatus(new AbortController().signal)).resolves.toMatchObject({
      setupAvailable: false,
    });
    fetch.mockResolvedValue({ ok: true, json: async () => ({ hotelName: 'Hotel' }) });
    await expect(loadOwnerSetupStatus(new AbortController().signal)).rejects.toThrow();
  });

  it('aborts a stalled gateway and releases the deadline', async () => {
    vi.useFakeTimers();
    let aborted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_path, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal!.addEventListener('abort', () => {
              aborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }),
      ),
    );
    const result = expect(loadOwnerSetupStatus(new AbortController().signal)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('respects query cancellation without waiting for the deadline', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_path, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal!.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      ),
    );
    const query = new AbortController();
    const result = expect(loadOwnerSetupStatus(query.signal)).rejects.toThrow();
    query.abort();
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });
});
