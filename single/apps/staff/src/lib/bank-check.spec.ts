import { it, expect } from 'vitest';
import { bankCheck } from './bank-check';
it('separates duplicates, mismatches and ledger-only payments', () => {
  const item = { debit: 'Bank', credit: 'Sales', amount: '5000', reference: 'A' };
  expect(
    bankCheck('A,50\nA,50\nB,-30\nC,2', [
      item,
      { ...item, reference: 'B' },
      { ...item, reference: 'C', amount: '200', debit: 'Stock', credit: 'Bank' },
    ]).map((x) => x[2]),
  ).toEqual([
    'Matched',
    'Repeated statement row',
    'Check amount or reference',
    'Check amount or reference',
    'Ledger only',
    'Ledger only',
  ]);
});
