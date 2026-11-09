import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture } from './administration-fixture.js';

async function fixture(page: Page, empty = false) {
  const source = await adminFixture(page);
  let fail = false;
  const n = (v: number) => (empty ? 0 : v);
  await page.route('**/api/v1/superadmin/overview*', async (route) => {
    if (fail)
      return route.fulfill({ status: 503, json: { error: { message: 'Snapshot unavailable' } } });
    const period = new URL(route.request().url()).searchParams.get('period') ?? '24h';
    const placed = n(period === '24h' ? 24 : 72);
    const system = {
      period: { key: period, from: '2026-11-08T12:00:00.000Z', to: '2026-11-09T12:00:00.000Z' },
      coverage: {
        properties: 2,
        outlets: n(8),
        acceptingOutlets: n(7),
        rooms: n(52),
        tables: n(36),
        activeQrCards: n(88),
        activeProducts: n(124),
        availableMenuEntries: n(200),
        unavailableMenuEntries: n(12),
        guestSessions15m: n(18),
        newSessions: n(46),
      },
      orders: {
        placed,
        completed: n(16),
        cancelled: n(2),
        currentOpen: n(7),
        olderOpen: n(172),
        atRiskCurrent: n(3),
        ready: n(2),
        byStatus: empty
          ? []
          : [
              { status: 'placed', count: 4 },
              { status: 'completed', count: 16 },
              { status: 'preparing', count: 4 },
            ],
        trend: Array.from({ length: 8 }, (_, i) => ({
          from: new Date(Date.UTC(2026, 10, 8, 12 + i * 3)).toISOString(),
          to: new Date(Date.UTC(2026, 10, 8, 15 + i * 3)).toISOString(),
          count: n(i < 4 ? i + 1 : 2),
        })),
      },
      finance: {
        currencies: [
          {
            currency: 'NGN',
            capturedPaymentsMinor: empty ? '0' : period === '24h' ? '123456789' : '456789123',
            completedOrderValueMinor: empty ? '0' : '135000000',
            approvedExpensesMinor: empty ? '0' : '2500000',
          },
          {
            currency: 'USD',
            capturedPaymentsMinor: empty ? '0' : '12345',
            completedOrderValueMinor: empty ? '0' : '45678',
            approvedExpensesMinor: empty ? '0' : '1000',
          },
        ],
        pendingPayments: n(5),
        failedPaymentsInPeriod: n(1),
        openCashDays: n(3),
        expenseApprovals: n(2),
      },
      people: {
        byStatus: [
          { status: 'active', count: n(28) },
          { status: 'invited', count: n(2) },
        ],
        active: n(28),
        signedIn24h: n(12),
        onShift: n(9),
        mfaEnabled: n(16),
        ssoEnabledProperties: n(1),
      },
      service: { open: n(4), claimed: n(2), completedInPeriod: n(19) },
      inventory: {
        trackedProducts: n(70),
        locations: n(140),
        outOfStockLocations: n(3),
        reviewRequired: n(6),
      },
      queues: {
        printing: { pending: n(2), failed: n(1) },
        invoices: { pending: n(3), failed: n(2) },
        roomCharges: { pending: n(1), failed: 0 },
        webhooks: { pending: n(4), failed: 0 },
      },
      outlets: empty
        ? []
        : Array.from({ length: 8 }, (_, i) => ({
            id: `outlet-${i}`,
            propertyId: source.property.id,
            name: i === 0 ? 'Palm Court Restaurant' : `Outlet ${i + 1}`,
            type: 'restaurant',
            accepting: i !== 7,
            currentOpen: i === 0 ? 7 : 0,
            olderOpen: i === 0 ? 172 : 0,
            ordersInPeriod: i === 0 ? placed : 0,
            completedValue: [{ currency: 'NGN', amountMinor: '135000000' }],
          })),
      integrations: [
        {
          propertyId: source.property.id,
          propertyName: source.property.name,
          payments: 'paystack',
          roomCharges: 'local_ledger',
          printing: 'escpos',
          invoicing: 'sandbox',
          sso: true,
        },
      ],
    };
    return route.fulfill({
      json: {
        generatedAt: '2026-11-09T12:00:00Z',
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: { pendingManagerActions: n(2) },
        properties: [
          source.property,
          { ...source.property, id: 'second-property', name: 'Hotel Annex' },
        ],
        recentOrders: [],
        recentAudit: [],
        system,
      },
    });
  });
  return {
    fail: () => {
      fail = true;
    },
  };
}

