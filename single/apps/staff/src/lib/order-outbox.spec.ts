import { it, beforeEach, afterEach, vi, expect } from 'vitest';
import { enqueueCash, syncCash } from './order-outbox.js';
import { api } from './api.js';
vi.mock('./auth.js', () => ({ currentUser: () => ({ id: 'A' }) }));
vi.mock('./api.js', () => ({ api: vi.fn(), ApiError: class extends Error {} }));
const rows = new Map<string, string>();
const entry = (method = 'cash_on_delivery', at = Date.now()) => ({
  body: { payment: { method }, requestId: 'same', outletId: 'pool' } as never,
  at,
  currency: 'NGN',
  destination: 'table 1',
});
beforeEach(() => {
  rows.clear();
  vi.stubGlobal('localStorage', {
    get length() {
      return rows.size;
    },
    key: (i: number) => [...rows.keys()][i],
    setItem: (k: string, v: string) => rows.set(k, v),
    getItem: (k: string) => rows.get(k),
  });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it('only queues cash for the signed-in user and never syncs a different user', async () => {
  expect(() => enqueueCash('A', entry('manual_pos'))).toThrow();
  expect(() => enqueueCash('B', entry())).toThrow();
  enqueueCash('A', entry());
  await syncCash('B');
  expect(api).not.toHaveBeenCalled();
});
it('holds expired orders for review', async () => {
  enqueueCash('A', entry(undefined, Date.now() - 9 * 3600000));
  await syncCash('A');
  expect(api).not.toHaveBeenCalled();
  expect([...rows.values()][0]).toContain('Expired');
});
it('explicit retry uses the same order ID after a lost response and stops after confirmation', async () => {
  const row = entry();
  enqueueCash('A', row);
  vi.mocked(api).mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ number: 'Q123' });
  await syncCash('A');
  await syncCash('A');
  expect(api).toHaveBeenCalledTimes(1);
  await syncCash('A', 'same');
  await syncCash('A', 'same');
  expect(api).toHaveBeenCalledTimes(2);
  for (const [url, options] of vi.mocked(api).mock.calls) {
    expect(url).toBe('/api/v1/staff/assisted-orders');
    expect(options).toMatchObject({
      method: 'POST',
      body: JSON.stringify(row.body),
      signal: expect.any(AbortSignal),
    });
  }
  expect([...rows.values()][0]).toContain('Q123');
});

it('keeps the original cash ticket and waits for the in-flight replay before shift upload', async () => {
  const row = entry();
  enqueueCash('A', row);
  expect(() => enqueueCash('A', row)).toThrow('already saved');
  vi.mocked(api).mockResolvedValue({ number: 'T001' });
  const first = syncCash('A');
  expect(syncCash('A')).toBe(first);
  await first;
  await syncCash('A', 'same');
  expect(api).toHaveBeenCalledTimes(1);
  expect([...rows.values()][0]).toContain('T001');
});
