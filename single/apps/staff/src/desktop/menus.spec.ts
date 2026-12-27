import { expect, it } from 'vitest';
import { menuView, sectionOf, serviceShortcuts } from './menus.js';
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

it('keeps the five complimentary requests distinct, with an uncropped photo for each', () => {
  expect(serviceShortcuts.map((i) => [i.name, i.serviceType])).toEqual([
    ['Housekeeping', 'housekeeping'],
    ['Call staff', 'waiter'],
    ['Request bill', 'bill'],
    ['Maintenance', 'housekeeping'],
    ['Laundry inquiry', 'housekeeping'],
  ]);
  expect(new Set(serviceShortcuts.map((i) => i.imageUrl)).size).toBe(5);
  for (const item of serviceShortcuts) {
    expect(item.imageUrl).toMatch(/\.webp$/);
    expect(item.photoFit).toBe('contain');
    expect(item.id).toBe('shortcut-' + item.name);
    expect(item.priceMinor).toBe('0');
    expect(sectionOf(item)).toBe('services');
  }
});
