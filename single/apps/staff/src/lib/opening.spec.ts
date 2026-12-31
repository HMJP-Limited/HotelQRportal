import { expect, it } from 'vitest';
import { reconcileOpening } from './opening';
it('checks both sides of a balanced opening without posting', () => {
  const csv = 'Account,Debit,Credit\nBank,7.50,0\nEquity,0,7.5';
  const rows = [
    { account: 'Bank', opening: '7.50', debit: '2', credit: '0', closing: '9.50' },
    { account: 'Equity', opening: '-7.50', debit: '0', credit: '0', closing: '-7.50' },
  ];
  expect(reconcileOpening(csv, rows).every((x) => x.issue === 'Matched')).toBe(true);
  expect(reconcileOpening(csv, rows.slice(1))[0]?.issue).toMatch(/absent/);
  for (const v of [csv + '\nBank,0,0', csv.replace('7.50', '1'), csv.replace('7.50', '-7.50')])
    expect(() => reconcileOpening(v, rows)).toThrow();
});
