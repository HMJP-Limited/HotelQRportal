import { expect, it } from 'vitest';
import {
  calculate,
  schema,
  validate,
  sample,
  selectProfile,
  staticShares,
  calendar,
} from './distribution.js';
const config = schema.parse({
  enabled: true,
  members: [
    { id: 'it', name: 'IT Development', kind: 'service', bank: 'ACCT_it' },
    { id: 'bar', name: 'Inner Bar', kind: 'department', bank: 'ACCT_bar' },
  ],
  profiles: [
    {
      id: 'p',
      name: 'Inner Bar',
      route: 'hybrid',
      remainder: 'bar',
      fee: 'recipient',
      bearer: 'bar',
      rules: [{ id: 'it', name: 'IT', kind: 'percentage', value: 200, above: 1000000, to: 'it' }],
    },
  ],
  mappings: [{ outlet: '*', profile: 'p' }],
});
const p = config.profiles[0]!,
  r = p.rules[0]!;
const x = sample.parse({
  outlet: 'c1d1cca9-1356-4eec-b7fc-f96fc4901aa1',
  channel: 'pool',
  amount: 5000000,
  fee: 5000,
});
const calc = (o = {}, input = {}, profile = {}, usage = {}) =>
  calculate(
    config,
    { ...p, rules: [{ ...r, ...o }], ...profile },
    { ...x, ...input },
    'Africa/Lagos',
    usage,
  );
it('uses one sale, preserves kobo and switches pool vs native', () => {
  validate(config);
  expect(selectProfile(config, x.outlet)).toEqual(p);
  expect(calc().route).toBe('central');
  expect(calc().amounts).toEqual({ bar: 4900000, it: 100000 });
  expect(calc().charges.bar).toBe(5000);
  expect(calc({}, { channel: 'manual' }).route).toBe('ledger');
  expect(calc({}, { channel: 'terminal' }).split).toMatchObject({
    bearer_type: 'subaccount',
    bearer_subaccount: 'ACCT_bar',
    subaccounts: [
      { subaccount: 'ACCT_it', share: 100000 },
      { subaccount: 'ACCT_bar', share: 4900000 },
    ],
  });
});
it('enforces strict thresholds, base exclusions, minimum and maximum', () => {
  expect(calc({}, { amount: 1000000 }).amounts.it).toBeUndefined();
  expect(calc({ kind: 'excess' }).amounts.it).toBe(80000);
  expect(calc({ value: 150 }, { tax: 100000, tip: 100000 }).amounts.it).toBe(72000);
  expect(calc({ min: 150000 }).amounts.it).toBe(150000);
  expect(calc({ max: 15000 }).amounts.it).toBe(15000);
  expect(calc({}, { discount: 100000 }, { beforeDiscount: true }).amounts.it).toBe(102000);
});
it('honours time, caps and conditional priority', () => {
  const date = '2026-12-27T23:30:00.000Z';
  expect(calendar(new Date(date), 'Africa/Lagos').week).toBe('2026-12-28');
  expect(calc({ cap: 110000 }, { date }, {}, { 'rule:p:it:2026-12': 100000 }).amounts.it).toBe(
    10000,
  );
  const conditions = [
    { field: 'weekday', values: ['Mon'] },
    { field: 'channel', values: ['instant'] },
  ];
  expect(calc({ conditions }, { date }).amounts.it).toBeUndefined();
  expect(calc({ conditions, match: 'any' }, { date }).amounts.it).toBe(100000);
  expect(calc({ until: date }, { date }).amounts.it).toBeUndefined();
});
it('supports graduated vs highest tier', () => {
  const tiers = [
    { above: 0, value: 100 },
    { above: 1000000, value: 200 },
  ];
  expect(calc({ tiers, kind: 'graduated' }).amounts.it).toBe(90000);
  expect(calc({ tiers, kind: 'tiers' }).amounts.it).toBe(200);
});
it('rejects unsafe profiles and incompatible pool bindings', () => {
  expect(() => calc({ kind: 'fixed', value: 5000001 })).toThrow();
  expect(() => staticShares(config, p)).toThrow();
  expect(() => validate({ ...config, members: [...config.members, ...config.members] })).toThrow();
  expect(() => calc({}, {}, { fee: 'hotel' })).toThrow();
  expect(
    staticShares(config, {
      ...p,
      fee: 'hotel',
      exclude: [],
      rules: [{ ...r, above: 0 }],
      remainder: 'hotel',
    }),
  ).toEqual([{ subaccount: 'ACCT_it', share: 2 }]);
});
it('shared fees reconcile exactly across unequal amounts', () => {
  for (let fee = 1; fee < 100; fee++) {
    const plan = calc({}, { fee }, { fee: 'shared' });
    expect(Object.values(plan.charges).reduce((a, b) => a + b, 0)).toBe(fee);
  }
});
