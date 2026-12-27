import { it, expect } from 'vitest';
import { canMoveOrder, transferRequest } from './transfer34';
const r = {
  id: 'one',
  number: '001',
  outletId: 'a',
  totalMinor: 470000,
  dueMinor: 470000,
  currency: 'NGN',
};
it('requires online access for the source register and refuses locked stations, portions and unassigned outlets', () => {
  const grant = { all: false, outlets: ['a'] };
  expect(canMoveOrder(r, 'a', grant, false)).toBe(true);
  expect(canMoveOrder(r, 'a', grant, true)).toBe(false);
  expect(canMoveOrder(r, 'a', undefined, false)).toBe(false);
  expect(canMoveOrder(r, 'b', grant, false)).toBe(false);
  expect(canMoveOrder({ ...r, portion: true }, 'a', grant, false)).toBe(false);
  const moved = { ...r, registerOutletId: 'b' };
  expect(canMoveOrder(moved, 'a', grant, false)).toBe(false);
  expect(canMoveOrder(moved, 'b', grant, false)).toBe(false);
  expect(canMoveOrder(moved, 'b', { all: true, outlets: [] }, false)).toBe(true);
});
it('uses scoped choices, preserves original credit and checks totals and paid state across moves', () => {
  const p = {
    revision: 3,
    assignment: 2,
    total: 470000,
    tickets: 2,
    outlets: [{ id: 'b', name: 'Restaurant' }],
  };
  expect(transferRequest(r, p, 'b', ' Moved table ')).toEqual({
    id: 'one',
    source: 'a',
    destination: 'b',
    change: { assignment: 2, revision: 3, total: 470000, paid: false, reason: 'Moved table' },
  });
  expect(
    transferRequest(
      { ...r, dueMinor: 0, registerOutletId: 'c' },
      { ...p, paid: true },
      'b',
      ' Moved table ',
    ),
  ).toEqual({
    id: 'one',
    source: 'c',
    destination: 'b',
    change: { assignment: 2, revision: 3, total: 470000, paid: true, reason: 'Moved table' },
  });
  expect(transferRequest(r, p, 'a', 'Moved table')).toBeUndefined();
  expect(transferRequest(r, p, 'c', 'Moved table')).toBeUndefined();
  expect(transferRequest(r, p, 'b', '   ok   ')).toBeUndefined();
  expect(transferRequest(r, { ...p, total: 1 }, 'b', 'Moved table')).toBeUndefined();
});
