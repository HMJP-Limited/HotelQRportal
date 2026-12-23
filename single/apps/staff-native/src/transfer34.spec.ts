import { it, expect } from 'vitest';
import { canMoveOrder, transferRequest } from './transfer34';
const r = {
  id: 'one',
  number: '001',
  outletId: 'a',
  status: 'placed',
  totalMinor: 470000,
  dueMinor: 470000,
  currency: 'NGN',
  paymentMethod: 'manual_transfer',
};
const admin = { role: 'manager', propertyId: 'p', outletId: 'a' };
it('allows a scoped manager to preview a move only within the active source and without a locked station', () => {
  expect(canMoveOrder(r, 'p', 'a', [admin], false)).toBe(true);
  expect(canMoveOrder(r, 'p', 'a', [admin], true)).toBe(false);
  expect(canMoveOrder(r, 'p', 'a', [{ ...admin, role: 'waiter' }], false)).toBe(false);
  expect(canMoveOrder(r, 'p', 'a', [{ ...admin, outletId: 'b' }], false)).toBe(false);
  expect(canMoveOrder(r, 'p', 'a', [{ ...admin, role: 'group_admin' }], false)).toBe(false);
  expect(canMoveOrder(r, 'q', 'a', [admin], false)).toBe(false);
  for (const v of [
    { breakfast: true },
    { status: 'accepted' },
    { portion: true },
    { dueMinor: 1 },
    { paymentMethod: 'card' },
    { diningCheckId: 't' },
  ])
    expect(canMoveOrder({ ...r, ...v }, 'p', 'a', [admin], false)).toBe(false);
});
it('uses scoped receiving choices, unchanged totals and both concurrency guards', () => {
  const p = {
    revision: 3,
    assignment: 2,
    total: 470000,
    room: false,
    table: true,
    tickets: 2,
    outlets: [{ id: 'b', name: 'Restaurant' }],
    staff: [{ id: 's', name: 'Jean' }],
  };
  expect(transferRequest(r, p, 'b', 's', ' Moved table ')).toEqual({
    id: 'one',
    source: 'a',
    destination: 'b',
    change: { assignment: 2, revision: 3, total: 470000, staffId: 's', reason: 'Moved table' },
  });
  expect(transferRequest(r, p, 'a', 's', 'Moved table')).toBeUndefined();
  expect(transferRequest(r, p, 'c', 's', 'Moved table')).toBeUndefined();
  expect(transferRequest(r, p, 'b', 'x', 'Moved table')).toBeUndefined();
  expect(transferRequest(r, p, 'b', 's', '   ok   ')).toBeUndefined();
  expect(transferRequest(r, { ...p, total: 1 }, 'b', 's', 'Moved table')).toBeUndefined();
});
