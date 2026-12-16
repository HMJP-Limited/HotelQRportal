import { describe, it, expect } from 'vitest';
import {
  bill,
  canSplit,
  cashDay,
  consentKey,
  dateRange,
  intentKey,
  kitchenMatch,
  sameIntent,
} from './safety';

describe('Staff transaction safeguards', () => {
  it('permits a split only for an outstanding cash check with cashier access', () => {
    const row = { paymentMethod: 'cash_on_delivery', dueMinor: '1500' };
    expect(canSplit(row, true)).toBe(true);
    expect(canSplit(row, false)).toBe(false);
    expect(canSplit({ ...row, dueMinor: 0 }, true)).toBe(false);
    for (const paymentMethod of ['card', 'room_charge', 'manual_transfer', 'manual_pos'])
      expect(canSplit({ ...row, paymentMethod }, true)).toBe(false);
  });
  it('combines paid and outstanding amounts for multiple rounds', () => {
    expect(
      bill([
        { totalMinor: '1600', dueMinor: '600' },
        { totalMinor: 3100, dueMinor: 0 },
      ]),
    ).toEqual({ total: 4700, due: 600, paid: 4100 });
  });
  it('requires an unambiguous open cash day in the correct hotel, outlet and currency', () => {
    const day = { id: 'a', status: 'open', propertyId: 'p', outletId: 'o', currency: 'NGN' };
    const others = [
      { ...day, status: 'closed' },
      { ...day, propertyId: 'other' },
      { ...day, outletId: 'other' },
      { ...day, currency: 'USD' },
    ];
    expect(() => cashDay(others, 'p', 'o', 'NGN')).toThrow();
    expect(() => cashDay([day, day], 'p', 'o', 'NGN')).toThrow();
    expect(cashDay([...others, day], 'p', 'o', 'NGN')).toBe('a');
  });
  it('resets consent for a new substitution, allergen or order line', () => {
    const sub = { id: 'a', name: 'Rice', allergenTags: ['milk', 'nuts'] };
    const key = consentKey('1', sub);
    expect(consentKey('1', { ...sub, allergenTags: ['nuts', 'milk'] })).toBe(key);
    expect(consentKey('1', { ...sub, id: 'b' })).not.toBe(key);
    expect(consentKey('2', sub)).not.toBe(key);
    expect(consentKey('1', { ...sub, allergenTags: ['fish'] })).not.toBe(key);
  });
  it('rejects invalid and reversed reporting dates', () => {
    expect(dateRange('2024-02-29', '2024-02-29')).toBe(true);
    expect(dateRange('2025-02-29', '2025-03-01')).toBe(false);
    expect(dateRange('2025-03-10', '2025-03-01')).toBe(false);
  });
  it('keeps unresolved intents distinct across operations, checks and orders', () => {
    const paths = [
      '/staff/till/collect',
      '/staff/till/payout',
      '/orders/a/manager-action',
      '/checks/rounds/1/pay',
      '/checks/rounds/2/pay',
    ];
    const keys = paths.map((p) => intentKey(p, { orderId: '1' }));
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(5);
    expect(intentKey(paths[0]!, { orderId: '2' })).not.toBe(keys[0]);
    expect(
      sameIntent({ requestId: 'old', amountMinor: 10 }, { requestId: 'new', amountMinor: 10 }),
    ).toBe(true);
    expect(sameIntent({ amountMinor: 10 }, { amountMinor: 20 })).toBe(false);
  });
});
describe('Offline kitchen replay', () => {
  const action = {
    ticket: 'a',
    revision: 4,
    before: 'accepted',
    path: '/staff/orders/a/status',
    body: { status: 'preparing' },
  };
  const row = {
    id: 'a',
    revision: 4,
    status: 'accepted',
    items: [{ id: 'b', status: 'preparing', outletMenuItem: { kitchenStation: 'bar' } }],
  };
  it('blocks stale, missing and cross-ticket actions', () => {
    expect(kitchenMatch(action, [row], false)).toBe(true);
    expect(kitchenMatch(action, [row], true)).toBe(false);
    expect(kitchenMatch(action, [], false)).toBe(false);
    expect(kitchenMatch(action, [{ ...row, revision: 5 }], false)).toBe(false);
    expect(kitchenMatch({ ...action, path: '/staff/orders/z/status' }, [row], false)).toBe(false);
  });
  it('restricts bar staff to the original bar line and state', () => {
    const change = {
      ...action,
      path: '/staff/orders/a/items/b/status',
      item: 'b',
      itemBefore: 'preparing',
      body: { status: 'done' },
    };
    expect(kitchenMatch(change, [row], true)).toBe(true);
    expect(kitchenMatch({ ...change, itemBefore: 'new' }, [row], true)).toBe(false);
    expect(
      kitchenMatch(
        change,
        [{ ...row, items: [{ ...row.items[0], outletMenuItem: { kitchenStation: 'hot' } }] }],
        true,
      ),
    ).toBe(false);
  });
});
