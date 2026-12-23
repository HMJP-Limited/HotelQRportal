import { it, expect, vi } from 'vitest';
import { permission, enqueueChanges } from './change-tickets.js';
import { chargeSummary, chargeQuery } from './charge-report.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const actor = (role: string, lockedStation?: string) =>
  ({
    roles: [{ role, propertyId: 'p', outletId: 'o' }],
    lockedStation,
  }) as unknown as StaffUserData;
it('restricts ticket actions to the assigned outlet, station and role', () => {
  expect(permission(actor('kitchen', 'hot'), 'p', 'o').can('hot')).toBe(true);
  expect(permission(actor('kitchen', 'hot'), 'p', 'o').can('grill')).toBe(false);
  expect(permission(actor('bar'), 'p', 'o').can('hot')).toBe(false);
  expect(permission(actor('waiter'), 'p', 'o').can('bar')).toBe(false);
  expect(() => permission(actor('manager'), 'p', 'other')).toThrow();
  expect(() => permission(actor('manager'), 'other', 'o')).toThrow();
});
it('partitions real changes and skips fee-only edits', async () => {
  const write = vi.fn();
  const tx = { $executeRaw: write } as never;
  const line = (kitchenStation: string, quantity: number) => ({
    outletMenuItemId: kitchenStation,
    quantity,
    menuItemSnapshot: { name: kitchenStation, kitchenStation },
  });
  await enqueueChanges(tx, 'o', 'one', 2, 'a', [line('hot', 2)], [line('hot', 1), line('bar', 2)]);
  expect(write).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(write.mock.calls)).toContain('quantity');
  await enqueueChanges(tx, 'o', 'one', 3, 'b', [line('hot', 1)], [line('hot', 1)]);
  expect(write).toHaveBeenCalledTimes(2);
});
it('exposes recorded amounts and strips internal fields', () => {
  const r = chargeSummary({
    taxMinor: 10,
    subtotalMinor: 200,
    serviceChargeMinor: 0,
    items: [
      {
        menuItemSnapshot: {
          serviceCount: { waived: true, waivedMinor: 50000, reason: 'restricted' },
        },
      },
    ],
  });
  expect(r.serviceCount).toMatchObject({ waived: true, waivedMinor: 50000 });
  expect(r.serviceCount).not.toHaveProperty('reason');
  expect(chargeQuery.safeParse({ from: '2026-14-01', to: '2026-12-12' }).success).toBe(false);
});
