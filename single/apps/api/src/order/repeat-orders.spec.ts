import { expect, it } from 'vitest';
import { checkPlacement, similarity } from './repeat-orders.js';
const line = (outletMenuItemId: string, quantity = 1) => ({ outletMenuItemId, quantity });
const a = line('a'),
  b = line('b'),
  c = line('c');
it('aggregates quantities across lines and only flags partial overlap at the same destination', () => {
  expect(similarity([a, b, a], [b, line('a', 2)], false)).toBe('Same products and quantities');
  expect(similarity([a, b, a], [b, a], false)).toBe('Same products, different quantities');
  expect(similarity([a, b], [b, c], true)).toBe('Related basket at same destination');
  expect(similarity([a, b], [b, c], false)).toBeUndefined();
  expect(similarity([a, b, c], [b], true)).toBeUndefined();
  expect(similarity([], [], true)).toBeUndefined();
});
it('requires a fresh confirmation after another order arrives, and skips disabled checks', async () => {
  let minutes = 5;
  const rows = [{ id: 'one', items: [a], number: '1', tableId: null, roomId: null }];
  const tx = {
    $queryRaw: async () => [{ minutes }],
    order: { findMany: async () => rows },
  } as unknown as Parameters<typeof checkPlacement>[0];
  const draft = {
    destination: { kind: 'pickup' },
    items: [a],
    requestId: 'request',
    outletId: 'bar',
  } as unknown as Parameters<typeof checkPlacement>[3];
  const send = () => checkPlacement(tx, 'property', 'staff', draft);
  const issue = await send().catch((e) => e);
  draft.repeatCheck = issue.getResponse().error.details.token;
  expect(await send()).toEqual(['one']);
  rows.push({ ...rows[0], id: 'two', number: '2' });
  await expect(send()).rejects.toMatchObject({ response: { error: { code: 'CHECK_REPEAT' } } });
  minutes = 0;
  expect(await send()).toBeUndefined();
});
