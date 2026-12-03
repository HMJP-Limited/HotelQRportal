import { expect, test } from '@playwright/test';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { dishFixture } from './dish-library-fixture.js';

for (const theme of STAFF_PORTAL_THEMES) {
  test(`${theme.id} catalogue grid adapts to the available space`, async ({ page }) => {
    await dishFixture(page, theme.id);
    await page.goto('/management/dishes');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
    await page.getByLabel('Items per page').selectOption('all');
    const cards = page.locator('.catalogue-records > li');
    await expect(cards).toHaveCount(45);
    for (const width of [1440, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const { columns, overflow } = await cards.evaluateAll((elements) => ({
        columns: new Set(elements.map((card) => card.getBoundingClientRect().left)).size,
        overflow:
          elements.some((card) => card.scrollWidth > card.clientWidth + 1) ||
          document.documentElement.scrollWidth > innerWidth + 1,
      }));
      expect(overflow).toBe(false);
      if (width === 1440) expect(columns).toBeGreaterThan(1);
      if (width === 320) expect(columns).toBe(1);
      await page.getByRole('button', { name: 'Table', exact: true }).click();
      await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(45);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      await page.getByRole('button', { name: 'Grid', exact: true }).click();
    }
  });
}
