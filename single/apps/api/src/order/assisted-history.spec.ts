import { describe, it, expect } from 'vitest';
import { calendarPeriod, historyQuery, statsQuery } from './assisted-history.js';
describe('Personal order statistics', () => {
  it.each([
    ['day', '2026-12-17', '2026-12-17', '2026-12-17'],
    ['week', '2026-12-16', '2026-12-13', '2026-12-19'],
    ['week', '2026-12-13', '2026-12-13', '2026-12-19'],
    ['week', '2026-12-19', '2026-12-13', '2026-12-19'],
    ['week', '2026-01-01', '2025-12-28', '2026-01-03'],
    ['month', '2024-02-13', '2024-02-01', '2024-02-29'],
    ['year', '2024-02-29', '2024-01-01', '2024-12-31'],
  ])('uses the entire calendar %s covering %s', (period, anchor, from, to) => {
    const range = calendarPeriod(
      statsQuery.parse({ period, anchor }),
      'Africa/Lagos',
      '2026-12-20',
    );
    expect(range).toMatchObject({ from, to });
    expect(range.start.getTime()).toBe(Date.parse(from + 'T00:00:00+01:00'));
    expect(range.end.getTime()).toBe(Date.parse(to + 'T00:00:00+01:00') + 86400000);
  });
  it('handles daylight saving and blocks user substitution or future ranges', () => {
    const r = calendarPeriod({ period: 'week' }, 'America/New_York', '2026-03-08');
    expect(r.end.getTime() - r.start.getTime()).toBe(167 * 3600000);
    expect(r.next).toBeNull();
    expect(() =>
      calendarPeriod({ period: 'day', anchor: '2026-11-18' }, 'UTC', '2026-11-17'),
    ).toThrow();
    expect(() => historyQuery.parse({ actorId: 'someone-else' })).toThrow();
    expect(() => statsQuery.parse({ userId: 'someone-else' })).toThrow();
    expect(() => historyQuery.parse({ paymentMethod: 'arbitrary' })).toThrow();
    expect(historyQuery.parse({})).toEqual({ day: 'today', page: 1 });
  });
});

it('keeps order history within the chosen hotel dates and operator scope', async () => {
  const { personalOrders } = await import('./assisted-history.js');
  let filter: unknown;
  const db = {
    $queryRaw: async () => [],
    property: { findFirstOrThrow: async () => ({ timeZone: 'Africa/Lagos' }) },
    outlet: { findMany: async () => [{ id: 'o', nameI18n: { en: 'Outlet' } }] },
    order: {
      count: () => 0,
      findMany: ({ where }: { where: unknown }) => {
        filter = where;
        return [];
      },
    },
    $transaction: async (values: unknown[]) => values,
  } as unknown as Parameters<typeof personalOrders>[0];
  const user = { id: 'operator', roles: [{ propertyId: 'p', role: 'waiter' }] } as Parameters<
    typeof personalOrders
  >[1];
  const run = (day: string, through: string) =>
    personalOrders(
      db,
      user,
      'p',
      historyQuery.parse({ day, through, paymentMethod: 'manual_transfer' }),
      new Date('2026-01-01T23:30:00Z'),
    );
  await run('2025-12-28', '2026-01-02');
  const credited = [
    { attribution: { is: { staffId: 'operator' } } },
    { attribution: null, events: { some: { actorId: 'operator', revision: 1 } } },
  ];
  expect(filter).toMatchObject({
    paymentMethod: 'manual_transfer',
    OR: [
      { AND: [{ propertyId: 'p', isSynthetic: false, OR: credited }, { id: { notIn: [] } }] },
      { propertyId: 'p', isSynthetic: false, OR: credited, id: { in: [] } },
    ],
    AND: { placedAt: { gte: new Date('2025-12-27T23:00Z'), lt: new Date('2026-01-02T23:00Z') } },
  });
  await expect(run('2026-01-02', '2026-01-01')).rejects.toThrow();
  await expect(run('all', '2026-01-01')).rejects.toThrow();
  await expect(run('2026-01-01', '2026-01-03')).rejects.toThrow();
});

it('restricts management history to the property and outlets of qualifying roles', async () => {
  const { allOrders } = await import('./assisted-history.js');
  const filters: unknown[] = [];
  let promoted = false;
  const id = '75619f15-c02b-494c-b570-d9466ef795db';
  const db = {
    roleAssignment: {
      findMany: async () => (promoted ? [{ propertyId: 'p', role: 'manager', outletId: id }] : []),
    },
    $queryRaw: async () => [],
    property: { findFirstOrThrow: async () => ({ name: 'Test', timeZone: 'UTC' }) },
    outlet: { findMany: async () => [{ id, nameI18n: { en: 'Test' } }] },
    order: {
      count: ({ where }: { where: unknown }) => {
        filters.push(where);
        return 0;
      },
      findMany: ({ where }: { where: unknown }) => {
        filters.push(where);
        return [];
      },
    },
    $transaction: async (values: unknown[]) => values,
  } as unknown as Parameters<typeof allOrders>[0];
  const user = {
    id: 'person',
    roles: [
      { propertyId: 'p', role: 'waiter' },
      { propertyId: 'other', role: 'property_admin' },
    ],
  } as Parameters<typeof allOrders>[1];
  const query = historyQuery.parse({ paymentMethod: 'manual_pos', day: 'all' });
  await expect(allOrders(db, user, 'p', query)).rejects.toThrow();
  promoted = true;
  const manager = {
    ...user,
    roles: [...user.roles, { propertyId: 'p', role: 'manager' as const, outletId: id }],
  } as typeof user;
  await expect(allOrders(db, manager, 'p', { ...query, outletId: 'other' })).rejects.toThrow();
  await allOrders(db, manager, 'p', query);
  expect(filters).toHaveLength(2);
  for (const where of filters) {
    expect(where).toMatchObject({
      paymentMethod: 'manual_pos',
      OR: [
        {
          AND: [
            { propertyId: 'p', isSynthetic: false, outlet: { propertyId: 'p' } },
            { id: { notIn: [] } },
          ],
        },
        { propertyId: 'p', isSynthetic: false, id: { in: [] } },
      ],
    });
    const ordinary = (where as any).OR[0].AND[0];
    expect(ordinary).not.toHaveProperty('events');
    expect(ordinary.outlet.OR.length).toBeGreaterThan(0);
    for (const site of ordinary.outlet.OR) expect(site).toEqual({ propertyId: 'p', id });
  }
  await expect(allOrders(db, manager, 'third', query)).rejects.toThrow();
  expect(() => historyQuery.parse({ view: 'management' })).toThrow();
});
