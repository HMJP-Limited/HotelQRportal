import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  STAFF_PORTAL_THEMES,
  type StaffPortalTheme,
} from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
test.describe.configure({ mode: 'parallel' });
const designs = STAFF_PORTAL_THEMES.filter((t) => t.family !== 'Original themes');
const live = {
  propertyId,
  totalInFlight: 3,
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
      number: '1049',
      outletId,
      status: 'ready',
      sla: 'on_track',
      ageSeconds: 240,
      outlet: { nameI18n: { en: 'Palm Court' } },
      room: null,
      table: { label: '08' },
      items: [{ id: 'item2', quantity: 1, menuItemSnapshot: { name: 'Fresh juice' } }],
    },
    {
      id: 'order3',
      number: '1051',
      outletId,
      status: 'accepted',
      sla: 'at_risk',
      ageSeconds: 720,
      outlet: { nameI18n: { en: 'Palm Court' } },
      room: { number: '108' },
      table: null,
      items: [{ id: 'item3', quantity: 1, menuItemSnapshot: { name: 'Breakfast' } }],
    },
  ],
};
async function setup(page: Page, state: { theme: StaffPortalTheme }, role = 'group_admin') {
  await fixture(page, role);
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: state.theme } }),
  );
  await page.route('**/api/v1/staff/property/*/live', (r) =>
    r.fulfill({
      json: {
        ...live,
        activeOrders: live.activeOrders.map((order) => ({
          ...order,
          paymentMethod: 'cash',
          totalMinor: 150000,
          currency: 'NGN',
          placedAt: '2026-11-03T10:00:00Z',
        })),
      },
    }),
  );
  await page.route('**/api/v1/staff/outlet/*/shift-report?*', (r) =>
    r.fulfill({
      json: {
        date: '2026-11-03',
        timeZone: 'Africa/Lagos',
        totalOrders: 3,
        completedOrders: 0,
        voidedOrders: 0,
        compedOrders: 0,
        grossRevenueMinor: 0,
        refundMinor: 0,
        netRevenueMinor: 0,
        averageOrderMinor: 0,
        voidRate: 0,
        deliveryTimeP50Seconds: 0,
        deliveryTimeP95Seconds: 0,
        topItems: [],
        peakHours: [],
      },
    }),
  );
  await page.route('**/api/v1/staff/property/*/analytics?*', (r) =>
    r.fulfill({
      json: {
        currency: 'NGN',
        timeZone: 'Africa/Lagos',
        from: '2026-11-01',
        to: '2026-11-03',
        totalOrders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
        grossRevenueMinor: 0,
        refundMinor: 0,
        netRevenueMinor: 0,
        averageOrderMinor: 0,
        cartStarts: 0,
        placedCarts: 0,
        abandonedCarts: 0,
        conversionRate: 0,
        averageRating: null,
        ratingCount: 0,
        recommendationOpportunities: 0,
        recommendationAttachments: 0,
        recommendationAttachmentRate: 0,
        reservationHandoffs: 0,
        reservationHandoffSources: [],
        daily: [],
        peakHours: [],
        outlets: [],
        paymentMethods: [],
        items: [],
      },
    }),
  );
  await page.route('**/api/v1/admin/finance/report?*', (r) =>
    r.fulfill({
      json: {
        currency: 'NGN',
        revenueMinor: 0,
        costOfGoodsMinor: 0,
        grossProfitMinor: 0,
        operatingExpenseMinor: 0,
        operatingContributionMinor: 0,
        missingCostLines: 0,
        byCategory: [],
        daily: [],
        budgets: [],
      },
    }),
  );
}
async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1);
  const header = page.locator('.staff-topbar');
  await expect(header).toHaveCSS('position', 'fixed');
  const overlaps = await header.evaluate((el) => {
    const leading = el.querySelector('.staff-topbar__leading')!.getBoundingClientRect();
    const actions = el.querySelector('.staff-topbar__actions')!.getBoundingClientRect();
    return leading.right > actions.left + 1;
  });
  expect(overlaps, 'header context must not overlap actions').toBe(false);
}
for (const design of designs) {
  test(`${design.name}: responsive dashboard, real filters, drawer and navigation`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await setup(page, { theme: design.id });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
      await expect(page.locator('html')).toHaveAttribute(
        'data-staff-navigation',
        design.navigation,
      );
      await expect(
        page.getByRole('button', { name: 'View order 1048', exact: true }),
      ).toBeVisible();
      await fits(page);
      expect(
        await page.locator('.dashboard-page').evaluate((el) => getComputedStyle(el).fontFamily),
      ).toContain('Inter');
      if (design.layout === 'board') await expect(page.locator('.dashboard-lane')).toHaveCount(3);
      if (width > 900) {
        await expect(page.locator('aside.staff-sidebar')).toHaveCSS('position', 'fixed');
        if (design.navigation === 'rail') {
          expect(
            await page
              .locator('aside.staff-sidebar')
              .evaluate((el) => el.getBoundingClientRect().width),
          ).toBe(72);
          await expect(
            page
              .locator('aside.staff-sidebar')
              .getByRole('link', { name: 'Outlet Management', exact: true }),
          ).toBeVisible();
        }
      }
      await page.getByRole('button', { name: 'Ready', exact: true }).click();
      await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole('button', { name: 'View order 1049', exact: true }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Attention', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'View order 1051', exact: true }),
      ).toBeVisible();
      await page.getByRole('searchbox', { name: 'Search orders' }).fill('1048');
      await expect(page.getByRole('button', { name: 'View order 1051', exact: true })).toHaveCount(
        0,
      );
      await page.getByRole('button', { name: 'View order 1048', exact: true }).click();
      await expect(page.getByRole('dialog')).toContainText('2 × Jollof rice');
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'View order 1048', exact: true }),
      ).toBeFocused();
      await page.getByRole('searchbox', { name: 'Search orders' }).fill('');
      await page.getByRole('button', { name: 'All', exact: true }).click();
      if (width === 1440 || width === 390) {
        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze();
        expect(result.violations).toEqual([]);
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          window.scrollTo(0, 0);
        });
        if (process.env.STAFF_DESIGN_SCREENSHOTS)
          await page.screenshot({
            path: `/tmp/hotelqr-production-${design.id}-${width}.png`,
            fullPage: true,
          });
      }
      if (width <= 900) {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Staff navigation' })).toBeVisible();
        await page
          .getByRole('dialog', { name: 'Staff navigation' })
          .getByRole('link', { name: 'Outlet Management', exact: true })
          .click();
        await expect(
          page.getByRole('heading', { name: 'Outlet Management', exact: true }),
        ).toBeVisible();
        await expect(page.getByRole('dialog', { name: 'Staff navigation' })).not.toBeVisible();
      }
    }
    expect(errors).toEqual([]);
  });
  test(`${design.name}: consistent operational and management pages`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await setup(page, { theme: design.id });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const path of [
        '/kds',
        '/runner',
        '/manager',
        '/finance',
        '/security',
        '/restaurant',
        '/management/outlets',
        '/management/destinations',
        '/management/dishes',
        '/management/outlet-menu',
        '/management/qr-cards',
      ]) {
        await page.goto(path);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
        await fits(page);
        if (width === 1440 || width === 320) {
          const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
          expect(result.violations, `${design.name} ${path} ${width}px`).toEqual([]);
        }
      }
      await page.goto('/management/outlets');
      await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await fits(page);
    }
    expect(errors).toEqual([]);
  });
}
test('saved choices update an open staff session, persist across reload, and preserve staff permissions', async ({
  page,
}) => {
  const state: { theme: StaffPortalTheme } = { theme: 'command_desk' };
  await setup(page, state, 'waiter');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'command_desk');
  state.theme = 'dispatch';
  await page.getByRole('button', { name: 'Refresh workspace', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'dispatch');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'dispatch');
  await expect(page.getByRole('heading', { name: 'Your daily workspaces' })).toBeVisible();
  await expect(
    page.locator('aside.staff-sidebar').getByRole('link', { name: 'Finance', exact: true }),
  ).toHaveCount(0);
  await page.goto('/settings/appearance');
  await expect(
    page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
  ).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
});
