import { expect, it } from 'vitest';
import { menuRule, posInitial } from './pos-menu.js';
const rule = menuRule.parse({
  order: ['food', 'drinks', 'services'],
  first: 'auto',
  hideEmpty: true,
});
it('rejects empty, duplicated and inconsistent policies', () => {
  for (const order of [[], ['food', 'food'], ['unknown']])
    expect(menuRule.safeParse({ ...rule, order }).success).toBe(false);
  expect(menuRule.safeParse({ ...rule, first: 'food', order: ['services'] }).success).toBe(false);
});
it('uses the outlet type, guest preference and specific POS override in order of priority', () => {
  expect(posInitial(rule, null, '', 'restaurant')).toBe('food');
  expect(posInitial(rule, null, '', 'pool_bar')).toBe('drinks');
  expect(
    posInitial(rule, { guestExperience: { default: { defaultMenu: 'food' } } }, '', 'lobby_bar'),
  ).toBe('food');
  expect(posInitial({ ...rule, first: 'services' }, null, '', 'lobby_bar')).toBe('services');
});
