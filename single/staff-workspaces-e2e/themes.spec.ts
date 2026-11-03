import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, navigate, propertyId, outletId } from './fixtures.js';

type ThemeState = { theme: string; failSave?: boolean };
async function themes(page: Page, state: ThemeState, role = 'group_admin') {
  await fixture(page, role);
  await page.route('**/api/v1/staff/appearance', async (route) => {
    if (route.request().method() === 'PUT') {
      if (state.failSave) {
        state.failSave = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Save temporarily unavailable.' } },
        });
      }
      if (role !== 'group_admin')
        return route.fulfill({ status: 403, json: { error: { message: 'Super admin required' } } });
      state.theme = route.request().postDataJSON().theme;
    }
    return route.fulfill({ json: { theme: state.theme } });
  });
  await page.route('**/api/v1/staff/property/*/live', (route) =>
    route.fulfill({
      json: {
        propertyId,
        totalInFlight: 2,
        completedToday: 86,
        activeOrders: [
          {
            id: 'order1',
            number: '1048',
            outletId,
            status: 'preparing',
            sla: 'breached',
            ageSeconds: 1440,
            outlet: { nameI18n: { en: 'Palm Court' } },
            room: { number: '204' },
            table: null,
            items: [{ id: 'item1', quantity: 2, menuItemSnapshot: { name: 'Jollof rice' } }],
          },
          {
            id: 'order2',
            number: '1047',
            outletId,
            status: 'ready',
            sla: 'on_track',
            ageSeconds: 240,
            outlet: { nameI18n: { en: 'Palm Court' } },
            room: null,
            table: { label: '08' },
            items: [{ id: 'item2', quantity: 1, menuItemSnapshot: { name: 'Fresh juice' } }],
          },
        ],
      },
    }),
  );
}

test('QR Admin theme choices apply to reloaded and fresh staff sessions', async ({
  page,
  browser,
}) => {
  const state = { theme: 'slate_operations' };
  await themes(page, state);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'slate_operations');
  state.theme = 'graphite_night';
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
  const context = await browser.newContext();
  const staff = await context.newPage();
  await themes(staff, state, 'waiter');
  await staff.goto(new URL('/', page.url()).href);
  await expect(staff.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
  await context.close();
});
test('staff cannot edit the active theme through a legacy settings URL', async ({ page }) => {
  await themes(page, { theme: 'graphite_night' });
  await page.goto('/settings/appearance');
  await expect(
    page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
  ).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
});
test('property admins receive the QR Admin location without an appearance editor', async ({
  page,
}) => {
  await themes(page, { theme: 'graphite_night' }, 'property_admin');
  await page.goto('/settings/appearance');
  await expect(
    page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
  ).toBeVisible();
  await expect(page.locator('.appearance-page')).toHaveCount(0);
});

