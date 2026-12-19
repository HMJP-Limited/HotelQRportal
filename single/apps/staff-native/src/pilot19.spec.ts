import { it, expect } from 'vitest';
import { statementPages, statementRows } from './statement';
import { cacheSettings, splitCheckout } from './printing';
it('validates the whole settlement file before splitting', () => {
  const records = Array.from({ length: 401 }, (_, i) => 'successful,"q,' + i + '",NGN,123');
  const header = 'status,tx_ref,currency,amount_minor\n';
  const pages = statementPages(header + records.join('\n'));
  expect(pages.map((p) => statementRows(p).length)).toEqual([200, 200, 1]);
  expect(statementRows(pages[2]!)[0]).toEqual({
    reference: 'q,400',
    currency: 'NGN',
    amountMinor: 123,
  });
  expect(() => statementPages(header + records.join('\n') + '\n' + records[0])).toThrow();
  expect(() => statementRows(header + 'failed,q,NGN,100')).toThrow();
  expect(() => statementRows('reference,currency,amount,amount_minor\nQ,NGN,1,100')).toThrow();
});
it('rejects invalid limits and allows disabling retention', () => {
  expect(cacheSettings({ hours: 40, limit: 500 })).toEqual({ hours: 8, limit: 12 });
  expect(cacheSettings({ hours: 1, limit: 0 })).toEqual({ hours: 1, limit: 0 });
});
it('matches the fixed basket to the station layout', () => {
  expect(splitCheckout(1024, 'pos')).toBe(true);
  expect(splitCheckout(760, 'auto')).toBe(true);
  expect(splitCheckout(700, 'auto')).toBe(false);
  expect(splitCheckout(800, 'mobile')).toBe(false);
});
