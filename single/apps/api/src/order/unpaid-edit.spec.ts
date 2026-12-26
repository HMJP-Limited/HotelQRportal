import { describe, expect, it, vi } from 'vitest';
import { canReduce, editableOrder, editSchema, editView, retainedSnapshot } from './unpaid-edit.js';

const actor = { id: 'user', roles: [{ propertyId: 'hotel', outletId: 'bar', role: 'cashier' }] };
function fixture(change: object = {}, user = actor) {
  const order = {
    id: 'order',
    propertyId: 'hotel',
    outletId: 'bar',
    status: 'placed',
    revision: 2,
    totalMinor: 1250,
    paymentMethod: 'manual_transfer',
    _count: { payments: 0 },
    items: [],
    ...change,
  };
  const db = {
    $queryRaw: async () => [],
    order: { findFirst: vi.fn(async (): Promise<typeof order | null> => order) },
    businessDay: { findFirst: vi.fn(async () => null) },
  };
  return { db, order, load: () => editableOrder(db as never, user as never, 'bar', 'number') };
}
describe('unpaid order revisions', () => {
  it.each([
    { _count: { payments: 1 } },
    { _count: { cashCollections: 1 } },
    { _count: { firsRecords: 1 } },
    { diningCheck: { closedAt: new Date() } },
    { paymentMethod: 'room_charge' },
    { status: 'delivered' },
    { status: 'cancelled' },
    { status: 'ready' },
    { status: 'completed' },
  ])('blocks settled or committed orders %o', async (change) => {
    await expect(fixture(change).load()).rejects.toMatchObject({ status: 409 });
  });
  it('applies outlet scope and limits waiters to their currently credited orders', async () => {
    const { load, db, order } = fixture(
      {},
      { ...actor, roles: [{ ...actor.roles[0]!, role: 'waiter' }] },
    );
    db.order.findFirst.mockResolvedValueOnce(order).mockResolvedValueOnce(null);
    await expect(load()).rejects.toMatchObject({ status: 404 });
    expect(db.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          outletId: 'bar',
          isSynthetic: false,
          outlet: { OR: [{ propertyId: 'hotel', id: 'bar' }] },
          AND: [{ outlet: { status: 'active' } }],
        }),
      }),
    );
    expect(db.order.findFirst).toHaveBeenNthCalledWith(2, {
      where: {
        id: 'order',
        OR: [
          { attribution: { is: { staffId: 'user' } } },
          {
            attribution: null,
            events: {
              some: { actorId: 'user', revision: 1, actorType: 'staff', fromStatus: null },
            },
          },
        ],
      },
      select: { id: true },
    });
    await expect(load()).resolves.toMatchObject({ id: 'order' });
  });
  it('keeps service and started lines locked and hides internal snapshots', async () => {
    const bill = await fixture({
      items: [{}, { serviceType: 'laundry' }].map((s) => ({
        status: 'pending',
        outletMenuItem: { menuItem: { categoryId: null } },
        menuItemSnapshot: { name: 'Test', costPriceMinor: 515, ...s },
      })),
    }).load();
    const view = editView(bill);
    expect(view.items.map((i) => i.canReduce)).toEqual([true, false]);
    expect(JSON.stringify(view)).not.toContain('costPriceMinor');
    expect(canReduce('preparing', 'pending')).toBe(false);
    expect(canReduce('accepted', 'preparing')).toBe(false);
  });
  it('requires a reason and a real change and rejects forged totals or prices', () => {
    const body = {
      revision: 1,
      reason: 'Wrong quantity',
      reductions: [{ id: 'ace6227b-d7b0-412e-9bc0-ddedac7b71f8', remaining: 0 }],
      additions: [],
    };
    expect(editSchema.parse(body)).toEqual(body);
    for (const change of [
      { reason: '  ' },
      { reductions: [] },
      { expectedTotalMinor: 0 },
      { totalMinor: 2 },
      { additions: [{ price: 0 }] },
    ])
      expect(editSchema.safeParse({ ...body, ...change }).success).toBe(false);
  });
});

it('retains original costs and gaps on quantity reductions', () => {
  const saved = { name: 'Rice', costPriceMinor: 0, costCurrency: 'NGN' };
  expect(retainedSnapshot(saved)).toEqual(saved);
  expect(retainedSnapshot({ name: 'Rice' })).toEqual({ name: 'Rice', costPriceMinor: null });
});
