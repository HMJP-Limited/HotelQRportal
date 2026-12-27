import { it, expect } from 'vitest';
import { statementLines } from './terminal-review.js';
it('parses exact NGN amounts and rejects unintended columns or precision', () => {
  const heading = 'reference,terminal,channel,amount,currency\r\n';
  expect(statementLines(heading + 'ABCD,MP-1,card,123.05,NGN')[0]?.amount).toBe(12305);
  for (const row of [
    'ABCD,MP-1,card,1.001,NGN',
    'ABCD,MP-1,transfer,12,USD',
    'ABCD,MP-1,transfer,12,NGN,extra',
  ]) {
    expect(() => statementLines(heading + row)).toThrow();
  }
});
