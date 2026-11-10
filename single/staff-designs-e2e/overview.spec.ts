import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
const secondOutlet = '55555555-5555-4555-8555-555555555555';
async function setup(page: Page, role = 'group_admin') {
  const f = await fixture(page, role),
    state = {
      theme: 'command_desk',
      failure: false,
      propertyFailure: false,
      orders: [
        {
          id: 'old',
          number: 'OLD-001',
          outletId,
          status: 'placed',
          sla: 'breached',
          ageSeconds: 70 * 86400 + 7200,
          outlet: { nameI18n: { en: 'Palm Court' } },
          room: { number: '204' },
          table: null,
          items: [{ id: 'old-item', quantity: 2, menuItemSnapshot: { name: 'Jollof rice' } }],
        },
        {
          id: 'risk',
          number: 'RISK-002',
          outletId,
          status: 'preparing',
          sla: 'at_risk',
          ageSeconds: 900,
          outlet: { nameI18n: { en: 'Palm Court' } },
          room: { number: '108' },
          table: null,
          items: [{ id: 'risk-item', quantity: 1, menuItemSnapshot: { name: 'Breakfast' } }],
        },
        {
          id: 'ready',
          number: 'READY-003',
          outletId: secondOutlet,
          status: 'ready',
          sla: 'on_track',
          ageSeconds: 240,
          outlet: { nameI18n: { en: 'Garden Bar' } },
          room: null,
          table: { label: '08' },
          items: [{ id: 'ready-item', quantity: 3, menuItemSnapshot: { name: 'Fresh juice' } }],
        },
      ],
    };
  const reads: string[] = [];
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: state.theme } }),
  );
  await page.route('**/api/v1/admin/properties', (r) =>
    r.fulfill(
      state.propertyFailure
        ? { status: 503, json: { error: { message: 'Property list unavailable' } } }
        : { json: [{ id: propertyId, name: 'Ternopil Test Hotel', timeZone: 'Africa/Lagos' }] },
    ),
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
  await page.route('**/api/v1/staff/property/*/live', (r) => {
    reads.push(r.request().url());
    return r.fulfill(
      state.failure
        ? { status: 503, json: { error: { message: 'Service data unavailable' } } }
        : {
            json: {
              propertyId,
              totalInFlight: state.orders.length,
              completedToday: 87,
              activeOrders: state.orders,
            },
          },
    );
  });
  return { ...f, state, reads };
}
test('scope, stage counts, SLA priority and property-wide completions remain honest when filtering', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/');
  await expect(page.locator('.overview-stage-summary').first()).toContainText('1');
  await expect(page.locator('.overview-backlog')).toContainText(
    '1 order has been open for at least 24 hours',
  );
  await expect(page.locator('.dashboard-table')).toContainText('70d 2h');
  await page.getByRole('button', { name: 'Show Garden Bar orders', exact: true }).click();
  await expect(page.getByRole('button', { name: /Filter active orders: 1\./ })).toBeVisible();
  await expect(page.locator('.dashboard-metric').last()).toContainText('87');
  await expect(page.locator('.dashboard-metric').last()).toContainText('Property total');
  await expect(page.locator('.overview-snapshot')).toContainText('Garden Bar');
  await expect(
    page.getByRole('link', { name: 'Open service board', exact: false }),
  ).toHaveAttribute('href', new RegExp(`outletId=${secondOutlet}`));
  await expect(page.getByRole('button', { name: 'View order OLD-001', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Sort orders', exact: true }).selectOption('newest');
  await expect(page.locator('.dashboard-table tbody tr').first()).toContainText('READY-003');
  await page.getByRole('combobox', { name: 'Sort orders', exact: true }).selectOption('priority');
  await expect(page.locator('.dashboard-table tbody tr').first()).toContainText('OLD-001');
  expect(f.writes).toHaveLength(0);
});
test('open order details follow refreshed stages and explicitly identify orders leaving the active queue', async ({
  page,
}) => {
  await page.clock.install();
  const f = await setup(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'View order OLD-001', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await expect(
    drawer
      .locator('dt')
      .filter({ hasText: /^Elapsed at snapshot$/ })
      .locator('+ dd'),
  ).toHaveText('70d 2h');
  await expect(
    drawer.getByRole('link', { name: 'Open service board', exact: true }),
  ).toHaveAttribute('href', new RegExp(`outletId=${outletId}`));
  f.state.orders[0].status = 'ready';
  await page.clock.fastForward(16000);
  await expect(drawer.locator('dd').first()).toHaveText('Ready');
  f.state.orders = f.state.orders.filter((order) => order.id !== 'old');
  await page.clock.fastForward(16000);
  await expect(drawer.getByRole('status')).toContainText('no longer in the active queue');
  await page.keyboard.press('Escape');
  expect(f.writes).toHaveLength(0);
});
test('failed initial reads show unavailable metrics and failed refreshes keep the last snapshot', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.failure = true;
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Try refreshing again', { timeout: 20000 });
  await expect(page.locator('.dashboard-metric').first().locator('strong')).toHaveText('—');
  await expect(
    page.getByText('All active orders are within their service targets.', { exact: true }),
  ).toHaveCount(0);
  f.state.failure = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.dashboard-metric').first().locator('strong')).toHaveText('3');
  f.state.failure = true;
  await page.getByRole('button', { name: 'Refresh service overview', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('The last successful snapshot is shown', {
    timeout: 20000,
  });
  await expect(page.locator('.dashboard-metric').first().locator('strong')).toHaveText('3');
  await expect(page.locator('.overview-snapshot')).toHaveClass(/is-stale/);
});
test('property lookup errors do not show an administrative user a restricted-role fallback', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.propertyFailure = true;
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 20000 });
  await expect(
    page.getByRole('heading', { name: 'Your daily workspaces', exact: true }),
  ).toHaveCount(0);
  // The shell may still read its authorized notification snapshot. The page
  // must keep operational metrics unavailable until its property scope resolves.
  await expect(page.locator('.metric-grid')).toHaveCount(0);
  f.state.propertyFailure = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View order OLD-001', exact: true })).toBeVisible();
});
test('restricted roles retain their daily workspaces without querying property-wide operational data', async ({
  page,
}) => {
  const f = await setup(page, 'waiter');
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Your daily workspaces', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.metric-grid')).toHaveCount(0);
  expect(f.reads).toHaveLength(0);
  await expect(page.getByRole('link', { name: 'Runner', exact: true }).last()).toBeVisible();
});
for (const design of STAFF_PORTAL_THEMES) {
  test(`${design.id}: refreshed Overview respects the active theme on desktop, tablet and phone`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const f = await setup(page);
    f.state.theme = design.id;
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
    await expect(
      page.getByRole('button', { name: 'View order OLD-001', exact: true }),
    ).toBeVisible();
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${design.id} ${width}`,
      ).toBe(true);
      await page.getByRole('button', { name: 'Ready', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'View order READY-003', exact: true }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'All', exact: true }).click();
      await page
        .getByRole('combobox', { name: 'Filter by outlet', exact: true })
        .selectOption(outletId);
      await expect(
        page.getByRole('button', { name: 'View order READY-003', exact: true }),
      ).toHaveCount(0);
      await page
        .getByRole('combobox', { name: 'Filter by outlet', exact: true })
        .selectOption('all');
      await page.getByRole('button', { name: 'View order OLD-001', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('2 × Jollof rice');
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'View order OLD-001', exact: true }),
      ).toBeFocused();
      if ([1440, 390, 320].includes(width)) {
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        await page.screenshot({
          path: `/srv/hotelqr-provisioning/20261110-staff-overview/${design.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-${width}.png`,
          fullPage: width === 1440,
        });
      }
    }
  });
}
