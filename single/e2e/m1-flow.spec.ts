import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import {
  approveFixtureAction,
  signInStaff,
  waitForStaffApprovalWindow,
} from './support/staff-auth.js';
import { gotoNamedPage, openStaffWorkspace } from './support/navigation.js';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url:
        process.env.E2E_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://hotelqr:hotelqr@hotelqrportal-postgres:5432/hotelqr',
    },
  },
});

test.afterEach(async ({ page }) => {
  const token = (await page.context().cookies()).find((cookie) => cookie.name === 'sid')?.value;
  const sessionId = token?.split('.')[2];
  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return;
  // Stop menu polling before cleaning up this browser session and its cart.
  await page.context().close();
  const orderIds = (
    await prisma.order.findMany({ where: { guestSessionId: sessionId }, select: { id: true } })
  ).map((order) => order.id);
  await prisma.idempotencyRecord.deleteMany({
    where: { OR: [{ resourceId: { in: orderIds } }, { scope: { contains: sessionId } }] },
  });
  await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.pmsPosting.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.firsInvoiceRecord.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.consentRecord.deleteMany({ where: { guestSessionId: sessionId } });
  await prisma.cartItem.deleteMany({ where: { cart: { guestSessionId: sessionId } } });
  await prisma.cart.deleteMany({ where: { guestSessionId: sessionId } });
  await prisma.guestSession.deleteMany({ where: { id: sessionId } });
});
test.afterAll(async () => prisma.$disconnect());

test('V1 staff language preference persists and the SSO callback fails safely', async ({
  page,
}) => {
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://hotelqrportal-staff:3002';
  await gotoNamedPage(page, `${staffBase}/login`, page.getByLabel('Dashboard language'));
  await page.getByLabel('Dashboard language').selectOption('fr');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.staff-locale-select select')).toHaveValue('fr');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(page.locator('a[href="/api/v1/auth/sso/start"]')).toHaveCount(0);
  await gotoNamedPage(
    page,
    `${staffBase}/sso/callback`,
    page.getByRole('heading', { name: 'Completing sign-in' }),
  );
  await expect(page.getByRole('heading', { name: 'Completing sign-in' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('incomplete');
});

async function setLanguage(page: import('@playwright/test').Page, language: string) {
  const profile = page.locator('.staff-profile-trigger');
  await profile.click();
  await page.locator('.staff-profile-locale select').first().selectOption(language);
  if ((await profile.getAttribute('aria-expanded')) === 'true') await profile.click();
}
test('V1 operational route copy switches between French and Pidgin', async ({ page }) => {
  await signInStaff(page);
  await openStaffWorkspace(page, 'Manager');
  const locale = (language: string) => setLanguage(page, language);
  await locale('fr');
  await expect(page.getByRole('heading', { name: 'Pilotage du service' })).toBeVisible();
  await locale('pcm');
  await expect(page.getByRole('heading', { name: 'Service control' })).toBeVisible();
});

test('M-1 guest scans, filters, switches language, and opens item detail', async ({ page }) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.locator('.guest-menu-hero h1'));
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expect(page.locator('.guest-menu-hero h1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await page.getByText('Filters', { exact: true }).click();
  const veganFilter = page.locator('form').getByLabel('Vegan');
  await page.locator('form').getByText('Vegan', { exact: true }).click();
  await expect(veganFilter).toBeChecked();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/dietary=vegan/);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await page.getByRole('button', { name: /Language ·/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Pidgin/ })
    .click();
  await expect(page).toHaveURL(/lang=pcm/);
  await expect(page.getByRole('heading', { level: 2, name: 'Food menu' })).toBeVisible();
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: 'Smoky jollof rice', exact: true })
    .click();
  await expect(page).toHaveURL(/\/menu\/item\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Smoky jollof rice' })).toBeVisible();
});

test('V1 guest can reopen the last menu offline without caching private flows @offline', async ({
  page,
  context,
}) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.locator('.guest-menu-hero h1'));
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) throw new Error('Service workers are unavailable');
    await navigator.serviceWorker.ready;
  });
  // The first page can finish before a newly installed worker claims it. A
  // single online reload makes the real browser lifecycle deterministic.
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
  }
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!navigator.serviceWorker.controller) return false;
        const menu = await caches.open('hotelqr-v2-menu');
        return (await menu.keys()).length > 0;
      }),
    )
    .toBe(true);
  try {
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.guest-menu-hero h1')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toBeVisible();
    const cachedUrls = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
      }
      return urls;
    });
    expect(
      cachedUrls.some((url) =>
        /\/guest-api\/|\/cart(?:\/|$)|\/checkout(?:\/|$)|\/orders\//.test(new URL(url).pathname),
      ),
    ).toBe(false);
  } finally {
    await context.setOffline(false);
    // Consume Chromium's network-change transition in this context so it does
    // not leak into the next serial journey on the shared browser process.
    await page.reload().catch(async (reason: unknown) => {
      if (!(reason instanceof Error) || !reason.message.includes('ERR_NETWORK_CHANGED')) {
        throw reason;
      }
      await page.reload();
    });
  }
});

test('M-1 staff can authenticate and open the catalog workspace', async ({ page }) => {
  await signInStaff(page);
  await expect(page.getByRole('heading', { name: 'Hotel Operations Dashboard' })).toBeVisible();
  await openStaffWorkspace(page, 'Outlet Management');
  await expect(page.getByRole('heading', { level: 1, name: 'Outlet Management' })).toBeVisible();
  const property = page.getByRole('combobox', { name: 'Property', exact: true });
  await expect(property).toContainText('Hotel');
  await expect(property.locator('option')).toHaveCount(1);
});

