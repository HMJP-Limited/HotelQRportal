import { describe, expect, it } from 'vitest';
import { matchesNavigation, navigationGroups, workspaceItems } from './navigation-data.js';

describe('POS Terminals navigation', () => {
  it('is directly below Staff Management', () => {
    const staff = workspaceItems.findIndex((item) => item.section === 'access/staff');
    expect(staff).toBeGreaterThanOrEqual(0);
    expect(workspaceItems[staff + 2]?.section).toBe('access/mobile');
    const pages = [...workspaceItems, ...navigationGroups.flatMap((g) => g.items)];
    expect(new Set(pages.map((i) => i.section)).size).toBe(pages.length);
    expect(workspaceItems[staff + 1]).toMatchObject({
      section: 'access/terminals',
      label: 'POS Terminals',
    });
  });

  it.each(['pos terminals', 'Windows till', 'approve device', 'cashier computer'])(
    'returns the terminal page once for "%s"',
    (query) => {
      const items = [...workspaceItems, ...navigationGroups.flatMap((group) => group.items)];
      expect(
        items.filter(
          (item) => item.section === 'access/terminals' && matchesNavigation(item, query),
        ),
      ).toHaveLength(1);
    },
  );
});
it('makes signing backup settings discoverable once from Infrastructure', () => {
  const found = navigationGroups
    .flatMap((g) => g.items)
    .filter((item) => item.section === 'infrastructure/backups');
  expect(found).toHaveLength(1);
  expect(matchesNavigation(found[0]!, 'storage box')).toBe(true);
});

it('links server resources to Infrastructure and disk cleanup searches', () => {
  const found = navigationGroups
    .flatMap((g) => g.items)
    .filter((i) => i.section === 'infrastructure/resources');
  expect(found).toHaveLength(1);
  expect(matchesNavigation(found[0]!, 'disk cleanup')).toBe(true);
});

it('lists Hotel View only under Software & Devices', () => {
  const groups = navigationGroups.filter((group) =>
    group.items.some((item) => item.label === 'Hotel View'),
  );
  expect(groups.map((group) => group.id)).toEqual(['software']);
  expect(groups[0]?.items.some((item) => item.section === 'software/hotel-view')).toBe(true);
});

it('lists only Hotel SKU app management in QR Admin', () => {
  const downloads = navigationGroups.flatMap((group) =>
    group.items
      .filter((item) => matchesNavigation(item, 'Hotel SKU APK'))
      .map((item) => [group.id, item.section, item.label]),
  );
  expect(downloads).toEqual([['software', 'software/hotel-sku', 'Hotel SKU']]);
  const pages = navigationGroups.flatMap((g) => g.items);
  expect(pages.map((item) => item.label)).not.toContain('SKU & Barcodes');
  expect(pages.map((item) => item.section)).not.toContain('software/sku');
});

it('groups the four AI pages and finds them using workflow terms', () => {
  const ai = navigationGroups.find((group) => group.id === 'ai');
  expect(ai?.items.map((item) => item.section)).toEqual([
    'ai/support',
    'ai/providers',
    'ai/routing',
    'ai/activity',
  ]);
  expect(
    ai?.items
      .filter((item) => matchesNavigation(item, 'provider health'))
      .map((item) => item.section),
  ).toEqual(['ai/activity']);
});

it('groups Cloudflare and remote storage with infrastructure', () => {
  const group = navigationGroups.find((g) => g.id === 'infrastructure')!;
  expect(group.items.map((i) => i.section)).toEqual([
    'infrastructure/cloudflare',
    'infrastructure/ftp',
    'infrastructure/backups',
    'infrastructure/resources',
  ]);
  expect(matchesNavigation(group.items[0]!, 'cache purge')).toBe(true);
});
