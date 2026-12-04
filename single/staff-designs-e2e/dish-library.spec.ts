import { Buffer } from 'node:buffer';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { dishFixture, uuid, outletId } from './dish-library-fixture.js';
test.setTimeout(45000);
const route = '/management/dishes';
async function ready(page: Page) {
  await page.goto(route);
  await expect(page.locator('.catalogue-summary')).toBeVisible();
}
async function close(page: Page) {
  await page.keyboard.press('Escape');
  const confirm = page.getByRole('button', { name: 'Discard changes', exact: true });
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function fits(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
async function audit(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
}
async function png(page: Page) {
  return Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d')!;
      x.fillStyle = '#285f43';
      x.fillRect(0, 0, 32, 32);
      return c.toDataURL('image/png').split(',')[1];
    }),
    'base64',
  );
}

test('library search, category, outlet, sort and paging operate on the complete group', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await expect(page.locator('.catalogue-records > li')).toHaveCount(20);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('45 products · Page 2 of 3')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search products' }).fill('SKU-045');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Dish 45', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByLabel('Category filter').selectOption(uuid(700));
  await expect(page.locator('.catalogue-records > li')).toHaveCount(
    f.products.filter((p) => p.categoryId === uuid(700)).length,
  );
  await page.getByLabel('Assigned outlet filter').selectOption(uuid(800));
  await expect(page.locator('.dish-library__results')).toContainText(
    `${f.products.filter((p) => p.categoryId === uuid(700) && !p.catalogOutletId).length} of 45`,
  );
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByLabel('Sort products').selectOption('sku');
  await expect(page.locator('.dish-library__sku').first()).toHaveText('SKU-001');
  await page.getByLabel('Filter products').selectOption('review');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(15);
  expect(f.writes).toHaveLength(0);
});
test('outlet filtering respects product restrictions despite historical bindings', async ({
  page,
}) => {
  const f = await dishFixture(page);
  f.products[0].outletMenuItems!.push({
    id: uuid(998),
    outletId: uuid(800),
    priceMinor: 10000,
    priceOverrideMinor: null,
    stockMode: 'shared',
    revision: 0,
  });
  await ready(page);
  await page.getByLabel('Assigned outlet filter').selectOption(uuid(800));
  await page.getByLabel('Search products').fill('SKU-001');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});
