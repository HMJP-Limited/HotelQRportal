import { expect, test } from '@playwright/test';
import { fixture } from './fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';

for (const theme of STAFF_PORTAL_THEMES) {
  test(theme.name + ' styles report and management widgets', async ({ page }) => {
    await fixture(page);
    await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme: theme.id } }));
    await page.route('**/api/v1/reports/my?**', (r) =>
      r.fulfill({ json: { items: [], nextCursor: null } }),
    );
    await page.route('**/api/v1/reports/inbox', (r) =>
      r.fulfill({ json: { recipients: [], items: [] } }),
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const path of ['/reports', '/management/outlets', '/management/destinations']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
      const cards = page.locator('[data-staff-widgets] > *');
      await expect(cards).toHaveCount(4);
      // The route can re-render between counting cards and reading their styles.
      // Require all four rendered cards and every style invariant in the same pass.
      await expect(async () => {
        const surfaces = await cards.evaluateAll((els) =>
          els.map((el) => ({
            fill: getComputedStyle(el).backgroundImage,
            accent: getComputedStyle(el).borderInlineStartColor,
            duration: getComputedStyle(el, '::after').transitionDuration,
          })),
        );
        expect(surfaces).toHaveLength(4);
        for (const card of surfaces) {
          expect(card.fill).toContain('gradient');
          expect(card.duration).toBe('0s');
        }
        expect(new Set(surfaces.map((card) => card.accent)).size).toBeGreaterThan(2);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
      }).toPass({ timeout: 3000 });
    }
  });
}
