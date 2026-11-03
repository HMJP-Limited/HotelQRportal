import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const names = [
  'Signature Evergreen',
  'Ivory Editorial',
  'Midnight Brass',
  'Sage Retreat',
  'Poolside Azure',
  'Champagne Deco',
  'Terracotta Courtyard',
  'Gallery Minimal',
  'Burgundy Reserve',
  'Asaba Mosaic',
  'Cobalt Atelier',
  'Dew Afterglow',
  'Rose Quartz',
  'Monochrome Studio',
  'Palm Pavilion',
];
import { fixture, propertyId } from './fixtures.js';

async function designs(page: import('@playwright/test').Page) {
  await fixture(page);
  let active = 'signature_evergreen',
    revision = 0,
    fail = false;
  const saves: unknown[] = [];
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/qr-design(?:\/preview)?(?:\?|$)/,
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (path.endsWith('/preview')) {
        return route.fulfill({
          json: {
            design: new URL(request.url()).searchParams.get('design'),
            svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592"><rect width="420" height="592" fill="#0b342f"/></svg>',
          },
        });
      }
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        saves.push(body);
        if (fail) {
          fail = false;
          return route.fulfill({
            status: 409,
            json: {
              error: {
                message: 'The active design changed. Review the latest setting and save again.',
              },
            },
          });
        }
        active = body.design;
        revision++;
      }
      return route.fulfill({ json: { propertyId, activeDesign: active, revision } });
    },
  );
  return {
    saves,
    failNext: () => {
      fail = true;
    },
  };
}

test('admins can preview all fifteen designs, save and reload the active choice', async ({
  page,
}) => {
  const state = await designs(page);
  await page.goto('/management/qr-cards');
  await expect(page.getByText(/Each PDF page contains one full-page QR design/)).toBeVisible();
  await expect(page.getByRole('radio', { name: /1. Signature Evergreen/ })).toBeChecked();
  await expect(page.locator('.qr-design-choice input[type="radio"]')).toHaveCount(15);
  for (const [index, name] of names.entries()) {
    await page.getByRole('radio', { name: new RegExp(`${index + 1}. ${name}`) }).check();
    await expect(page.getByRole('img', { name: `${name} room card preview` })).toBeVisible();
  }
  expect(state.saves).toHaveLength(0);
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Active QR design saved' }),
  ).toBeVisible();
  expect(state.saves).toEqual([{ design: 'palm_pavilion', expectedRevision: 0 }]);
  await page.reload();
  await expect(page.getByRole('radio', { name: /15. Palm Pavilion/ })).toBeChecked();
  await page.getByLabel('Preview destination').selectOption('table');
  await expect(page.getByRole('img', { name: 'Palm Pavilion table card preview' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page })
    .include('.qr-design-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(result.violations).toEqual([]);
});

test('failed saves retain the selected design and allow a deliberate retry', async ({ page }) => {
  const state = await designs(page);
  await page.goto('/management/qr-cards');
  await page.getByRole('radio', { name: /2. Ivory Editorial/ }).check();
  state.failNext();
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'active design changed' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /2. Ivory Editorial/ })).toBeChecked();
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.getByText('Active QR design saved.', { exact: false })).toBeVisible();
  expect(state.saves).toHaveLength(2);
});

test('design settings retain readable contrast in the dark staff theme', async ({ page }) => {
  await designs(page);
  await page.route('**/api/v1/staff/appearance', (route) =>
    route.fulfill({ json: { theme: 'graphite_night' } }),
  );
  await page.goto('/management/qr-cards');
  await expect(
    page.getByRole('img', { name: 'Signature Evergreen room card preview' }),
  ).toBeVisible();
  const result = await new AxeBuilder({ page })
    .include('.qr-design-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(result.violations).toEqual([]);
});

test('image downloads refresh an expired access token and use the image archive endpoint', async ({
  page,
}) => {
  await designs(page);
  await page.addInitScript(() => localStorage.setItem('hotelqr.staff.session', '1'));
  let requests = 0;
  await page.route('**/api/v1/admin/qr/export?**', async (route) => {
    requests++;
    if (requests === 1)
      return route.fulfill({ status: 401, json: { error: { message: 'Expired' } } });
    expect(route.request().headers().authorization).toBe('Bearer refreshed-qr-token');
    expect(new URL(route.request().url()).searchParams.get('format')).toBe('png');
    return route.fulfill({
      body: 'fixture-zip',
      contentType: 'application/zip',
      headers: { 'content-disposition': 'attachment; filename="cards.png.zip"' },
    });
  });
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({ json: { accessToken: 'refreshed-qr-token' } }),
  );
  await page.goto('/management/qr-cards');
  await page.getByRole('button', { name: 'Generate batch' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG images (ZIP)' }).click();
  expect((await download).suggestedFilename()).toBe('cards.png.zip');
  expect(requests).toBe(2);
});

test('PDF downloads use the chosen A4/A5/A6 sheet and JPEG downloads retain maximum resolution', async ({
  page,
}) => {
  await designs(page);
  const requests: URL[] = [];
  await page.route(/\/api\/v1\/admin\/qr\/(pdf|export)\?/, async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const format = url.searchParams.get('format') ?? 'pdf';
    await route.fulfill({
      body: 'fixture-download',
      contentType: format === 'pdf' ? 'application/pdf' : 'application/zip',
      headers: {
        'content-disposition': `attachment; filename="cards-${url.searchParams.get('paperSize')}-${format}.${format === 'pdf' ? 'pdf' : 'zip'}"`,
      },
    });
  });
  await page.goto('/management/qr-cards');
  await page.getByRole('button', { name: 'Generate batch' }).click();
  await expect(page.getByLabel('PDF paper size')).toHaveValue('a4');
  await expect(page.getByRole('option', { name: 'A6 (105 × 148 mm)' })).toHaveCount(1);
  for (const size of ['a4', 'a5', 'a6']) {
    await page.getByLabel('PDF paper size').selectOption(size);
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
    expect((await pending).suggestedFilename()).toBe(`cards-${size}-pdf.pdf`);
    expect(requests.at(-1)!.pathname).toBe('/api/v1/admin/qr/pdf');
    expect(requests.at(-1)!.searchParams.get('paperSize')).toBe(size);
  }
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JPEG images (ZIP)' }).click();
  expect((await pending).suggestedFilename()).toBe('cards-a6-jpeg.zip');
  expect(requests.at(-1)!.searchParams.get('format')).toBe('jpeg');
  await expect(page.getByText(/4961 × 6993 pixels at 600 dpi/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