test('create uses precise prices, hotel currency and valid catalogue fields', async ({ page }) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByRole('button', { name: 'Create product', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('SKU', { exact: true }).fill('NEW-DISH');
  await d.getByLabel('Product name', { exact: true }).fill('Seasonal soup');
  await d.getByLabel('Default selling price (GBP)', { exact: true }).fill('0.291');
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('two decimal places');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Default selling price (GBP)', { exact: true }).fill('0.29');
  await d.getByLabel('Cost price (GBP)', { exact: true }).fill('0.10');
  await d.getByLabel('Category', { exact: true }).selectOption(uuid(700));
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    sku: 'NEW-DISH',
    basePriceMinor: 29,
    costPriceMinor: 10,
    stockTracked: false,
    isActive: false,
    categoryId: uuid(700),
  });
});
test('editing preserves foreign-language fields and imported membership', async ({ page }) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Edit product', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('SKU', { exact: true }).fill('CUSTOM-SKU');
  await d.getByLabel('Product name', { exact: true }).fill('Revised dish');
  await d.getByLabel('Cost price (GBP)', { exact: true }).fill('650.25');
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    expectedRevision: 0,
    costPriceMinor: 65025,
    baseNameI18n: { en: 'Revised dish', fr: 'Plat 1' },
    baseDescI18n: { fr: 'Description conservée' },
    reviewRequired: true,
    isActive: false,
  });
  expect(f.writes[0].body).not.toHaveProperty('categoryId');
  expect(f.products[0].sourceData).toEqual({ source_group: 'red' });
  await page.getByLabel('Search products').fill('CUSTOM-SKU');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(1);
});
test('failed saves keep product inputs and duplicate submissions are disabled', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Edit product', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Product name', { exact: true }).fill('Preserve this name');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Product name', { exact: true })).toHaveValue('Preserve this name');
  f.state.hold = true;
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  await expect(d.getByRole('button', { name: 'Save product', exact: true })).toBeDisabled();
  await expect(d.getByRole('button', { name: 'Close panel' })).toBeDisabled();
  f.release();
  await expect(d).toHaveCount(0);
  expect(f.writes).toHaveLength(2);
});
test('a background refresh never advances an open editor revision', async ({ page }) => {
  await page.clock.install();
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Edit product', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Product name', { exact: true }).fill('My unsaved name');
  const count = f.reads.filter((p) => p.endsWith('/menu-items')).length;
  f.products[0].revision = 9;
  f.products[0].baseNameI18n.en = 'Changed remotely';
  await page.clock.fastForward(31000);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect
    .poll(() => f.reads.filter((p) => p.endsWith('/menu-items')).length)
    .toBeGreaterThan(count);
  await expect(d.getByLabel('Product name', { exact: true })).toHaveValue('My unsaved name');
  await d.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('This product changed');
  expect(f.writes[0].body.expectedRevision).toBe(0);
  await close(page);
});
test('stock rejects invalid receipts and retries the same idempotent movement', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  const d = page.getByRole('dialog');
  await expect(d.locator('.catalogue-stock-balances')).toContainText('17');
  await d.getByLabel('Quantity (unit)', { exact: true }).fill('-1');
  await d.getByLabel('Reason', { exact: true }).fill('Opening count');
  await d.getByRole('button', { name: 'Save stock movement' }).click();
  await expect(d.getByRole('alert')).toContainText('positive quantity');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Quantity (unit)', { exact: true }).fill('3');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Save stock movement' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await d.getByRole('button', { name: 'Save stock movement' }).click();
  await expect(d.locator('.catalogue-stock-balances')).toContainText('23');
  expect(f.writes[1].body.idempotencyKey).toBe(f.writes[0].body.idempotencyKey);
  await expect(d.getByLabel('Quantity (unit)', { exact: true })).toHaveValue('');
  await expect(d.getByRole('heading', { name: 'Recent movements' })).toBeVisible();
  await close(page);
});
test('outlet overrides use the property currency and can restore shared inheritance', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-002');
  await page.getByRole('button', { name: 'Outlet overrides', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Selling price override (GBP)', { exact: true }).fill('0.29');
  await d.getByLabel('Stock source', { exact: true }).selectOption('outlet');
  await d.getByRole('button', { name: 'Save outlet overrides' }).click();
  await expect(d.getByText('Outlet settings saved.')).toBeVisible();
  expect(f.writes[0].body).toMatchObject({
    outletId,
    priceOverrideMinor: 29,
    stockMode: 'outlet',
    expectedRevision: 0,
  });
  await d.getByLabel('Selling price override (GBP)', { exact: true }).fill('');
  await d.getByRole('button', { name: 'Save outlet overrides' }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].body).toMatchObject({ priceOverrideMinor: null, expectedRevision: 1 });
  await expect(d.getByRole('button', { name: 'Save outlet overrides' })).toBeEnabled();
  await close(page);
});
test('translation drafts survive language switching and save reviewed versions', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Translations', exact: true }).click();
  const d = page.getByRole('dialog');
  await expect(d.locator('.catalogue-history')).toContainText('fr · Version 1 · approved');
  await d.getByLabel('Translated name', { exact: true }).fill('English revision');
  await d.getByLabel('Language', { exact: true }).selectOption('fr');
  await expect(d.getByLabel('Translated name', { exact: true })).toHaveValue('Plat 1');
  await d.getByLabel('Translated name', { exact: true }).fill('Nouveau plat');
  await d.getByLabel('Language', { exact: true }).selectOption('en');
  await expect(d.getByLabel('Translated name', { exact: true })).toHaveValue('English revision');
  await d.getByLabel('Language', { exact: true }).selectOption('fr');
  await expect(d.getByLabel('Translated name', { exact: true })).toHaveValue('Nouveau plat');
  await d.getByRole('button', { name: 'Save translation' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    language: 'fr',
    name: 'Nouveau plat',
    status: 'approved',
    allergenDisclosure: 'Contient du lait',
  });
  await page.getByRole('button', { name: 'Translations', exact: true }).click();
  await expect(page.getByRole('dialog').locator('.catalogue-history')).toContainText(
    'fr · Version 2 · approved',
  );
  await close(page);
});
test('photo processing blocks dismissal and removal requires saving the gallery', async ({
  page,
}) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.getByLabel('Search products').fill('SKU-001');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Images', exact: true }).click();
  const buffer = await png(page);
  await page.evaluate(() => {
    const original = window.createImageBitmap;
    window.createImageBitmap = async (...args: Parameters<typeof original>) => {
      await new Promise<void>((resolve) => {
        (window as any).releaseDishImage = resolve;
      });
      return (original as any)(...args);
    };
  });
  await page.getByRole('button', { name: 'Add image', exact: true }).click();
  let d = page.getByRole('dialog');
  await d
    .getByLabel('Product image', { exact: true })
    .setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer });
  await d.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(d.getByRole('button', { name: 'Close panel' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  expect(f.writes).toHaveLength(0);
  await page.evaluate(() => (window as any).releaseDishImage());
  await expect(d).toHaveCount(0);
  expect(Buffer.from(f.writes[0].body.data, 'base64').subarray(0, 4).toString('ascii')).toBe(
    'RIFF',
  );
  await page.getByRole('button', { name: 'Manage photos', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo', exact: true }).click();
  d = page.getByRole('dialog').last();
  expect(f.writes).toHaveLength(1);
  await d.getByRole('button', { name: 'Save gallery changes', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.writes[1].body).toMatchObject({
    photos: [],
    imageFit: null,
    expectedRevision: 1,
  });
});
test('metadata failure keeps the catalogue and independent editors usable', async ({ page }) => {
  const f = await dishFixture(page);
  f.state.failRead = '/menu-categories';
  await ready(page);
  await expect(page.getByRole('button', { name: 'Retry categories' })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.locator('.catalogue-records > li')).toHaveCount(20);
  await expect(
    page.getByRole('button', { name: 'Edit product', exact: true }).first(),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Translations', exact: true }).first(),
  ).toBeEnabled();
  f.state.failRead = '';
  await page.getByRole('button', { name: 'Retry categories' }).click();
  await expect(
    page.getByRole('button', { name: 'Edit product', exact: true }).first(),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});
test('offline browsing retains loaded records and pauses mutations', async ({ page }) => {
  const f = await dishFixture(page);
  await ready(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    dispatchEvent(new Event('offline'));
  });
  await expect(page.getByText('Offline. Changes are paused until you reconnect.')).toBeVisible();
  await expect(page.locator('.catalogue-records > li')).toHaveCount(20);
  await expect(page.getByRole('button', { name: 'Create product', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Stock', exact: true }).first()).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
test('library access remains limited to authorized staff roles', async ({ page }) => {
  const f = await dishFixture(page, 'slate_operations', 'waiter');
  await page.goto(route);
  await expect(page).toHaveURL(/\/$/);
  expect(f.reads.filter((p) => p.includes('/admin/menu-items'))).toHaveLength(0);
});

for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: dish library and every editor respect the active theme at all sizes`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    const f = await dishFixture(page, theme.id),
      errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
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
      await fits(page);
      if ([1440, 320].includes(width)) await audit(page);
      if ([1440, 390].includes(width) && process.env.DISH_LIBRARY_SCREENSHOTS) {
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        await page.screenshot({
          path: `${process.env.DISH_LIBRARY_SCREENSHOTS}/${theme.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-library-${width}.png`,
        });
      }
      if (![1440, 390, 320].includes(width)) continue;
      await page.getByLabel('Search products').fill('SKU-001');
      await page.getByRole('button', { name: 'Open Product Studio' }).click();
      const studio = page.getByRole('region', { name: /Product Studio:/ });
      const sections = studio.getByRole('navigation', { name: 'Product sections' });
      for (const action of [
        'Product details',
        'Images',
        'Stock',
        'Outlets & prices',
        'Translations',
      ]) {
        const tab = sections.getByRole('button', { name: action, exact: true });
        await tab.click();
        await expect(tab).toHaveAttribute('aria-pressed', 'true');
        await fits(page);
        expect(
          await studio.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          `${theme.id} ${action} ${width}px editor overflow`,
        ).toBe(true);
        if (action === 'Product details') {
          for (const control of [
            studio.getByLabel('SKU', { exact: true }),
            studio.getByLabel('Cost price (GBP)', { exact: true }),
            studio.getByRole('button', { name: 'Save product', exact: true }),
          ]) {
            await control.scrollIntoViewIfNeeded();
            await control.focus();
            await expect(control).toBeInViewport();
            await expect
              .poll(() =>
                control.evaluate((el) => {
                  const r = el.getBoundingClientRect(),
                    hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                  return hit === el || el.contains(hit);
                }),
              )
              .toBe(true);
          }
          if (width === 390) await audit(page);
        }
      }
      await studio.getByRole('button', { name: 'All products', exact: true }).click();
      await page.getByLabel('Search products').fill('');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, count] of [
      ['Red Menu', 15],
      ['Blue Menu', 15],
      ['Personal Care & Toiletries', 0],
    ] as const) {
      await page
        .getByRole('navigation', { name: 'Catalogue groups' })
        .getByRole('link', { name: new RegExp(name) })
        .click();
      await expect(page.locator('.catalogue-summary span').first()).toContainText(
        `${count} products`,
      );
      await fits(page);
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
