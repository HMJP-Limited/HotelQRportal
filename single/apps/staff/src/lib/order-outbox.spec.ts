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
  expect(vi.mocked(api).mock.calls[0]).toEqual(vi.mocked(api).mock.calls[1]);
  expect([...rows.values()][0]).toContain('Q123');
});
