import { it, expect } from 'vitest';
import { mergeCounts, maintenanceAllowed, columnWidth, printerGuide } from './pilot22';
import { cacheSettings } from './printing';
it('leaves every column on screen at retail widths', () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const row = parseFloat(columnWidth(n)) * n;
    expect(row).toBeLessThanOrEqual(100);
    expect(row).toBeGreaterThan(99.98);
  }
  expect(columnWidth(4)).toEqual('25%');
});
it('requires idle, safe storage and power, and every queue clear', () => {
  const ready = { pending: false, printing: false };
  expect(maintenanceAllowed(120, ready, 512, 40)).toBe(true);
  expect(maintenanceAllowed(119, ready, 512, 40)).toBe(false);
  expect(maintenanceAllowed(120, ready, 511, 40)).toBe(false);
  expect(maintenanceAllowed(120, ready, 512, 39)).toBe(false);
  for (const key of ['printing', 'pending'])
    expect(maintenanceAllowed(120, { ...ready, [key]: true }, 512, 40)).toBe(false);
});
it('merges counts without duplicating units or overwriting conflicts', () => {
  const row = { id: 'a', source: 'x', revision: 3, expected: 19, quantity: 15 };
  const list = Array.from({ length: 499 }, (_, i) => ({ ...row, id: String(i) }));
  expect(mergeCounts([row], [...list, row], 'x')).toHaveLength(500);
  for (const other of [
    { ...row, quantity: 1 },
    { ...row, source: 'y' },
    { ...row, revision: 2 },
    { ...row, source: 'shared' },
  ])
    expect(() => mergeCounts([row], [other], 'x')).toThrow();
  expect(() => mergeCounts([row], [...list, { ...row, id: 'b' }], 'x')).toThrow();
});
it('applies explicit extended cache limits only', () => {
  expect(cacheSettings({ limit: 250, hours: 24 })).toEqual({ limit: 250, hours: 24 });
  expect(cacheSettings({ limit: 0, hours: 12 })).toEqual({ limit: 0, hours: 12 });
  expect(cacheSettings()).toEqual({ limit: 12, hours: 8 });
});
it('requires compatible thermal routes and alerts on paper faults', () => {
  expect(printerGuide('Online · XP-80 · 80 mm', '76mm', 'Online').eligible).toBe(true);
  for (const [label, paper, backup] of [
    ['Online · 80 mm', '58', 'Online'],
    ['Online · 58 mm', '80', ''],
    ['Offline · 76 mm', '76', ''],
    ['Paper out · 76 mm', '76', ''],
    ['Online · 76 mm', '76', 'Offline'],
    ['Online · 76 mm', 'A4', ''],
  ])
    expect(printerGuide(label!, paper!, backup!).eligible).toBe(false);
});
