import { describe, it, expect, vi } from 'vitest';
import {
  QueueReads,
  loadQueue,
  matches,
  recentIds,
  repeatBasket,
  repeatLine,
  paymentTotals,
} from './mobile';
import { exchangeReads, mergeInbox, readEntries } from './inbox';
import { buildLine } from './policy';
describe('Shift tools', () => {
  it('shares queue fetches only inside the same permission context and refresh generation', async () => {
    const q = new QueueReads();
    const load = vi.fn().mockResolvedValue([]);
    await Promise.all([q.get('a1', '/x', load), q.get('a1', '/x', load)]);
    await q.get('b1', '/x', load);
    await q.get('a2', '/x', load);
    q.clear();
    await q.get('a2', '/x', load);
    expect(load).toHaveBeenCalledTimes(4);
  });
  it('recovers after a failed read without caching the error', async () => {
    const q = new QueueReads();
    const load = vi.fn().mockRejectedValueOnce(Error('retry')).mockResolvedValueOnce([1]);
    await expect(q.get('a', '/x', load)).rejects.toThrow();
    expect(await q.get('a', '/x', load)).toEqual([1]);
  });
  it('aggregates unique payments and keeps currencies separate', async () => {
    const a = { id: 'a', dueMinor: 150000, currency: 'NGN' };
    const b = { id: 'b', dueMinor: 2000, currency: 'USD' };
    const load = vi
      .fn()
      .mockResolvedValueOnce({ orders: [a], nextCursor: 'a' })
      .mockResolvedValueOnce({ orders: [a, b], nextCursor: null });
    const r = await loadQueue('/o/manual-payments', load);
    expect(load).toHaveBeenLastCalledWith('/o/manual-payments?view=mobile&after=a');
    expect(r.total).toBe(2);
    expect(paymentTotals(r.orders)).toEqual([
      ['NGN', 150000],
      ['USD', 2000],
    ]);
  });
  it('guards against repeated cursors and labels bounded legacy API results', async () => {
    await expect(
      loadQueue('/o/manual-payments', async () => ({ orders: [], nextCursor: 'a' })),
    ).rejects.toThrow();
    expect((await loadQueue('/o/manual-payments', async () => Array(50).fill({}))).limited).toBe(
      true,
    );
  });
  it('finds tickets by destination and menu name but not private object keys', () => {
    const row = {
      number: 'ORD-1',
      table: { label: '04' },
      items: [{ menuItemSnapshot: { name: 'Pepper soup' } }],
      token: 'hidden',
    };
    expect(matches(row, 'Table 04')).toBe(true);
    expect(matches(row, 'SOUP')).toBe(true);
    expect(matches(row, 'hidden')).toBe(false);
  });
  it('deduplicates and bounds recent items', () => {
    expect(recentIds(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(
      recentIds(
        Array.from({ length: 50 }, (_, i) => String(i)),
        'x',
      ),
    ).toHaveLength(12);
  });
  it('repeats one serving only if prices, allergy flags and choices still match', () => {
    const r = {
      id: 'x',
      name: 'Rice',
      priceMinor: 3000,
      modifierGroups: [
        { id: 'm', min: 1, options: [{ id: 'a', name: 'Hot', priceDeltaMinor: 50 }] },
      ],
    };
    const l = buildLine(r, { a: 1 }, 2, '');
    expect(repeatLine(r, l)?.entry.quantity).toBe(1);
    expect(repeatBasket([r], [l])?.[0]?.entry.quantity).toBe(2);
    expect(repeatBasket([r], [l, buildLine(r, { a: 1 }, 1, 'allergy')])).toBeUndefined();
    expect(repeatBasket([{ ...r, priceMinor: 4500 }], [l])).toBeUndefined();
    for (const v of [
      { priceMinor: 4500 },
      { allergenTags: ['egg'] },
      { available: false },
      { modifierGroups: [] },
      { id: 'y' },
    ])
      expect(repeatLine({ ...r, ...v }, l)).toBeUndefined();
  });
  it('exchanges reads in bounded batches without applying other queues or unknown ids', async () => {
    const rows = Array.from({ length: 202 }, (_, i) => ({
      id: String(i),
      number: String(i),
      status: 'placed',
    }));
    const entries = readEntries(mergeInbox([], 'placed', rows, 1).entries);
    const sync = vi.fn().mockImplementation(async (p) => ({ read: [...p.read, 'elsewhere'] }));
    const ids = await exchangeReads(entries, 'placed', sync);
    expect(ids.size).toBe(202);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.calls[0]![0].ids.length).toBe(200);
    expect(ids.has('ready:0')).toBe(false);
  });
});

import { routeLabel } from './mobile';
it('keeps sorting placeholders off runner tickets', () => {
  const pickup = {
    routeRank: 1,
    routeGroup: '99999-:unassigned',
    recommendedForCurrentRunner: true,
  };
  expect(routeLabel(pickup)).toBe('Suggested stop 1 · Recommended for you');
  expect(routeLabel({ routeRank: 2, room: { floor: '3', section: 'East' } })).toBe(
    'Suggested stop 2 · Floor 3 · East',
  );
  expect(routeLabel({ routeRank: 3, table: { section: 'Pool' } })).toBe('Suggested stop 3 · Pool');
});
