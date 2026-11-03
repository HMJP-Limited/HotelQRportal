import { Buffer } from 'node:buffer';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId } from './fixtures.js';

const initial = () => ({
  propertyId,
  revision: 0,
  identity: {
    displayName: 'Ternopil Test Hotel',
    tagline: 'A considered stay.',
    websiteUrl: 'https://example.invalid',
    email: 'team@example.invalid',
    phone: '+2349000000000',
    address: 'Asaba',
    headingFont: 'cormorant_garamond',
    bodyFont: 'inter',
  },
  palette: {
    primaryColor: '#155e45',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f3f1e9',
  },
  assets: [] as Array<{
    kind: string;
    url: string;
    width: number;
    height: number;
    sizeBytes: number;
    fileName: string;
  }>,
  legacyLogoUrl: null,
});
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLxoAAAAASUVORK5CYII=',
  'base64',
);
async function brandFixture(page: Page, role = 'group_admin') {
  await fixture(page, role);
  const state = initial(),
    writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.route(
    (url) =>
      url.pathname.startsWith('/api/v1/') &&
      (url.pathname.includes('/brand') || url.pathname.endsWith('/qr-design/preview')),
    async (route) => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      if (path.endsWith('/qr-design/preview'))
        return route.fulfill({
          json: {
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 592"><rect width="420" height="592" fill="#153e35"/></svg>',
          },
        });
      if (path.startsWith('/api/v1/brand-assets/'))
        return route.fulfill({ body: image, contentType: 'image/png' });
      if (path.endsWith('/kit'))
        return route.fulfill({
          body: Buffer.from('PK\u0003\u0004brand-kit'),
          contentType: 'application/zip',
          headers: { 'content-disposition': 'attachment; filename="hotelqr-brand-kit.zip"' },
        });
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: path.includes(propertyId)
            ? state
            : {
                ...initial(),
                propertyId: '44444444-4444-4444-8444-444444444444',
                identity: { ...state.identity, displayName: 'Second Hotel' },
              },
        });
      const body = route.request().postDataJSON();
      expect(body.expectedRevision).toBe(state.revision);
      writes.push({ path, body });
      state.revision++;
      if (path.includes('/assets/')) {
        const kind = path.split('/').at(-1)!;
        state.assets = state.assets.filter((asset) => asset.kind !== kind);
        if (route.request().method() !== 'DELETE')
          state.assets.push({
            kind,
            url: `https://order.example.invalid/api/v1/brand-assets/${propertyId}/${kind}/${'a'.repeat(64)}.png`,
            width: 1200,
            height: 400,
            sizeBytes: 2048,
            fileName: body.fileName,
          });
      } else {
        state.identity = body.identity;
        state.palette = body.palette;
      }
      return route.fulfill({ json: state });
    },
  );
  return { state, writes };
}

test('brand settings explain the full kit, recommended assets and one-page print rules', async ({
  page,
}, info) => {
  await brandFixture(page);
  await page.goto('/management/brand');
  await expect(page.getByRole('heading', { name: 'Brand Settings', exact: true })).toBeVisible();
  for (const value of ['3000 × 1000 px', '1024 × 1024 px', '2400 × 1600 px'])
    await expect(page.getByText(new RegExp(value))).not.toHaveCount(0);
  await expect(page.getByText(/Each sheet contains one full-page upright design/)).toBeVisible();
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
  await page.goto('/management/brand');
  await page.getByRole('button', { name: 'Edit brand identity & colours', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Brand display name').fill('Updated Hotel');
  await dialog.getByLabel('Heading font').selectOption('inter');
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
  });
  await expect(page.getByRole('heading', { name: 'Updated Hotel', exact: true })).toBeVisible();
});
test('admin previews, saves and replaces the uploaded logo from the dashboard', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/management/brand');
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
  await page.goto('/management/brand');
  await page.getByRole('button', { name: 'Upload primary logo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Choose primary logo')
    .setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(dialog.getByRole('alert')).toContainText('PNG, JPEG or WebP');
  await expect(dialog.getByRole('button', { name: 'Save image', exact: true })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  await page.keyboard.press('Escape');
  if (await dialog.getByRole('button', { name: 'Discard changes', exact: true }).count())
    await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download brand kit (ZIP)', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('hotelqr-brand-kit.zip');
});
test('property switching clears the prior hotel brand kit', async ({ page }) => {
  await brandFixture(page);
  await page.goto('/management/brand');
  await expect(
    page.getByRole('heading', { name: 'Ternopil Test Hotel', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await expect(page.getByRole('heading', { name: 'Second Hotel', exact: true })).toBeVisible();
  await expect(page.locator('.brand-asset-card img')).toHaveCount(0);
});
test('regular staff cannot open the branding page', async ({ page }) => {
  await brandFixture(page, 'waiter');
  await page.goto('/management/brand');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('link', { name: 'Brand Settings', exact: true })).toHaveCount(0);
});
