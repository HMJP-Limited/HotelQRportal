import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { signInStaff } from '../e2e/support/staff-auth.js';
import { hashPassword } from '../apps/api/dist/auth/password.js';

const root = resolve('..');
const images = resolve(root, 'docs/images/screenshots');
const manifestPath = resolve(root, 'docs-evidence/screenshot-manifest.json');
const guestBase = 'http://hotelqr-docs-guest:3000';
const staffBase = 'http://hotelqr-docs-staff:3002';
const apiBase = 'http://hotelqr-docs-api:3001';
const mobileBase = 'http://hotelqr-docs-mobile:3003';

async function capture(page: Page, file: string, title: string, kind = 'application screenshot') {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  mkdirSync(images, { recursive: true });
  const bytes = await page.screenshot({
    path: resolve(images, file),
    fullPage: false,
    animations: 'disabled',
    mask: [page.locator('input[type="password"]'), page.locator('.notice-card code')],
    maskColor: '#d8ded8',
  });
  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : {
        schemaVersion: 1,
        sourceRevision: process.env.GITHUB_SHA ?? 'local',
        runUrl: process.env.DOCS_RUN_URL ?? null,
        fixture: 'Disposable local Performance Fixture Hotel; no real guests or live providers',
        images: [],
      };
  manifest.images = manifest.images.filter((entry: { file: string }) => entry.file !== file);
  manifest.images.push({
    file,
    title,
    kind,
    route: new URL(page.url()).pathname,
    viewport: page.viewportSize(),
    capturedAt: new Date().toISOString(),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

test('capture guest ordering from a real signed QR session', async ({ page }) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl || process.env.HOTELQR_DOCS_FIXTURES !== '1')
    throw new Error('Local documentation fixtures are required');
  expect(new URL(menuUrl).hostname).toBe('hotelqr-docs-guest');
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(menuUrl);
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();
  await capture(page, 'guest-menu-mobile.png', 'Guest menu — mobile browser');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await capture(page, 'guest-menu-desktop.png', 'Guest menu — desktop browser');
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: /View details/i })
    .click();
  await expect(page).toHaveURL(/\/menu\/item\//);
  await page.setViewportSize({ width: 412, height: 915 });
  await capture(page, 'guest-item.png', 'Guest item details and configuration');
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Notes for the kitchen').fill('Documentation fixture: no garnish');
  await page.getByRole('button', { name: /Add to cart/ }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await capture(page, 'guest-cart.png', 'Guest cart with server-calculated prices');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await page.getByLabel('Cash on delivery').check();
  await capture(
    page,
    'guest-checkout.png',
    'Guest checkout — local cash fixture, not a live payment',
  );
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/i);
  await expect(page.getByText('Placed', { exact: true })).toBeVisible();
  await capture(page, 'guest-order.png', 'Guest order tracking — persisted fixture order');
  await page.getByRole('link', { name: 'View receipt' }).click();
  await expect(page.getByText('Items (VAT included)')).toBeVisible();
  await capture(page, 'guest-receipt.png', 'Guest receipt — not a FIRS-certified invoice');
  await page.goto(`${guestBase}/scan-error`);
  await capture(page, 'guest-scan-error.png', 'Invalid or expired QR recovery');
});

