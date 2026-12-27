import { it, expect } from 'vitest';
import { jobCopies } from '../printer/job-copies.js';
import { differences } from './revision-log.js';
import { servicePolicy } from './service-count.js';
import { orderTotals } from '@hotelqr/contracts';

it('collates only original guest checks and leaves the other profiles alone', () => {
  expect(jobCopies('check', true, true, false, 1)).toBe(2);
  expect(jobCopies('check', true, true, true, 3)).toBe(1);
  expect(jobCopies('check', false, false, false, 2)).toBe(1);
  for (const kind of ['sales', 'kot', 'bot', 'vat'])
    expect(jobCopies(kind, true, true, false, 3)).toBe(3);
});
it('sends only changes, preserving station scope, options and notes', () => {
  const meal = {
    outletMenuItemId: 'a',
    quantity: 3,
    menuItemSnapshot: {
      name: 'Spaghetti',
      notes: 'No chilli',
      kitchenStation: 'hot',
      modifierDescriptions: ['Large'],
    },
  };
  const drink = {
    outletMenuItemId: 'b',
    quantity: 1,
    menuItemSnapshot: { name: 'Malt', kitchenStation: 'bar' },
  };
  const before = [meal],
    after = [
      { ...meal, quantity: 1 },
      drink,
      { ...meal, menuItemSnapshot: { ...meal.menuItemSnapshot, serviceType: 'spa' } },
    ];
  expect(differences(before, after, 'hot')).toEqual([
    { item: 'Spaghetti · Large · No chilli', station: 'hot', quantity: -2 },
  ]);
  expect(differences(before, after, undefined, true)).toEqual([
    { item: 'Malt', station: 'bar', quantity: 1 },
  ]);
  expect(differences(before, after, 'cold')).toEqual([]);
  expect(differences(before, before)).toEqual([]);
});
it('accepts eligible counts, rejects stale counts and rejects unauthorised exemptions', () => {
  const base = {
    serviceChargeRate: 0.1,
    vatRate: 0.075,
    unitRate: { type: 'tray' as const, scope: 'food' as const, value: 50000, categoryIds: [] },
  };
  const food = [{ menuSection: 'food' }];
  expect(() => servicePolicy(base, food, {}, true)).toThrow(/trays/);
  expect(() => servicePolicy(base, [], { serviceUnits: 1 }, false)).toThrow();
  expect(() =>
    servicePolicy(base, food, { serviceUnits: 1, waiverReason: 'recovery' }, false),
  ).toThrow(/manager/);
  const resolved = servicePolicy(base, food, { serviceUnits: 2 }, false);
  expect(orderTotals([{ linePriceMinor: 1075000 }], resolved.policy).total).toBe('1175000');
});
