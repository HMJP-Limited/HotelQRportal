import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, outletId } from './fixtures.js';
async function printPage(page: import('@playwright/test').Page) {
  const f = await fixture(page, 'property_admin');
  await page.goto('/management/qr-cards');
  await expect(page.getByRole('button', { name: 'Prepare print batch' })).toBeEnabled();
  return f;
}
test('staff print the approved design without a design selector or design mutation', async ({
  page,
}) => {
  const f = await printPage(page);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Use selected design' })).toHaveCount(0);
  await expect(
    page.getByText(/Card design and branding are managed in the Super Admin portal/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByText('1 cards ready')).toBeVisible();
  expect(f.writes.every((w) => !w.path.endsWith('/qr-design'))).toBe(true);
});
test('PDF and image print formats retain paper sizes, credentials and exact output routes', async ({
  page,
}) => {
  await printPage(page);
  const exports: string[] = [];
  await page.route('**/api/v1/admin/qr/pdf?*', (route) => {
    exports.push(route.request().url());
    return route.fulfill({
      contentType: 'application/pdf',
      headers: { 'content-disposition': 'attachment; filename="hotelqr-cards.pdf"' },
      body: '%PDF-fixture',
    });
  });
  await page.route('**/api/v1/admin/qr/export?*', (route) => {
    exports.push(route.request().url());
    return route.fulfill({
      contentType: 'application/zip',
      headers: { 'content-disposition': 'attachment; filename="hotelqr-cards.zip"' },
      body: 'PK-fixture',
    });
  });
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  for (const size of ['a4', 'a5', 'a6']) {
    await page.getByLabel('PDF paper size').selectOption(size);
    await page
      .getByRole('checkbox', {
        name: 'I checked the destinations, placement, paper size and approved design.',
      })
      .check();
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
    expect((await waiting).suggestedFilename()).toBe('hotelqr-cards.pdf');
    expect(new URL(exports.at(-1)!).searchParams.get('paperSize')).toBe(size);
  }
  await page.getByText('Other print formats · PNG, JPEG and SVG').click();
  for (const format of ['PNG', 'JPEG', 'SVG']) {
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format} images (ZIP)` }).click();
    expect((await waiting).suggestedFilename()).toBe('hotelqr-cards.zip');
    const url = new URL(exports.at(-1)!);
    expect(url.searchParams.get('format')).toBe(format.toLowerCase());
    expect(url.searchParams.get('outletId')).toBe(outletId);
  }
});
test('print choices invalidate prepared batches and require fresh print review', async ({
  page,
}) => {
  await printPage(page);
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await page
    .getByRole('checkbox', {
      name: 'I checked the destinations, placement, paper size and approved design.',
    })
    .check();
  await page.getByLabel('PDF paper size').selectOption('a6');
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeDisabled();
  await page.getByLabel('Print placement').selectOption('desk');
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Print choices changed' })).toBeVisible();
});
test('approved print workspace remains accessible and fits narrow screens', async ({ page }) => {
  await printPage(page);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
});
