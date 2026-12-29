import { test, expect } from '@playwright/test';
import { fixture, propertyId } from './fixtures.js';
for (const [role, label] of Object.entries({
  manager: 'Hotel Manager',
  hotel_manager: 'Hotel Manager',
  supervisor: 'Shift Supervisor',
  accountant: 'Accounting',
  stock_keeper: 'Storekeeping',
  director: 'Director oversight',
})) {
  test('Director layout for ' + role, async ({ page }) => {
    await fixture(page, role);
    await page.route('**/api/**', (route) =>
      route.request().resourceType() === 'script' ? route.continue() : route.fallback(),
    );
    await page.goto('/security?propertyId=' + propertyId);
    await expect(page.locator('[data-work-theme="accounts"] .rf-side').first()).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('button', { name: 'Open profile' })).toContainText(label);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search workspace pages' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'My access', exact: true }).first().click();
    await expect(page).toHaveURL(/my-access/);
  });
}
