import { expect, it } from 'vitest';
import { statementRows } from './statement.js';
const data = [
  { id: 'aa', providerRef: 'PS-1', number: 'QA', location: 'bar', diff: 4350, status: 'Partial' },
];
const rows = (s: string) => statementRows('reference,payment,amount,fee\n' + s, data);
it('matches exact balances and builds the supervised settlement request', () => {
  expect(rows('txn1,PS-1,43.50,0.30')[0]).toMatchObject({
    reason: '',
    values: { source: 'bar', net: '43.20', allocation: 'aa,43.50' },
  });
});
it('flags wrong amounts, repeated payments and unsafe rows', () => {
  expect(rows('ref,QA,44,0\nref,aa,43.50,0\n=cmd,QA,43.50,0').every((r) => !!r.reason)).toBe(true);
  expect(() => statementRows('a,b,c', data)).toThrow();
});
