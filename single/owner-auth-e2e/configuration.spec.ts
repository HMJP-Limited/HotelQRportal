import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
import { configurationFeatures } from '../apps/superadmin/src/administration/configuration-data.js';
import { adminPages } from '../apps/superadmin/src/administration/navigation-data.js';
const secondId = '66666666-6666-4666-8666-666666666666',
  outletId = '22222222-2222-4222-8222-222222222222';
async function fixture(page: Page, empty = false) {
  const source = await adminFixture(page);
  let fail = false,
    reads = 0;
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) requests.push(r.url());
  });
  const first = {
    ...source.property,
    _count: { rooms: empty ? 0 : 43, menuItems: empty ? 0 : 3, users: 1 },
    outlets: empty
      ? []
      : [
          {
            id: outletId,
            nameI18n: { en: 'Palm Court' },
            type: 'restaurant',
            status: 'active',
            isAcceptingOrders: true,
            pausedReason: null,
            leadTimeMinutes: 15,
            _count: { tables: 33, outletMenuItems: 6 },
          },
        ],
  };
  const second = {
    ...source.property,
    id: secondId,
    name: 'Hotel Annex',
    locale: 'en-GB',
    baseCurrency: 'USD',
    timeZone: 'Europe/London',
    _count: { rooms: 8, menuItems: 0, users: 2 },
    outlets: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        nameI18n: { en: 'Annex dining' },
        type: 'restaurant',
        status: 'active',
        isAcceptingOrders: true,
        pausedReason: null,
        leadTimeMinutes: 20,
        _count: { tables: 2, outletMenuItems: 0 },
      },
    ],
  };
  await page.route('**/api/v1/superadmin/overview', async (route) => {
    reads++;
    if (fail)
      return route.fulfill({ status: 503, json: { error: { message: 'Snapshot unavailable' } } });
    return route.fulfill({
      json: {
        generatedAt: '2026-11-09T13:00:00Z',
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [first, second],
        recentOrders: [],
        recentAudit: [],
        system: {
          integrations: [
            {
              propertyId,
              propertyName: first.name,
              payments: empty ? null : 'paystack',
              roomCharges: 'local_ledger',
              printing: 'none',
              invoicing: 'sandbox',
              sso: false,
            },
            {
              propertyId: secondId,
              propertyName: second.name,
              payments: null,
              roomCharges: null,
              printing: null,
              invoicing: 'disabled',
              sso: true,
            },
          ],
        },
      },
    });
  });
  await page.route('**/api/v1/admin/properties', (route) =>
    route.fulfill({ json: [first, second] }),
  );
  await page.route(`**/api/v1/admin/properties/${propertyId}`, (route) =>
    route.fulfill({ json: first }),
  );
  await page.route(`**/api/v1/admin/properties/${secondId}`, (route) =>
    route.fulfill({ json: second }),
  );
  await page.route('**/api/v1/admin/staff?**', (route) =>
    route.fulfill({
      json: {
        items: [],
        nextCursor: null,
        totals: { active: 0, invited: 0, suspended: 0, inactive: 0 },
      },
    }),
  );
  return {
    fail: (v: boolean) => {
      fail = v;
    },
    reads: () => reads,
    requests,
    writes: source.writes,
    first,
    second,
  };
}

