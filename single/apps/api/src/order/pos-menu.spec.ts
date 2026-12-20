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

import { resolveMenus, staffChannel } from './pos-menu.js';
it('applies only the authenticated channel override and then outlet and hotel defaults', async () => {
  const food = menuRule.parse({ ...rule, order: ['food'] });
  const drinks = menuRule.parse({ ...rule, order: ['drinks'] });
  const policy = {
    hotel: rule,
    outlets: { pool: drinks },
    channels: { android: { hotel: food, outlets: { rooms: drinks } } },
  };
  expect(resolveMenus(policy, 'pool', 'android')).toBe(food);
  expect(resolveMenus(policy, 'pool', 'windows')).toBe(drinks);
  expect(resolveMenus(policy, 'rooms', 'web')).toBe(rule);
  expect(resolveMenus(policy, 'rooms', 'android')).toBe(drinks);
  for (const [mobilePlatform, mobileDeviceId, expected] of [
    ['android', 'id', 'android'],
    ['windows', 'id', 'windows'],
    ['android', null, 'web'],
    [null, null, 'web'],
  ]) {
    const db = {
      staffRefreshSession: { findUnique: async () => ({ mobilePlatform, mobileDeviceId }) },
    };
    expect(await staffChannel(db as never, { familyId: 'session' } as never)).toBe(expected);
  }
});