test('V1 KDS filters stations and replays an offline daypart action on reconnect', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await waitForStaffApprovalWindow();
  let outletId = '';
  try {
    await signInStaff(page);
    await openStaffWorkspace(page, 'Kitchen');
    await expect(page.getByRole('heading', { name: 'Preparation queue' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Outlet', exact: true })).not.toHaveValue('');
    outletId = await page.getByRole('combobox', { name: 'Outlet', exact: true }).inputValue();
    await page.getByRole('combobox', { name: 'Station', exact: true }).selectOption('hot');
    await expect(page.getByRole('combobox', { name: 'Station', exact: true })).toHaveValue('hot');
    await page.route('**/api/v1/staff/outlet/*/daypart-override', (route) =>
      route.abort('internetdisconnected'),
    );
    await page.getByRole('button', { name: 'Outlet controls' }).click();
    await page.getByRole('button', { name: 'Override 4h' }).click();
    await expect(page.getByText(/1 action saved/)).toBeVisible();
    await page.unroute('**/api/v1/staff/outlet/*/daypart-override');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await approveFixtureAction(page);
    await expect(page.getByRole('button', { name: 'Clear override' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Clear override' }).click();
    await approveFixtureAction(page);
    await expect(page.getByRole('button', { name: 'Clear override' })).toBeHidden();
  } finally {
    await page.unroute('**/api/v1/staff/outlet/*/daypart-override');
    if (outletId)
      await prisma.outlet.updateMany({
        where: { id: outletId },
        data: { daypartOverride: null, daypartOverrideUntil: null },
      });
  }
});

test('V1 manager schedules scoped staff coverage and reads property analytics', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await waitForStaffApprovalWindow();
  const email = 'schedule.runner@hotelqr.test';
  try {
    await signInStaff(page);
    await openStaffWorkspace(page, 'Manager');
    await expect(page.getByRole('heading', { name: 'Service management' })).toBeVisible();
    const dashboardLocale = (language: string) => setLanguage(page, language);
    await dashboardLocale('fr');
    await expect(page.getByRole('heading', { name: 'Pilotage du service' })).toBeVisible();
    await dashboardLocale('pcm');
    await expect(page.getByRole('heading', { name: 'Service control' })).toBeVisible();
    await dashboardLocale('en');
    await expect(page.getByRole('heading', { name: 'Service management' })).toBeVisible();
    await page.getByRole('tab', { name: 'Performance' }).click();
    await expect(page.getByRole('heading', { name: 'Property performance' })).toBeVisible();
    await expect(page.getByText('Cart conversion')).toBeVisible();
    await page.getByRole('tab', { name: 'Staff schedule' }).click();
    await page.getByRole('button', { name: 'Schedule shift', exact: true }).click();
    const staffOption = page
      .getByLabel('Staff member')
      .locator('option')
      .filter({ hasText: email });
    await page.getByLabel('Staff member').selectOption((await staffOption.getAttribute('value'))!);
    const role = page.getByRole('combobox', { name: 'Role', exact: true });
    const option = await role.locator('option').first().getAttribute('value');
    await role.selectOption(option!);
    const startsAt = new Date(Date.now() + 3 * 86_400_000);
    startsAt.setHours(8, 0, 0, 0);
    const endsAt = new Date(startsAt.getTime() + 8 * 60 * 60_000);
    const localInput = (value: Date) => {
      const offset = value.getTimezoneOffset() * 60_000;
      return new Date(value.getTime() - offset).toISOString().slice(0, 16);
    };
    await page.getByLabel('Starts').fill(localInput(startsAt));
    await page.getByLabel('Ends').fill(localInput(endsAt));
    await page.getByLabel('Notes').fill('Playwright schedule coverage');
    await page.getByRole('dialog').getByRole('button', { name: 'Schedule shift' }).click();
    await approveFixtureAction(page);
    await expect(page.getByText('Staff schedule saved.')).toBeVisible();
    const row = page
      .locator('.manager-shifts article')
      .filter({ hasText: 'Playwright schedule coverage' });
    await expect(row).toContainText(email);
    await row.getByRole('button', { name: 'Cancel shift' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /confirm|cancel shift/i })
      .click();
    await approveFixtureAction(page);
    await expect(page.getByText('Shift cancelled. Its audit record is retained.')).toBeVisible();
  } finally {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user)
      await prisma.staffShift.deleteMany({
        where: { userId: user.id, notes: 'Playwright schedule coverage' },
      });
  }
});

test('M-2 guest configures a cart, checks out with cash, and opens the receipt', async ({
  page,
}) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.locator('.guest-menu-hero h1'));
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: 'Smoky jollof rice', exact: true })
    .click();
  await page.getByRole('spinbutton', { name: 'Quantity', exact: true }).fill('2');
  await page.getByLabel('Notes for the kitchen').fill('No garnish');
  await page.getByRole('button', { name: /Add to cart/ }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/cart');
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await expect(page.getByText('No garnish')).toBeVisible();
  await page.getByRole('button', { name: 'Continue to checkout' }).click();
  await page.getByLabel('Cash on delivery').check();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL((url) => /^\/orders\/[0-9a-f-]{36}$/i.test(url.pathname));
  await expect(page.getByText('Placed', { exact: true })).toBeVisible();
  await expect(page.getByText('2 × Smoky jollof rice')).toBeVisible();
  await page.getByRole('link', { name: 'View receipt' }).click();
  await expect(page.getByRole('heading', { name: 'Guest check', exact: true })).toBeVisible();
  await expect(page.getByText('Subtotal', { exact: true })).toBeVisible();
  await expect(page.getByText(/^VAT 7\.5% \(incl\.\)$/)).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download receipt PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^bill-.+\.pdf$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  expect((await readFile(downloadPath!)).subarray(0, 5).toString()).toBe('%PDF-');
});