for (const theme of ['slate_operations', 'graphite_night']) {
  test(`${theme}: operational screens and remaining settings keep readable surfaces`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await themes(page, { theme });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/admin/staff?*', (route) =>
      route.fulfill({
        json: {
          items: [],
          nextCursor: null,
          totals: { active: 0, invited: 0, suspended: 0, inactive: 0 },
        },
      }),
    );
    await page.route('**/api/v1/admin/finance/report?*', (route) =>
      route.fulfill({
        json: {
          currency: 'NGN',
          revenueMinor: 0,
          costOfGoodsMinor: 0,
          grossProfitMinor: 0,
          operatingExpenseMinor: 0,
          operatingContributionMinor: 0,
          missingCostLines: 0,
          byCategory: [],
          budgets: [],
        },
      }),
    );
    await page.route('**/api/v1/staff/outlet/*/kds', (route) =>
      route.fulfill({
        json: [
          {
            id: 'ticket',
            number: '1048',
            status: 'placed',
            revision: 1,
            placedAt: new Date().toISOString(),
            scheduledFor: null,
            deliveryEtaSeconds: 900,
            notes: 'Guest allergy noted',
            printJob: null,
            items: [
              {
                id: 'ticket-item',
                outletMenuItemId: 'menu',
                quantity: 1,
                status: 'pending',
                menuItemSnapshot: { name: 'Breakfast', allergenTags: ['milk'] },
                outletMenuItem: { availability86s: [], kitchenStation: 'general' },
              },
            ],
          },
        ],
      }),
    );
    for (const path of [
      '/kds',
      '/runner',
      '/finance',
      '/team',
      '/security',
      '/restaurant',
      '/privacy',
      '/audit',
      '/settings/general',
      '/settings/allergens',
      '/settings/retention',
      '/settings/printers',
      '/payments/firs',
      '/payments/room-charges',
      '/management/destinations',
      '/management/dishes',
      '/management/qr-cards',
    ]) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      if (path === '/kds') await expect(page.getByText('Allergens: milk')).toBeVisible();
      const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(result.violations, `${theme} ${path}`).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        path,
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });
  test(`${theme}: dashboard filters, accessible drawers and responsive settings`, async ({
    page,
  }, testInfo) => {
    await themes(page, { theme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme);
    await expect(
      page.getByRole('heading', {
        name: theme === 'slate_operations' ? 'Service orders' : 'Service queue',
      }),
    ).toBeVisible();
    await expect(page.getByText('Completed today')).toBeVisible();
    for (const link of await page.locator('aside.staff-sidebar .staff-navigation a').all())
      await expect(link.locator('svg')).toHaveCount(1);
    await expect(page.locator('.staff-topbar__property')).toContainText('Ternopil Test Hotel');
    const design = await page.evaluate(() => ({
      font: getComputedStyle(document.body).fontFamily,
      sidebarWidth: document.querySelector('.staff-sidebar')?.getBoundingClientRect().width,
      topbarHeight: document.querySelector('.staff-topbar')?.getBoundingClientRect().height,
      metricColumns: getComputedStyle(
        document.querySelector('.metric-grid')!,
      ).gridTemplateColumns.split(' ').length,
      attentionColumns: getComputedStyle(
        document.querySelector('.dashboard-secondary')!,
      ).gridTemplateColumns.split(' ').length,
    }));
    expect(design.font).toContain('Inter Variable');
    if (testInfo.project.name === 'desktop') {
      expect(design.sidebarWidth).toBeGreaterThanOrEqual(220);
      expect(design.sidebarWidth).toBeLessThanOrEqual(280);
      await expect(page.locator('aside.staff-sidebar')).toHaveCSS('position', 'fixed');
      await expect(page.locator('.staff-topbar')).toHaveCSS('position', 'fixed');
      expect(design.topbarHeight).toBe(80);
      expect(design.metricColumns).toBe(4);
      expect(design.attentionColumns).toBe(1);
    } else {
      expect(design.metricColumns).toBe(2);
      expect(design.attentionColumns).toBe(1);
    }
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toBeVisible();
    if (theme === 'graphite_night')
      await expect(page.locator('.dashboard-order-grid')).toBeVisible();
    else await expect(page.locator('.dashboard-table')).toBeVisible();
    await page.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'View order 1047', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'All', exact: true }).click();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    if (process.env.STAFF_WORKSPACE_SCREENSHOTS)
      await page.screenshot({
        path: `/tmp/hotelqr-${theme}-${testInfo.project.name}.png`,
        fullPage: true,
      });
    await page.getByRole('button', { name: 'View order 1048', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('2 × Jollof rice');
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toBeFocused();
    for (const path of [
      '/settings/appearance',
      '/settings/currencies',
      '/payments/providers',
      '/management/outlets',
    ]) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    }
    await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  });
}

test('a saved theme stays usable when a later settings refresh fails', async ({ page }) => {
  await themes(page, { theme: 'graphite_night' });
  await page.goto('/management/outlets');
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
  await page.route('**/api/v1/staff/appearance', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Offline' } } }),
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
  await expect(page.getByText(/Theme settings could not be refreshed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add outlet', exact: true })).toBeEnabled();
});