test('capture staff workspaces after real MFA enrollment or challenge', async ({ page }) => {
  await page.goto(`${staffBase}/login`);
  await expect(page.getByRole('heading', { name: 'HotelQR Staff' })).toBeVisible();
  await capture(page, 'staff-login.png', 'Staff sign-in — no credentials shown');
  await signInStaff(page);
  await capture(page, 'staff-dashboard.png', 'Staff dashboard');
  for (const [route, heading, title] of [
    ['catalog', 'Catalog & QR', 'Catalog, outlets and QR administration'],
    ['kds', 'Live tickets', 'Kitchen display and live order queue'],
    ['runner', 'Delivery queue', 'Runner and service-request workspace'],
    ['manager', 'Service command', 'Manager operations, approvals and analytics'],
    ['privacy', 'Privacy register', 'Consent and privacy operations'],
    ['audit', 'Audit', 'Immutable audit event viewer'],
  ]) {
    const dataResponse =
      route === 'kds' || route === 'runner'
        ? page.waitForResponse(
            (response) =>
              response.url().includes(route === 'kds' ? '/kds' : '/ready-queue') &&
              response.request().resourceType() === 'fetch',
          )
        : null;
    await page.goto(`${staffBase}/${route}`);
    if (dataResponse) expect((await dataResponse).ok()).toBe(true);
    if (route === 'audit') await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    else await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Could not load');
    if (route === 'kds')
      await expect(page.getByRole('button', { name: 'Accept ticket', exact: true })).toBeVisible();
    if (route === 'runner')
      await expect(page.getByText('Smoky jollof rice', { exact: false }).first()).toBeVisible();
    await capture(page, `staff-${route}.png`, title);
    if (route === 'kds') {
      await page.getByRole('button', { name: 'Accept ticket', exact: true }).click();
      await page.getByRole('button', { name: 'Mark preparing', exact: true }).click();
      await page.getByRole('button', { name: 'Mark ready', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Mark ready', exact: true })).toHaveCount(0);
    }
  }
});

test('capture headless API responses without inventing an API dashboard', async ({
  page,
  request,
}) => {
  const health = await request.get(`${apiBase}/health`);
  expect(health.ok()).toBe(true);
  expect((await health.json()).service).toBe('hotelqr-api');
  await page.goto(`${apiBase}/health`);
  await capture(
    page,
    'api-health.png',
    'API live /health response',
    'headless service response screenshot',
  );
  const openapi = await request.get(`${apiBase}/openapi.json`);
  expect(openapi.ok()).toBe(true);
  const document = await openapi.json();
  expect(Object.keys(document.paths).length).toBeGreaterThan(0);
  await page.goto(`${apiBase}/openapi.json`);
  await capture(
    page,
    'api-openapi.png',
    'API live OpenAPI contract response',
    'headless service response screenshot',
  );
});

test('capture the real React Native app in an explicitly labelled web preview', async ({
  page,
}) => {
  if (process.env.HOTELQR_DOCS_FIXTURES !== '1') throw new Error('Local fixture opt-in required');
  const databaseUrl = process.env.DATABASE_URL!;
  const database = new URL(databaseUrl);
  if (database.hostname !== 'hotelqr-docs-postgres' || database.pathname !== '/hotelqr_docs')
    throw new Error('Refusing non-documentation database');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const property = await prisma.property.findFirstOrThrow({
      where: { groupId: 'performance-fixture' },
    });
    await prisma.property.update({ where: { id: property.id }, data: { mobileCode: 'DEMOHOTEL' } });
    const account = await prisma.loyaltyAccount.upsert({
      where: { propertyId_memberCode: { propertyId: property.id, memberCode: 'DEMO001' } },
      create: {
        propertyId: property.id,
        memberCode: 'DEMO001',
        name: 'Demo Guest',
        pinHash: await hashPassword('482619'),
        pointsBalance: 1250,
      },
      update: {},
    });
    await prisma.loyaltyEntry.upsert({
      where: {
        accountId_idempotencyKey: {
          accountId: account.id,
          idempotencyKey: 'documentation-opening',
        },
      },
      create: {
        accountId: account.id,
        type: 'opening',
        points: 1250,
        idempotencyKey: 'documentation-opening',
        reason: 'Documentation fixture opening balance',
      },
      update: {},
    });
  } finally {
    await prisma.$disconnect();
  }
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(`${mobileBase}/`);
  await expect(page.getByText('Your stay, rewarded.')).toBeVisible();
  await capture(
    page,
    'mobile-login-web-preview.png',
    'Rewards sign-in — React Native web preview, not a device screenshot',
    'labelled React Native web preview',
  );
  await page.getByLabel('Hotel code').fill('DEMOHOTEL');
  await page.getByLabel('Membership code').fill('DEMO001');
  await page.getByLabel('Membership PIN').fill('482619');
  await page.getByRole('button', { name: 'View my rewards', exact: true }).click();
  await expect(page.getByText('Welcome, Demo Guest')).toBeVisible();
  await capture(
    page,
    'mobile-rewards-web-preview.png',
    'Rewards balance — real local API data; web preview only',
    'labelled React Native web preview',
  );
});
