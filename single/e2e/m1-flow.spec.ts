import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { signInStaff } from './support/staff-auth.js';
import { gotoNamedPage } from './support/navigation.js';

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
  const locale = page.getByLabel('Dashboard language');
  await locale.selectOption('fr');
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

test('V1 operational route copy switches between French and Pidgin', async ({ page }) => {
  await signInStaff(page);
  await page.getByRole('link', { name: 'Manager' }).click();
  const locale = page.locator('.staff-locale-select select');
  await locale.selectOption('fr');
  await expect(page.getByRole('heading', { name: 'Pilotage du service' })).toBeVisible();
  await locale.selectOption('pcm');
  await expect(page.getByRole('heading', { name: 'Service control' })).toBeVisible();
});

test('M-1 guest scans, filters, switches language, and opens item detail', async ({ page }) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.getByRole('heading', { level: 1, name: 'Menu' }));
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await page.getByText('Filters', { exact: true }).click();
  const veganFilter = page.locator('form').getByLabel('Vegan');
  await page.locator('form').getByText('Vegan', { exact: true }).click();
  await expect(veganFilter).toBeChecked();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/dietary=vegan/);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await page.getByLabel('Language').selectOption('pcm');
  await expect(page).toHaveURL(/lang=pcm/);
  await expect(page.getByRole('heading', { level: 1, name: 'Food menu' })).toBeVisible();
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: /(?:View|See) details/i })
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
  await gotoNamedPage(page, menuUrl, page.getByRole('heading', { level: 1, name: 'Menu' }));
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
    await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Offline');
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
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
  await page.getByRole('link', { name: 'Catalog & QR' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Catalog & QR' })).toBeVisible();
  const property = page.getByRole('combobox', { name: 'Property', exact: true });
  await expect(property).toContainText('Hotel');
  await expect(property.locator('option')).toHaveCount(1);
});

test('V1 KDS filters stations and replays an offline daypart action on reconnect', async ({
  page,
}) => {
  let outletId = '';
  try {
    await signInStaff(page);
    await page.getByRole('link', { name: 'Kitchen' }).click();
    await expect(page.getByRole('heading', { name: 'Live tickets' })).toBeVisible();
    await expect(page.getByLabel('Outlet')).not.toHaveValue('');
    outletId = await page.getByLabel('Outlet').inputValue();
    await page.getByLabel('Station').selectOption('hot');
    await expect(page.getByLabel('Station')).toHaveValue('hot');
    await page.route('**/api/v1/staff/outlet/*/daypart-override', (route) =>
      route.abort('internetdisconnected'),
    );
    await page.getByRole('button', { name: 'Override 4h' }).click();
    await expect(page.getByText('1 queued offline')).toBeVisible();
    await page.unroute('**/api/v1/staff/outlet/*/daypart-override');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByRole('button', { name: 'Clear dinner' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Clear dinner' }).click();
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
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  if (!email) throw new Error('Bootstrap email is required');
  try {
    await signInStaff(page);
    await page.getByRole('link', { name: 'Manager' }).click();
    await expect(page.getByRole('heading', { name: 'Service command' })).toBeVisible();
    const dashboardLocale = page.locator('.staff-locale-select select');
    await dashboardLocale.selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Pilotage du service' })).toBeVisible();
    await dashboardLocale.selectOption('pcm');
    await expect(page.getByRole('heading', { name: 'Service control' })).toBeVisible();
    await dashboardLocale.selectOption('en');
    await expect(page.getByRole('heading', { name: 'Service command' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Analytics dashboard' })).toBeVisible();
    await expect(page.getByText('Cart conversion')).toBeVisible();
    const staffOption = page
      .getByLabel('Staff member')
      .locator('option')
      .filter({ hasText: email });
    await page.getByLabel('Staff member').selectOption((await staffOption.getAttribute('value'))!);
    await page.getByLabel('Role').selectOption('manager');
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
    await page.getByRole('button', { name: 'Schedule shift' }).click();
    await expect(page.getByText('Shift scheduled.')).toBeVisible();
    const row = page.locator('tr').filter({ hasText: email });
    await expect(row).toContainText('manager');
    await row.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Shift cancelled; its audit record is retained.')).toBeVisible();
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
  await gotoNamedPage(page, menuUrl, page.getByRole('heading', { level: 1, name: 'Menu' }));
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: /View details/i })
    .click();
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Notes for the kitchen').fill('No garnish');
  await page.getByRole('button', { name: /Add to cart/ }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await expect(page.getByText('No garnish')).toBeVisible();
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await page.getByLabel('Cash on delivery').check();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/i);
  await expect(page.getByText('Placed', { exact: true })).toBeVisible();
  await expect(page.getByText('2 × Smoky jollof rice')).toBeVisible();
  await page.getByRole('link', { name: 'View receipt' }).click();
  await expect(page.getByText('Receipt', { exact: true })).toBeVisible();
  await expect(page.getByText('Items (VAT included)')).toBeVisible();
  await expect(page.getByText('of which VAT')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF receipt' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^receipt-.+\.pdf$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  expect((await readFile(downloadPath!)).subarray(0, 5).toString()).toBe('%PDF-');
});