test('shows every system area and separates historical backlog from current service', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/');
  const dashboard = page.locator('.system-overview');
  await expect(page.getByRole('heading', { name: 'System overview', exact: true })).toBeVisible();
  await expect(dashboard.locator('.sys-kpi').nth(2)).toContainText('7');
  await expect(dashboard.getByRole('button', { name: /Older open orders/ })).toContainText('172');
  for (const name of [
    'Money at a glance',
    'Outlet performance',
    'People & access',
    'Catalog & destinations',
    'Guest service',
    'Stock control',
    'Order status',
    'Delivery queues',
    'Integration setup',
    'Recent system activity',
  ])
    await expect(dashboard.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(dashboard.getByRole('link', { name: /Manager approvals/ })).toHaveAttribute(
    'href',
    'https://staff.example.test/manager',
  );
  await dashboard.getByText('View setup', { exact: true }).click();
  await expect(dashboard.getByText('sandbox', { exact: true })).toBeVisible();
  await expect(dashboard.getByRole('link', { name: 'Manage outlets' })).toHaveAttribute(
    'href',
    'https://staff.example.test/management/outlets',
  );
  await dashboard.getByRole('button', { name: 'Audit history', exact: true }).click();
  await expect(page).toHaveURL(/access\/audit$/);
});

test('period and currency controls update the report without combining currencies', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/');
  const dashboard = page.locator('.system-overview');
  await expect(dashboard.locator('.sys-kpi').first()).toContainText('NGN 1,234,567.89');
  await dashboard.getByRole('button', { name: '7 days', exact: true }).click();
  await expect(dashboard.locator('.sys-kpi').first()).toContainText('NGN 4,567,891.23');
  await expect(dashboard.locator('.sys-kpi').nth(1)).toContainText('72');
  await dashboard.getByLabel('Reporting currency', { exact: true }).selectOption('USD');
  await expect(dashboard.locator('.sys-kpi').first()).toContainText('USD 123.45');
  await expect(dashboard.locator('.sys-money')).toContainText('USD 456.78');
  await expect(dashboard.locator('.sys-money')).not.toContainText('NGN');
  await dashboard.getByRole('button', { name: '30 days', exact: true }).click();
  await expect(dashboard.getByRole('button', { name: '30 days', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dashboard.locator('.sys-kpi').first()).toContainText('USD 123.45');
});

test('outlet search and pagination work', async ({ page }) => {
  await fixture(page);
  await page.goto('/');
  await expect(page.getByRole('cell', { name: 'Outlet 8', exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Outlet 8', exact: false })).toBeVisible();
  await page.getByLabel('Find an outlet').fill('Palm Court');
  await expect(page.getByRole('cell', { name: /Palm Court Restaurant/ })).toBeVisible();
  await page.getByLabel('Find an outlet').fill('unknown outlet');
  await expect(page.getByText('No outlets match your search.')).toBeVisible();
});

test('empty hotel has no invented financial or activity data', async ({ page }) => {
  await fixture(page, true);
  await page.goto('/');
  const dashboard = page.locator('.system-overview');
  await expect(dashboard.locator('.sys-kpi').first()).toContainText('NGN 0.00');
  await expect(dashboard.getByText('No flagged exceptions')).toBeVisible();
  await expect(
    dashboard.getByText('No orders were placed in this reporting period.'),
  ).toBeVisible();
  await expect(dashboard.getByText(/No outlets have been created/)).toBeVisible();
});

test('layout fits all screen sizes and meets dashboard accessibility checks', async ({ page }) => {
  await fixture(page);
  await page.goto('/');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('heading', { name: 'System overview', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px page overflow`,
    ).toBe(true);
    await page.locator('.sys-table-scroll').evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await page.screenshot({
      path: `/srv/hotelqr-provisioning/20261109-system-overview/overview-${test.info().project.name}-${width}.png`,
      fullPage: width === 1440,
    });
    await page.locator('.sys-table-scroll').evaluate((el) => {
      el.scrollLeft = 0;
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const result = await new AxeBuilder({ page })
    .include('.system-overview')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
    [],
  );
});

test('failed refresh preserves the snapshot and offers a retry', async ({ page }) => {
  const source = await fixture(page);
  await page.goto('/');
  await expect(page.locator('.sys-kpi').first()).toContainText('NGN 1,234,567.89');
  source.fail();
  await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
  await expect(page.getByText(/Any displayed snapshot may be out of date/)).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator('.sys-kpi').first()).toContainText('NGN 1,234,567.89');
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
});