test('hub organizes every admin feature and real management handoff into six useful areas', async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto('/configuration');
  await expect(
    page.getByRole('heading', { name: 'Hotel configuration', exact: true }),
  ).toBeVisible();
  const features = page.locator('.config-feature-groups');
  await expect(features.locator('.config-group')).toHaveCount(8);
  for (const { section } of configurationFeatures) {
    if (!section || section === 'finance') continue;
    expect(adminPages).toHaveProperty(section);
    await expect(features.locator(`a[href^="/${section}?"]`), section).toHaveCount(1);
  }
  for (const path of [
    '/management/outlets',
    '/management/destinations',
    '/management/dishes',
    '/management/outlet-menu',
    '/restaurant',
    '/management/qr-cards',
  ])
    await expect(features.locator(`a[href="https://staff.example.test${path}"]`), path).toHaveCount(
      1,
    );
  await expect(features.getByText('Hotel-wide', { exact: true })).toBeVisible();
  await expect(features.getByText('Your account', { exact: true })).toBeVisible();
  await expect(page.locator('.config-stats')).toContainText('76');
  await expect(page.getByRole('heading', { name: 'Setup essentials', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Connections & services', exact: true }),
  ).toBeVisible();
  expect(source.writes).toHaveLength(0);
});

test('feature search and area filters make the full hub easy to browse', async ({ page }) => {
  await fixture(page);
  await page.goto('/configuration');
  const features = page.locator('.config-feature-groups');
  await page.getByLabel('Search configuration features').fill('Google Workspace');
  await expect(features.locator('.config-group')).toHaveCount(1);
  await expect(features.getByRole('link', { name: /Corporate SSO/ })).toBeVisible();
  await page.getByRole('button', { name: 'Clear configuration search' }).click();
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await expect(features.locator('.config-group')).toHaveCount(1);
  await expect(features.locator('.config-group-links > a')).toHaveCount(12);
  await page.getByLabel('Search configuration features').fill('not-a-real-feature');
  await expect(
    page.getByRole('heading', { name: 'No matching configuration features' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and show all areas' }).click();
  await expect(features.locator('.config-group')).toHaveCount(8);
});

test('settings navigation and reload keep the selected property instead of reverting to the first hotel', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/configuration');
  await page
    .getByRole('combobox', { name: 'Selected property', exact: true })
    .selectOption(secondId);
  await expect(page.locator('.config-property-name')).toContainText('Hotel Annex');
  const link = page.locator('.config-feature-groups a[href^="/settings/general?"]');
  await expect(link).toHaveAttribute('href', `/settings/general?propertyId=${secondId}`);
  await link.click();
  await expect(page).toHaveURL(/\/settings\/general$/);
  await expect(page.getByRole('combobox', { name: 'Selected property', exact: true })).toHaveValue(
    secondId,
  );
  await expect(page.locator('input[name="name"]')).toHaveValue('Hotel Annex');
  await page.reload();
  await expect(page.locator('input[name="name"]')).toHaveValue('Hotel Annex');
});

test('direct-link scope is validated before protected page requests and canonical URLs keep normal history', async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto(`/settings/general?propertyId=${secondId}`);
  await expect(page.locator('input[name="name"]')).toHaveValue('Hotel Annex');
  await expect(page).toHaveURL(/\/settings\/general$/);
  const foreign = '99999999-9999-4999-8999-999999999999';
  await page.goto(`/settings/general?propertyId=${foreign}`);
  await expect(page.locator('input[name="name"]')).toHaveValue(source.first.name);
  expect(source.requests.filter((url) => url.includes('/api/') && url.includes(foreign))).toEqual(
    [],
  );
  await page.route('**/api/v1/superadmin/overview', (route) =>
    route.fulfill({
      json: {
        generatedAt: '2026-11-09T13:00:00Z',
        scope: { mode: 'single_hotel', properties: 0 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.goto(`/configuration?propertyId=${foreign}`);
  await expect(
    page.getByRole('status').filter({ hasText: 'No accessible property' }),
  ).toBeVisible();
  expect(source.requests.filter((url) => url.includes('/api/') && url.includes(foreign))).toEqual(
    [],
  );
});

test('staff, audit and privacy workspaces open in the selected property', async ({ page }) => {
  const source = await fixture(page);
  await page.goto(`/configuration?propertyId=${secondId}`);
  await page.locator('.config-feature-groups a[href^="/access/staff?"]').click();
  await expect(page.getByRole('combobox', { name: 'Property', exact: true })).toHaveValue(secondId);
  await expect
    .poll(() =>
      source.requests.some(
        (url) => url.includes('/admin/staff?') && url.includes(`propertyId=${secondId}`),
      ),
    )
    .toBe(true);
  await page.goto('/configuration');
  await page.locator('.config-feature-groups a[href^="/access/audit?"]').click();
  await expect(page.getByRole('combobox', { name: 'Property', exact: true })).toHaveValue(secondId);
  await expect
    .poll(() =>
      source.requests.some(
        (url) => url.includes('/admin/audit?') && url.includes(`propertyId=${secondId}`),
      ),
    )
    .toBe(true);
  await page.goto('/configuration');
  await page.locator('.config-feature-groups a[href^="/access/privacy?"]').click();
  await expect
    .poll(() =>
      source.requests.some(
        (url) => url.includes('/privacy/consents?') && url.includes(`propertyId=${secondId}`),
      ),
    )
    .toBe(true);
});

test('setup guide is accessible and empty/stale snapshots stay honest', async ({ page }) => {
  const source = await fixture(page, true);
  await page.goto('/configuration');
  await expect(page.locator('.config-stats article').first()).toContainText('0');
  await expect(page.locator('.config-connections')).toContainText('Not selected');
  await expect(page.locator('.config-connections')).toContainText(/sandbox/i);
  await page.getByRole('button', { name: 'Setup guide', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Hotel configuration guide' });
  await expect(dialog.getByRole('heading', { name: 'Keep the right scope' })).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .include('.admin-dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Setup guide', exact: true })).toBeFocused();
  source.fail(true);
  await page.getByRole('button', { name: 'Refresh configuration snapshot' }).click();
  await expect(page.locator('.config-footer')).toContainText('last snapshot could not refresh', {
    timeout: 20000,
  });
  await expect(page.locator('.config-stats article').first()).toContainText('0');
});

test('feature cards, search, counters and guide fit phone, tablet, landscape and desktop sizes', async ({
  page,
}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto('/configuration');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 1000],
    [1366, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await expect(
      page.getByRole('heading', { name: 'Hotel configuration', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px page overflow`,
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`configuration-${test.info().project.name}-${width}.png`),
      fullPage: width === 1440,
    });
    await page.getByRole('button', { name: 'Setup guide', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Hotel configuration guide' });
    expect(
      await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `${width}px guide overflow`,
    ).toBe(true);
    await drawer.getByRole('button', { name: 'Close panel' }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const axe = await new AxeBuilder({ page })
    .include('.configuration-hub')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
    [],
  );
});
