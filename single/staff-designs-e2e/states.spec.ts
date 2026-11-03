import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';

test.describe.configure({ mode: 'parallel' });
for (const theme of ['command_desk', 'service_workspace', 'courtyard']) {
  test(`${theme}: busy queue pagination, search across hidden orders, empty and failed refresh states`, async ({
    page,
  }) => {
    await fixture(page);
    let failure = false;
    await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme } }));
    const orders = Array.from({ length: 16 }, (_, n) => ({
      id: `order-${n}`,
      number: `200${n}`,
      outletId,
      status: n === 15 ? 'ready' : 'placed',
      sla: 'on_track',
      ageSeconds: 60,
      outlet: { nameI18n: { en: 'Palm Court' } },
      room: { number: `${n}` },
      table: null,
      items: [{ id: `item-${n}`, quantity: 1, menuItemSnapshot: { name: 'Breakfast' } }],
    }));
    await page.route('**/api/v1/staff/property/*/live', (r) =>
      failure
        ? r.fulfill({ status: 503, json: { error: { message: 'Offline' } } })
        : r.fulfill({
            json: {
              propertyId,
              totalInFlight: orders.length,
              completedToday: 0,
              activeOrders: orders,
            },
          }),
    );
    await page.goto('/');
    const views = page.getByRole('button', { name: /^View order / });
    await expect(views).toHaveCount(theme === 'service_workspace' ? 13 : 12);
    if (theme === 'service_workspace')
      await expect(
        page.getByRole('button', { name: 'View order 20015', exact: true }),
      ).toBeVisible();
    await page.getByRole('button', { name: 'Show more orders', exact: true }).click();
    await expect(views).toHaveCount(16);
    await page.getByRole('searchbox', { name: 'Search orders' }).fill('20015');
    await expect(views).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'Search orders' }).fill('No matching guest');
    await expect(page.getByText('No orders match your search or filters.')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search orders' }).fill('');
    failure = true;
    await page.getByRole('button', { name: 'Refresh service overview', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('The last successful snapshot is shown', {
      timeout: 15000,
    });
    await expect(views).not.toHaveCount(0);
  });
}

test('every theme supports touch entry, dark system preference and right-to-left navigation', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  try {
    await fixture(page);
    let theme = 'command_desk';
    await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme } }));
    for (const design of STAFF_PORTAL_THEMES.filter((t) => t.family !== 'Original themes')) {
      theme = design.id;
      await page.goto('/management/outlets');
      await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme);
      const dark = design.family === 'Modern Graphite';
      await expect(page.locator('html')).toHaveCSS('color-scheme', dark ? 'dark' : 'light');
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Staff navigation' });
      await drawer.getByRole('combobox', { name: 'Dashboard language' }).selectOption('ar');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await page.keyboard.press('Escape');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
      const input = page.getByRole('dialog').locator('input').first();
      expect(
        await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        localStorage.removeItem('hotelqr.staff.locale');
      });
    }
    expect(
      (await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()).violations,
    ).toEqual([]);
  } finally {
    await context.close();
  }
});

test('SPA navigation preserves dashboard themes and restores the independent authentication palette', async ({
  page,
}) => {
  await fixture(page);
  await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme: 'dispatch' } }));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'dispatch');
  await page.evaluate(() => {
    history.pushState({}, '', '/login');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.staff-shell')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'slate_operations');
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'dispatch');
});
