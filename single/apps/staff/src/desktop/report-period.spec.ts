import { describe, expect, it } from 'vitest';
import { bounds } from './report-period.js';
import { categoryTiles } from '../features/assisted-orders/category-tab.js';
import { menuView } from './menus.js';
import type { Context, Item } from '../features/assisted-orders/page.js';

describe('Report calendar', () => {
  it.each([
    ['quarter', '2024-02-29', '2024-01-01', '2024-03-31'],
    ['quarter', '2026-04-01', '2026-04-01', '2026-06-30'],
    ['quarter', '2026-09-30', '2026-07-01', '2026-09-30'],
    ['quarter', '2026-12-01', '2026-10-01', '2026-12-22'],
    ['week', '2026-01-01', '2025-12-28', '2026-01-03'],
    ['week', '2026-12-19', '2026-12-13', '2026-12-19'],
    ['week', '2026-12-20', '2026-12-20', '2026-12-22'],
    ['month', '2024-02-11', '2024-02-01', '2024-02-29'],
    ['month', '2026-12-22', '2026-12-01', '2026-12-22'],
    ['year', '2024-02-29', '2024-01-01', '2024-12-31'],
  ] as const)('uses hotel calendar %s around %s', (kind, anchor, start, end) => {
    expect(bounds({ kind, anchor }, '2026-12-22')).toEqual({ start, end, error: '' });
  });
  it('rejects future, reversed, empty and overlong ranges', () => {
    const check = (anchor: string, through: string) =>
      bounds({ kind: 'range', anchor, through }, '2026-12-22', 31).error;
    expect(check('2026-10-01', '2026-10-31')).toBe('');
    expect(check('2026-10-01', '2026-11-01')).toBeTruthy();
    expect(check('2026-10-01', '2026-09-01')).toBeTruthy();
    expect(check('2026-12-22', '2026-12-23')).toBeTruthy();
    expect(check('', '2026-12-22')).toBeTruthy();
  });
});
it('uses only photos and counts in the current menu, including uncategorised services', () => {
  const item = { id: '1', menuSection: 'food', category: { id: 'cat', name: 'Food' } } as Item;
  const menu = {
    items: [
      item,
      { ...item, id: '2', imageUrl: 'rice.webp' },
      { ...item, id: '3', menuSection: 'drinks', imageUrl: 'wine.webp' },
      { id: '4', serviceType: 'laundry', imageUrl: 'laundry.webp' },
    ],
  } as Context;
  const tiles = categoryTiles(menuView(menu, 'food').items);
  expect(tiles).toHaveLength(1);
  expect(tiles[0]).toMatchObject({ name: 'Food', count: 2, photo: { imageUrl: 'rice.webp' } });
  expect(categoryTiles(menuView(menu, 'drinks').items)[0]?.photo.imageUrl).toBe('wine.webp');
  expect(categoryTiles(menuView(menu, 'services').items)[0]?.name).toBe('Laundry');
});

it('rejects reversed same-day times and permits exact overnight ranges', () => {
  const range = {
    kind: 'range' as const,
    anchor: '2026-12-27',
    fromTime: '23:30',
    untilTime: '08:00',
  };
  expect(bounds(range, '2026-12-28').error).toContain('End time');
  expect(bounds({ ...range, through: '2026-12-28' }, '2026-12-28').error).toBe('');
});
