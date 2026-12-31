import { expect, it } from 'vitest';
import { menuCategory, favouriteMenu, menuView, sectionOf, serviceShortcuts } from './menus.js';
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

it.each(['food', 'drinks'] as const)(
  'ranks 24 %s items before manual favourites independently',
  (section) => {
    const list = ['drinks', 'food'].flatMap((menuSection) =>
      Array.from({ length: 29 }, (_, i) => ({ id: menuSection + i, menuSection }) as Item),
    );
    const ranked = list.filter((i) => !i.id.endsWith('28')).map((i) => i.id);
    const ids = [section + '28', section + '27', section + '0', section + '25', 'retired'];
    const result = favouriteMenu(menuView({ ...menu, items: list }, section).items, ranked, ids);
    expect(result.automatic.size).toBe(24);
    expect(result.items.map((i) => i.id)).toEqual([
      ...Array.from({ length: 24 }, (_, i) => section + i),
      section + '25',
      section + '27',
      section + '28',
    ]);
    expect(favouriteMenu(result.items, [], ids).automatic.size).toBe(0);
  },
);

it.each(['food', 'drinks'] as const)(
  'opens %s on favourites without hiding other products',
  (section) => {
    expect(menuCategory(section, undefined, '', 24)).toBe('fav');
    expect(menuCategory(section, undefined, '', 1)).toBe('fav');
    expect(menuCategory(section, undefined, '', 0)).toBe('');
    expect(menuCategory(section, undefined, 'water', 24)).toBe('');
    expect(menuCategory(section, '', '', 24)).toBe('');
    expect(menuCategory(section, 'desserts', '', 24)).toBe('desserts');
  },
);
it('keeps services on the full menu', () => {
  expect(menuCategory('services', undefined, '', 2)).toBe('');
});
