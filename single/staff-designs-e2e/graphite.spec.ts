import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { adminFixture } from '../owner-auth-e2e/administration-fixture.js';

test.describe.configure({ mode: 'parallel' });
const secondOutlet = '55555555-5555-4555-8555-555555555555';
async function graphite(page: Page) {
  await fixture(page);
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: 'graphite_night' } }),
  );
  await page.route('**/api/v1/staff/outlets', (r) =>
    r.fulfill({
      json: [
        {
          id: outletId,
          propertyId,
          nameI18n: { en: 'Palm Court' },
          isAcceptingOrders: true,
          pausedReason: null,
        },
        {
          id: secondOutlet,
          propertyId,
          nameI18n: { en: 'Garden Bar' },
          isAcceptingOrders: false,
          pausedReason: 'Preparing for evening service',
        },
      ],
    }),
  );
  await page.route('**/api/v1/staff/property/*/live', (r) =>
    r.fulfill({
      json: {
        propertyId,
        totalInFlight: 3,
        completedToday: 86,
        activeOrders: [
          {
            id: 'one',
            number: '1048',
            outletId,
            status: 'preparing',
            sla: 'breached',
            ageSeconds: 1440,
            outlet: { nameI18n: { en: 'Palm Court' } },
            room: { number: '204' },
            table: null,
            items: [
              { id: 'one-item', quantity: 2, menuItemSnapshot: { name: 'Jollof rice' } },
              {
                id: 'one-side',
                quantity: 1,
                menuItemSnapshot: { name: 'Grilled seasonal vegetables with herb dressing' },
              },
              { id: 'one-drink', quantity: 1, menuItemSnapshot: { name: 'Sparkling water' } },
            ],
          },
          {
            id: 'two',
            number: '1049',
            outletId: secondOutlet,
            status: 'ready',
            sla: 'on_track',
            ageSeconds: 240,
            outlet: { nameI18n: { en: 'Garden Bar' } },
            room: null,
            table: { label: '08' },
            items: [{ id: 'two-item', quantity: 1, menuItemSnapshot: { name: 'Fresh juice' } }],
          },
          {
            id: 'three',
            number: '1051',
            outletId,
            status: 'accepted',
            sla: 'at_risk',
            ageSeconds: 600,
            outlet: { nameI18n: { en: 'Palm Court' } },
            room: { number: '108' },
            table: null,
            items: [{ id: 'three-item', quantity: 1, menuItemSnapshot: { name: 'Breakfast' } }],
          },
        ],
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
        expenseCount: 0,
        daily: [],
        byCategory: [],
        budgets: [],
      },
    }),
  );
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await expect(page.locator('.staff-topbar')).toHaveCSS('position', 'fixed');
  expect(
    await page
      .locator('.staff-topbar')
      .evaluate(
        (el) =>
          el.querySelector('.staff-topbar__leading')!.getBoundingClientRect().right <=
          el.querySelector('.staff-topbar__actions')!.getBoundingClientRect().left + 1,
      ),
  ).toBe(true);
}
test('Graphite Night refresh: service hierarchy, mint actions, keyboard focus and responsive shell', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await graphite(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [1920, 1440, 1024, 768, 390, 320, 844]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 1000 });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', 'graphite_night');
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toBeVisible();
    await fits(page);
    const geometry = await page.evaluate(() => ({
      nav: getComputedStyle(document.documentElement).getPropertyValue('--staff-nav').trim(),
      columns: getComputedStyle(
        document.querySelector('.dashboard-layout')!,
      ).gridTemplateColumns.split(' ').length,
      font: getComputedStyle(document.body).fontFamily,
    }));
    expect(geometry.nav).toBe('#0c1117');
    expect(geometry.font).toContain('Inter Variable');
    expect(geometry.columns).toBe(width >= 1440 ? 2 : 1);
    await expect(
      page.getByRole('link', { name: 'Open service board', exact: false }),
    ).toHaveAttribute('href', /^\/manager\?outletId=/);
    await expect(page.locator('.dashboard-filters button')).toHaveCount(3);
    await expect(page.locator('.graphite-order-items').first()).toContainText('Jollof rice');
    await expect(page.locator('.graphite-order-items').first()).toContainText('+1 more item');
    await expect(page.locator('.dashboard-order-grid')).toBeVisible();
    await page.getByRole('button', { name: 'Show Garden Bar orders', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Filter by outlet' })).toHaveValue(
      secondOutlet,
    );
    await expect(page.locator('#dashboard-orders')).toBeFocused();
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'View order 1049', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Show Garden Bar orders', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Filter by outlet' })).toHaveValue('all');
    await page.getByRole('button', { name: 'Attention', exact: true }).click();
    await expect(page.getByRole('button', { name: 'View order 1051', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'View order 1049', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'View order 1048', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('2 × Jollof rice');
    await expect(page.getByRole('dialog')).toContainText('Sparkling water');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'View order 1048', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo(0, 0);
    });
    if (width === 1440 || width === 390) {
      if (width === 1440) {
        const footers = await page.locator('.dashboard-order-grid .dashboard-order > footer').all();
        expect(
          Math.abs((await footers[0].boundingBox())!.y - (await footers[1].boundingBox())!.y),
        ).toBeLessThanOrEqual(1);
      }
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await page.screenshot({ path: `/tmp/hotelqr-graphite-refresh-${width}.png`, fullPage: true });
    }
    if (width <= 900) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Staff navigation' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  }
  expect(errors).toEqual([]);
});
test('Graphite shared pages and native outlet forms retain contrast and fit narrow screens', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await graphite(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of [
      '/kds',
      '/runner',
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
      await fits(page);
      expect(
        (await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()).violations,
      ).toEqual([]);
    }
    await page.goto('/management/outlets');
    await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});
test('QR Admin describes and previews the refreshed Graphite theme with the existing identifier', async ({
  page,
}) => {
  await adminFixture(page);
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: 'graphite_night' } }),
  );
  await page.goto(
    `${process.env.STAFF_DESIGN_OWNER_ORIGIN ?? 'http://127.0.0.1:3403'}/settings/appearance`,
  );
  const card = page
    .locator('.owner-theme-choice')
    .filter({ has: page.getByRole('radio', { name: /^Graphite Night/ }) });
  await expect(card.getByRole('radio')).toBeChecked();
  await expect(card).toContainText('mint actions');
  await expect(card.locator('.owner-theme-preview--graphite_night')).toBeVisible();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
});
