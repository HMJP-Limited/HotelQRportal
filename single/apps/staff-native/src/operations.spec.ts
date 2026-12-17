import { it, expect } from 'vitest';
import { billHtml, deliveryMatch } from './operations';
it('escapes order data, excludes voided rounds and sums balances', () => {
  const r = {
    number: '<guest>',
    totalMinor: 10000,
    dueMinor: 4000,
    lines: [{ name: 'a&b', quantity: 1, amountMinor: 10000 }],
  };
  const html = billHtml('Table 7', [r, r, { ...r, status: 'voided' }], 'NGN', 'en-NG', Date.now());
  expect(html).toContain('200.00');
  expect(html).toContain('80.00');
  expect(html).toContain('a&#38;b');
  expect(html).not.toContain('<guest>');
});
it('does not replay alternate mutations, another assignment or a stale revision', () => {
  const action = {
    ticket: '1',
    before: 'ready',
    method: 'POST',
    revision: 4,
    path: '/staff/orders/1/claim',
    body: {},
  };
  const rows = [{ id: '1', revision: 4, status: 'ready' }];
  expect(deliveryMatch(action, rows, 'me')).toBe(true);
  for (const change of [
    { revision: 3 },
    { method: 'DELETE' },
    { path: '/staff/orders/2/claim' },
    { body: { id: 3 } },
  ])
    expect(deliveryMatch({ ...action, ...change }, rows, 'me')).toBe(false);
});
