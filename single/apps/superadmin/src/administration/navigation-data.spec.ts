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
