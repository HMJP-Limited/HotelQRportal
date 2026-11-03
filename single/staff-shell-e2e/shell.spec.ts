import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
const orders = () =>
  Array.from({ length: 15 }, (_, index) => ({
    id: `order-${index}`,
    number: `104${index}`,
    outletId,
    status: index === 1 ? 'ready' : 'preparing',
    sla: index === 1 ? 'on_track' : index === 0 ? 'breached' : 'on_track',
    ageSeconds: index === 0 ? 1800 : 120,
    outlet: { nameI18n: { en: 'Palm Court' } },
    room: { number: `20${index}` },
    table: null,
    items: [{ id: 'item', quantity: 1, menuItemSnapshot: { name: 'Jollof rice' } }],
  }));
async function setup(page: Page, theme = 'slate_operations', role = 'group_admin') {
  const f = await fixture(page, role);
  const calls: string[] = [];
  await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme } }));
  await page.route('**/api/v1/staff/outlets', (r) =>
    r.fulfill({
      json: [
        {
          id: outletId,
          propertyId,
          nameI18n: { en: 'Palm Court' },
          isAcceptingOrders: false,
          pausedReason: 'Equipment maintenance',
        },
      ],
    }),
  );
  await page.route('**/api/v1/staff/property/*/live', (r) => {
    calls.push(new URL(r.request().url()).pathname);
    return r.fulfill({
      json: { propertyId, totalInFlight: 15, completedToday: 26, activeOrders: orders() },
    });
  });
  await page.route('**/api/v1/staff/outlet/*/kds', (r) => {
    calls.push(new URL(r.request().url()).pathname);
    return r.fulfill({
      json: [
        {
          id: 'kitchen-order',
          number: 'K11',
          status: 'preparing',
          placedAt: new Date(Date.now() - 3600_000).toISOString(),
          items: [],
        },
      ],
    });
  });
  await page.route('**/api/v1/staff/outlet/*/ready-queue', (r) => {
    calls.push(new URL(r.request().url()).pathname);
    return r.fulfill({ json: [{ id: 'runner-order', number: 'R11', status: 'ready' }] });
  });
  return { ...f, calls };
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
for (const theme of ['slate_operations', 'graphite_night'])
  test(`${theme}: persistent chrome, profile, notification read state and page search`, async ({
    page,
  }, info) => {
    await setup(page, theme);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Operations overview', exact: true }),
    ).toBeVisible();
    const header = page.locator('.staff-topbar');
    await expect(header).toHaveCSS('position', 'fixed');
    await expect(
      page.getByRole('button', { name: 'Notifications, 3 unread', exact: true }),
    ).toBeVisible();
    await fits(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect((await header.boundingBox())!.y).toBe(0);
    if (page.viewportSize()!.width > 900) {
      const sidebar = page.locator('aside.staff-sidebar');
      await expect(sidebar).toHaveCSS('position', 'fixed');
      expect((await sidebar.boundingBox())!.y).toBe(0);
      await expect(sidebar.getByRole('link', { name: 'My account security' })).toBeInViewport();
    } else {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Staff navigation', exact: true });
      await expect(drawer).toBeVisible();
      await expect(drawer.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(drawer).not.toBeVisible();
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
    }
    await page.getByRole('button', { name: 'Open profile for Fixture Owner' }).click();
    const profile = page.getByRole('dialog', { name: 'Your profile', exact: true });
    await expect(profile.getByText('fixture@example.test', { exact: true })).toBeVisible();
    await expect(profile.getByRole('link', { name: /Open QR Admin/ })).toHaveAttribute(
      'href',
      'https://qr-admin.example.test',
    );
    await expect(profile.getByRole('link', { name: /My account security/ })).toBeVisible();
    await fits(page);
    expect(
      (
        await new AxeBuilder({ page })
          .include('.staff-header-panel')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({ path: `/tmp/hotelqr-shell-${theme}-${info.project.name}.png` });
    await page.keyboard.press('Escape');
    await expect(profile).not.toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open profile for Fixture Owner' }),
    ).toBeFocused();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const notifications = page.getByRole('dialog', { name: 'Notifications', exact: true });
    await expect(
      notifications.getByText('Order #1040 needs attention', { exact: true }),
    ).toBeVisible();
    await expect(notifications.getByText('Order #1041 is ready', { exact: true })).toBeVisible();
    await expect(notifications.getByText('Palm Court is paused', { exact: true })).toBeVisible();
    await notifications.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(notifications.getByText('0 unread', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Notifications', exact: true })
        .getByText('0 unread', { exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Search pages', exact: true });
    await expect(
      search
        .getByRole('textbox', { name: 'Find a page' })
        .or(search.getByRole('searchbox', { name: 'Find a page' })),
    ).toBeFocused();
    await page.getByLabel('Find a page').fill('QR');
    await expect(search.getByRole('link', { name: /Print QR Cards/ })).toBeVisible();
    await fits(page);
    await page.getByLabel('Find a page').fill('nothingmatches');
    await expect(search.getByRole('status')).toContainText('No pages match');
    await page.keyboard.press('Escape');
    await fits(page);
  });
test('alerts recover after an outage and do not report a false empty inbox', async ({ page }) => {
  test.skip(
    ![1440, 390].includes(page.viewportSize()!.width),
    'Focused desktop and phone workflow',
  );
  await setup(page);
  let fail = true;
  await page.route('**/api/v1/staff/property/*/live', (r) =>
    fail
      ? r.fulfill({ status: 503, json: { error: { message: 'Service unavailable' } } })
      : r.fulfill({
          json: { propertyId, totalInFlight: 15, completedToday: 26, activeOrders: orders() },
        }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications', exact: true });
  await expect(panel.getByText(/Some updates are unavailable/)).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('No current service alerts', { exact: true })).toHaveCount(0);
  fail = false;
  await panel.getByRole('button', { name: 'Retry updates' }).click();
  await expect(panel.getByText('Order #1040 needs attention', { exact: true })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.locator('.staff-connection')).toContainText('Offline');
  await expect(
    panel.getByText('Offline. Showing the last available updates.', { exact: true }),
  ).toBeVisible();
  await page.context().setOffline(false);
});
for (const role of ['kitchen', 'runner', 'front_desk'])
  test(`${role}: navigation and notifications respect assigned access`, async ({ page }) => {
    test.skip(
      ![1440, 390].includes(page.viewportSize()!.width),
      'Focused desktop and phone workflow',
    );
    const f = await setup(page, 'slate_operations', role);
    await page.goto('/');
    await page.getByRole('heading', { name: 'Operations overview', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications', exact: true });
    if (role === 'kitchen')
      await expect(panel.getByText('Order #K11 needs attention', { exact: true })).toBeVisible();
    if (role === 'runner')
      await expect(panel.getByText('Order #R11 is ready', { exact: true })).toBeVisible();
    expect(f.calls.some((path) => path.includes('/property/'))).toBe(false);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open profile for Fixture Owner' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Your profile', exact: true })
        .getByRole('link', { name: /Open QR Admin/ }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Search pages', exact: true }).click();
    const search = page.getByRole('dialog', { name: 'Search pages', exact: true });
    await expect(
      search.getByRole('link', { name: /Finance|Product Catalogue|Manager|QR Cards/ }),
    ).toHaveCount(0);
  });
test('profile sign-out revokes the session and returns to sign-in', async ({ page }) => {
  test.skip(
    ![1440, 390].includes(page.viewportSize()!.width),
    'Focused desktop and phone workflow',
  );
  const f = await setup(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open profile for Fixture Owner' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(f.writes.some((w) => w.path === '/api/v1/auth/logout' && w.method === 'POST')).toBe(true);
});
