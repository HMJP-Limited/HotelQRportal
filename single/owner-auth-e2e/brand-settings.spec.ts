import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';

import { brandFixture, image } from './brand-fixture.js';

test('brand settings explain the full kit, recommended assets and one-page print rules', async ({
  page,
}, info) => {
  await brandFixture(page);
  await page.goto('/settings/brand');
  await expect(page.getByRole('heading', { name: 'Logos & Brand Kit', exact: true })).toBeVisible();
  for (const value of ['3000 × 1000 px', '1024 × 1024 px', '512 × 512 px', '2400 × 1600 px'])
    await expect(page.getByText(new RegExp(value))).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Usage guide', exact: true }).click();
  await expect(page.getByText(/Each sheet contains one full-page upright design/)).toBeVisible();
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Dark QR card with saved branding' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations,
    ).toEqual([]);
  if (process.env.STAFF_BRAND_SCREENSHOTS)
    await page.screenshot({
      path: `${process.env.STAFF_BRAND_SCREENSHOTS}/brand-${info.project.name}.png`,
      fullPage: true,
    });
});
test('identity and typography edits persist while unsafe colour combinations stay unsaved', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: 'Edit brand identity & colours', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Brand display name').fill('Updated Hotel');
  await dialog.getByLabel('Heading font').selectOption('inter');
  await dialog.getByLabel('Authentication logo width (px)').fill('240');
  await dialog.getByLabel('Primary text colour', { exact: true }).fill('#155e45');
  await dialog.getByRole('button', { name: 'Save brand settings' }).click();
  await expect(dialog.getByRole('alert')).toContainText('contrast');
  expect(f.writes).toHaveLength(0);
  await dialog.getByLabel('Primary text colour', { exact: true }).fill('#ffffff');
  await dialog.getByRole('button', { name: 'Save brand settings' }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0]?.body.identity).toMatchObject({
    displayName: 'Updated Hotel',
    headingFont: 'inter',
    authLogoWidth: 240,
  });
  await page.getByRole('button', { name: 'Edit brand identity & colours', exact: true }).click();
  await expect(dialog.getByLabel('Authentication logo width (px)')).toHaveValue('240');
  await dialog.getByLabel('Authentication logo width (px)').fill('401');
  await dialog.getByRole('button', { name: 'Save brand settings' }).click();
  expect(f.writes).toHaveLength(1);
  await dialog.getByLabel('Authentication logo width (px)').fill('240');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Updated Hotel', exact: true })).toBeVisible();
});
test('admin previews, saves and replaces the uploaded logo from the dashboard', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: 'Upload primary logo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Choose primary logo')
    .setInputFiles({ name: 'hotel.png', mimeType: 'image/png', buffer: image });
  await expect(dialog.getByRole('img', { name: 'Primary logo preview' })).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('hotel.png');
  await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0]?.body).toMatchObject({ fileName: 'hotel.png', expectedRevision: 0 });
  await page.getByRole('button', { name: 'Replace primary logo', exact: true }).click();
  await dialog
    .getByLabel('Choose primary logo')
    .setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: image });
  await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[1]?.body).toMatchObject({ fileName: 'replacement.png', expectedRevision: 1 });
  await expect(page.getByText('replacement.png', { exact: true })).toBeVisible();
});
test('SVG uploads are rejected locally and kit downloads have a usable filename', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: 'Upload primary logo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Choose primary logo')
    .setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(dialog.getByRole('alert')).toContainText('PNG, JPEG or WebP');
  await expect(dialog.getByRole('button', { name: 'Save image', exact: true })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  page.once('dialog', (dialog) => dialog.accept());
  await page.keyboard.press('Escape');
  if (await dialog.getByRole('button', { name: 'Discard changes', exact: true }).count())
    await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download brand kit (ZIP)', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('hotelqr-brand-kit.zip');
});
test('regular staff cannot open the branding page', async ({ page }) => {
  await brandFixture(page, 'waiter');
  await page.goto('/settings/brand');
  await expect(page.getByLabel('Owner email')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Edit brand identity & colours', exact: true }),
  ).toHaveCount(0);
});

test('dark logo and favicon uploads update the portal identity', async ({ page }) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  for (const [kind, label] of [
    ['logo_dark', 'light logo'],
    ['favicon', 'favicon'],
  ] as const) {
    await page.getByRole('button', { name: `Upload ${label}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel(`Choose ${label}`)
      .setInputFiles({ name: `${kind}.png`, mimeType: 'image/png', buffer: image });
    await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  expect(f.state.assets.map((a) => a.kind)).toEqual(['logo_dark', 'favicon']);
  await expect(page.locator('.owner-sidebar__brand .hotel-logo img')).toHaveAttribute(
    'src',
    /\/logo_dark\//,
  );
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', /\/favicon\//);
});

test('switching the selected property clears the previous brand editor', async ({ page }) => {
  const base = await adminFixture(page);
  await brandFixture(page);
  await page.route('**/api/v1/superadmin/overview', (route) =>
    route.fulfill({
      json: {
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [
          base.property,
          { ...base.property, id: '44444444-4444-4444-8444-444444444444', name: 'Second Hotel' },
        ],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.goto('/settings/brand');
  await expect(
    page.getByRole('heading', { name: 'Ternopil Test Hotel', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Selected property' })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await expect(page.getByRole('heading', { name: 'Second Hotel', exact: true })).toBeVisible();
  await expect(page.locator('.brand-asset-card img')).toHaveCount(0);
});

test('owner authentication keeps only the logo at the configured responsive width', async ({
  page,
}) => {
  const logo = readFileSync('config/hotel/brand-assets/primary-logo.png');
  const url = `/api/v1/brand-assets/${propertyId}/logo_dark/${'a'.repeat(64)}.png`;
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/v1/brand-assets/'))
      return route.fulfill({ body: logo, contentType: 'image/png' });
    if (path.endsWith('/auth/branding'))
      return route.fulfill({
        json: {
          hotelName: 'Logo Only Hotel',
          revision: 1,
          authLogoWidth: 400,
          logoUrl: null,
          logoDarkUrl: url,
          iconUrl: null,
          faviconUrl: null,
        },
      });
    if (path.endsWith('/setup/status'))
      return route.fulfill({
        json: { setupAvailable: false, setupConfigured: true, hotelName: 'Logo Only Hotel' },
      });
    if (path.endsWith('/login'))
      return route.fulfill({ status: 401, json: { error: { code: 'MFA_REQUIRED' } } });
    return route.fulfill({ json: {} });
  });
  async function assertBrand() {
    const image = page.locator('.owner-auth .hotel-logo img');
    await expect(image).toHaveAttribute('alt', 'Logo Only Hotel logo');
    await expect(page.locator('.owner-auth .owner-brand')).toHaveText('');
    await expect(page.getByText('Logo Only Hotel', { exact: true })).toHaveCount(0);
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    const bounds = (await image.boundingBox())!;
    expect(bounds.width).toBeLessThanOrEqual(Math.min(400, page.viewportSize()!.width - 160) + 1);
    if (page.viewportSize()!.width >= 1000) expect(bounds.width).toBeCloseTo(400, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  await page.goto('/login');
  await assertBrand();
  await page.getByLabel('Owner email').fill('owner@example.test');
  await page.locator('input[name=password]').fill('Fixture-only-password1!');
  await page.getByRole('button', { name: 'Continue securely' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your identity' })).toBeVisible();
  await assertBrand();
});
