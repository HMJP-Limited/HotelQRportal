import { expect, it } from 'vitest';
import { menuView, sectionOf } from './menus.js';
import type { Context, Item } from '../features/assisted-orders/page.js';

const food = { id: 'rice', menuSection: 'food' } as Item;
const drink = { id: 'juice', menuSection: 'drinks' } as Item;
const towels = { id: 'towels', serviceType: 'towels' } as Item;
const menu = {
  items: [food, drink, towels],
  posMenus: { order: ['drinks', 'food', 'services'], initial: 'drinks', hideEmpty: true },
} as Context;
it('uses the configured order and isolates services, food and drinks', () => {
  expect(menuView(menu)).toEqual({
    tabs: ['drinks', 'food', 'services'],
    active: 'drinks',
    items: [drink],
  });
  expect(menuView(menu, 'food').items).toEqual([food]);
  expect(menuView(menu, 'services').items).toEqual([towels]);
});
it('falls back when a section is empty and respects disabled sections', () => {
  const empty = { ...menu, items: [food] };
  expect(menuView(empty, 'drinks').tabs).toEqual(['food']);
  expect(menuView(empty).active).toBe('food');
  expect(
    menuView({ ...empty, posMenus: { ...menu.posMenus!, hideEmpty: false } }).tabs,
  ).toHaveLength(3);
  expect(
    menuView({ ...menu, posMenus: { ...menu.posMenus!, order: ['food'] } }, 'services').items,
  ).toEqual([food]);
  expect(menuView(undefined).items).toEqual([]);
});
it('uses explicit classification before the legacy SKU fallback', () => {
  expect(sectionOf({ ...food, sku: 'TDH-RED-001' })).toBe('food');
  expect(sectionOf({ sku: 'TDH-RED-001' } as Item)).toBe('drinks');
});
