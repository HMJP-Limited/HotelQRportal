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
  test('Director layout for ' + role, async ({ page }, info) => {
    await fixture(page, role);
    await page.route('**/api/**', (route) =>
      route.request().resourceType() === 'script' ? route.continue() : route.fallback(),
    );
    await page.goto('/security?propertyId=' + propertyId);
    const mobile = info.project.name === 'mobile';
    const frame = page.locator('[data-work-theme="accounts"]');
    const desktopSidebar = frame.locator(':scope > .rf-side');
    if (mobile) {
      await expect(desktopSidebar).toBeHidden();
      await frame.getByRole('button', { name: 'Open menu' }).click();
      const drawer = frame.getByRole('dialog', { name: label + ' menu' });
      await expect(drawer.locator('.rf-side')).toBeVisible();
      await drawer.getByRole('button', { name: 'Close menu' }).click();
    } else {
      await expect(desktopSidebar).toBeVisible({ timeout: 15000 });
    }
    await expect(page.getByRole('button', { name: 'Open profile' })).toContainText(label);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search workspace pages' })).toBeVisible();
    await page.keyboard.press('Escape');
    if (mobile) await frame.getByRole('button', { name: 'Open profile' }).click();
    await frame
      .locator('.rf-header')
      .getByRole('button', { name: 'My access', exact: true })
      .click();
    await expect(page).toHaveURL(/my-access/);
  });
}
