import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { api } from '../lib/api.js';
import { offlineDay } from './offline-day.js';
import {
  candidates,
  minor,
  dayAt,
  openShift,
  recordPayment,
  shifts,
  totals,
  reconcile,
  closeShift,
  batch,
} from './offline-ledger.js';
const memory = vi.hoisted(() => new Map<string, string>());
vi.mock('./bridge.js', () => ({
  pos: { keys: (prefix: string) => [...memory.keys()].filter((k) => k.startsWith(prefix)) },
  deskSetting: () => '',
  vault: {
    getItem: (k: string) => memory.get(k),
    setItem: (k: string, v: string) => memory.set(k, v),
  },
}));
vi.mock('../lib/api.js', () => ({ api: vi.fn(), ApiError: class extends Error {} }));
vi.mock('../lib/order-outbox.js', () => ({ read: () => [] }));
const zone = 'Africa/Lagos';
const snapshotKey = 'hotelqr.catalogue.u.finance.bar';
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  memory.clear();
  memory.set(
    snapshotKey,
    JSON.stringify({
      date: dayAt(Date.now(), zone),
      zone,
      at: Date.now(),
      day: 'd',
      shift: null,
      methods: ['cash_on_delivery', 'manual_pos', 'manual_transfer'],
      orders: ['cash_on_delivery', 'manual_pos', 'manual_transfer', 'manual_pos'].map(
        (method, i) => ({
          order: 'id' + i,
          method,
          number: 'B' + i,
          location: 'T1',
          revision: 1,
          amount: 1010,
        }),
      ),
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('handles kobo exactly and checks the local calendar boundary', () => {
  expect(minor('1000.01')).toBe(100001);
  for (const input of ['', '1e3', '-1', '3.123', '99999999']) expect(() => minor(input)).toThrow();
  expect(dayAt(Date.parse('2026-12-20T23:01Z'), zone)).toBe('2026-12-21');
});
it('prevents duplicate cash and short tender, recovers and freezes a counted till', () => {
  const s = openShift('u', 'bar', '100');
  expect(() => openShift('u', 'bar', '0')).toThrow();
  const bill = candidates('u', 'bar')[0]!;
  expect(() => recordPayment('u', s.id, bill, '10')).toThrow();
  recordPayment('u', s.id, bill, '15');
  expect(() => recordPayment('u', s.id, bill, '15')).toThrow();
  closeShift('u', s.id, '110.05');
  const closed = shifts('u')[0]!;
  expect(totals(closed)).toMatchObject({ cash: 1010, expected: 11010, variance: -5 });
  expect(shifts('other')).toHaveLength(0);
  expect(() => recordPayment('u', s.id, candidates('u', 'bar')[0]!, 'REF1')).toThrow();
  expect(batch(closed).entries[0]).not.toHaveProperty('location');
});
it('keeps unverified references out of net and only posts with checks and variance reason', async () => {
  const s = openShift('u', 'bar', '0');
  const [, pos, transfer, extra] = candidates('u', 'bar');
  const a = recordPayment('u', s.id, pos!, 'REF1');
  const b = recordPayment('u', s.id, transfer!, 'REF2');
  expect(() => recordPayment('u', s.id, extra!, 'ref1')).toThrow();
  closeShift('u', s.id, '1');
  const report = () =>
    offlineDay({ id: 'u' } as never, { id: 'bar' } as never, s.date, zone, shifts('u'));
  expect(report().totals.net).toBe(0);
  expect(report().offline!.pending).toBe(2020);
  const f = new FormData();
  f.set('checked', 'on');
  await expect(reconcile('u', s.id, f)).rejects.toThrow(/difference/);
  f.set('variance', 'Cash over');
  f.set(a.id, 'WRONG');
  f.set(b.id, 'REF2');
  await expect(reconcile('u', s.id, f)).rejects.toThrow(/Match/);
  expect(api).not.toHaveBeenCalled();
  f.set('reject-' + a.id, 'on');
  f.set('reason-' + a.id, 'No credit');
  vi.mocked(api)
    .mockResolvedValueOnce({ result: null })
    .mockResolvedValueOnce({
      shiftId: 't',
      posted: [{ id: b.id, number: 'B2' }],
      rejected: [{ id: a.id, reason: 'No credit' }],
    });
  await reconcile('u', s.id, f);
  expect(report().totals).toMatchObject({ net: 1010, terminal: 0, transfer: 1010 });
  expect(report().offline).toEqual({ pending: 0, rejected: 1010 });
});
it('requires a fresh snapshot and open business day', () => {
  memory.delete(snapshotKey);
  expect(() => openShift('u', 'bar', '0')).toThrow();
  expect(candidates('u', 'bar')).toEqual([]);
});
it('allows blank POS and transfer references and requires individual verification on reconnect', async () => {
  const s = openShift('u', 'bar', '0');
  const [, pos, transfer] = candidates('u', 'bar');
  const a = recordPayment('u', s.id, pos!, '');
  const b = recordPayment('u', s.id, transfer!, '   ');
  expect(a.reference).toMatch(/^HQR-OFFLINE-/);
  expect(b.reference).not.toBe(a.reference);
  closeShift('u', s.id, '0');
  const f = new FormData();
  f.set('checked', 'on');
  f.set('verified-' + a.id, 'on');
  await expect(reconcile('u', s.id, f)).rejects.toThrow(/Verify each/);
  expect(api).not.toHaveBeenCalled();
  f.set('verified-' + b.id, 'on');
  vi.mocked(api)
    .mockResolvedValueOnce({ result: null })
    .mockResolvedValueOnce({ posted: [a, b], rejected: [] });
  await reconcile('u', s.id, f);
  const body = JSON.parse(String(vi.mocked(api).mock.calls[1]![1]!.body));
  expect(body.checks).toEqual([a, b].map(({ id, reference }) => ({ id, reference, reject: null })));
});
