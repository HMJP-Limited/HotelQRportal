import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId } from './fixtures.js';

async function groupedFixture(page: Page, role = 'group_admin') {
  await fixture(page, role);
  const writes: Array<Record<string, unknown>> = [];
  let counter = 0;
  const products = ['red', 'blue'].flatMap((group) => {
    const source = JSON.parse(readFileSync(`config/hotel/${group}-menu.json`, 'utf8'));
    return source.items.map(
      (row: {
        sku: string;
        name: string;
        price_minor: number;
        review_required: boolean;
        review_note: string;
        category_name: string;
      }) => ({
        id: `a0000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
        propertyId,
        sku: row.sku,
        sourceData: { datasetId: source.dataset_id, ...row },
        baseNameI18n: { en: row.name },
        baseDescI18n: {},
        category: { nameI18n: { en: row.category_name } },
        categoryId: null,
        basePriceMinor: row.price_minor,
        costPriceMinor: null,
        reviewRequired: row.review_required,
        reviewNote: row.review_note,
        isActive: false,
        catalogManaged: true,
        catalogOutletId: null,
        allergenTags: [],
        dietaryTags: [],
        translations: [],
        stockBalances: [],
        outletMenuItems: [],
        stockTracked: false,
        stockUnit: 'unit',
        revision: 0,
      }),
    );
  });
  for (const [index, sku] of ['PERF-JOLLOF', 'PERF-SUYA', 'PERF-ZOBO'].entries())
    products.push({
      ...products[0],
      id: `b0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      sku,
      sourceData: null,
      baseNameI18n: { en: `Existing product ${index + 1}` },
      reviewRequired: false,
    });
  await page.route(
    (url) =>
      url.pathname === '/api/v1/admin/menu-items' ||
      url.pathname.startsWith('/api/v1/admin/menu-items/'),
    async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() === 'GET')
        return route.fulfill({
          json: url.searchParams.get('propertyId') === propertyId ? products : [],
        });
      const id = url.pathname.split('/').at(-1),
        product = products.find((row) => row.id === id);
      const body = request.postDataJSON();
      expect(product).toBeTruthy();
      expect(body.expectedRevision).toBe(product.revision);
      writes.push(body);
      Object.assign(product, body, { revision: product.revision + 1 });
      return route.fulfill({ json: product });
    },
  );
  return { products, writes };
}

test('menu pages reconcile 93 drinks, 141 foods and hidden charges outside the Blue Menu', async ({
  page,
}, info) => {
  await groupedFixture(page);
  for (const [path, title, count, review] of [
    ['/management/dishes', 'All Products', 239, 77],
    ['/management/catalogue/red', 'Red Menu · Drinks & Wine', 93, 40],
    ['/management/catalogue/blue', 'Blue Menu · Food & Meals', 141, 35],
    ['/management/catalogue/other', 'Personal Care & Toiletries', 0, 0],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    const summary = page.locator('.catalogue-summary');
    await expect(summary.locator('span').nth(0)).toContainText(`${count} products`);
    await expect(summary.locator('span').nth(1)).toContainText(`${review} need review`);
    const groups = page.getByRole('navigation', { name: 'Catalogue groups' });
    for (const [name, total] of [
      ['All Products', 239],
      ['Red Menu · Drinks & Wine', 93],
      ['Blue Menu · Food & Meals', 141],
      ['Personal Care & Toiletries', 0],
    ] as const)
      await expect(groups.getByRole('link', { name: new RegExp(name) })).toContainText(
        String(total),
      );
    await expect(groups.getByRole('link', { name: new RegExp(title) })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (process.env.STAFF_CATALOGUE_SCREENSHOTS)
      await page.screenshot({
        path: `${process.env.STAFF_CATALOGUE_SCREENSHOTS}/${path.split('/').at(-1)}-${info.project.name}.png`,
      });
  }
  await page.goto('/management/catalogue/services');
  await expect(page.getByRole('heading', { name: 'Service pricing', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Complimentary assistance' })).toBeVisible();
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations,
    ).toEqual([]);
});

test('group-specific search, review filters and pagination never mix menus', async ({ page }) => {
  await groupedFixture(page);
  await page.goto('/management/catalogue/blue');
  const records = page.locator('.catalogue-records > li');
  await expect(records).toHaveCount(20);
  await expect(page.locator('.catalogue-records')).not.toContainText('TDH-RED-');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('141 products · Page 2 of 8')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search products' }).fill('Oatmeal');
  await expect(records).toHaveCount(2);
  await expect(page.locator('.catalogue-records')).toContainText('TDH-BLUE-073');
  await expect(page.locator('.catalogue-records')).toContainText('TDH-BLUE-121');
  await page.getByRole('combobox', { name: 'Filter products' }).selectOption('review');
  await expect(records).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Search products' }).fill('Potato Porridge');
  await expect(records).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Filter products' }).selectOption('all');
  await expect(records).toHaveCount(1);
  await expect(records).toContainText('TDH-BLUE-160');
});

test('product grid pages through filtered items and remembers the chosen size', async ({
  page,
}, info) => {
  await groupedFixture(page);
  await page.goto('/management/catalogue/blue');
  const records = page.locator('.catalogue-records > li');
  const size = page.getByLabel('Items per page');
  await expect(records).toHaveCount(20);
  const columns = await records.evaluateAll((cards) => {
    const top = cards[0].getBoundingClientRect().top;
    return cards.filter((card) => Math.abs(card.getBoundingClientRect().top - top) < 1).length;
  });
  if (info.project.name === 'desktop') expect(columns).toBeGreaterThan(1);
  else expect(columns).toBe(1);

  await size.selectOption('100');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(records).toHaveCount(41);
  await expect(page.locator('.dish-library__results')).toContainText('Showing 101–141 of 141');
  await size.selectOption('10');
  await expect(records).toHaveCount(10);
  await expect(page.locator('.dish-library__results')).toContainText('Showing 1–10 of 141');
  await size.selectOption('50');
  await expect(records).toHaveCount(50);
  await size.selectOption('all');
  await expect(records).toHaveCount(141);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search products' }).fill('Oatmeal');
  await expect(records).toHaveCount(2);
  await page.goto('/management/catalogue/red');
  await expect(size).toHaveValue('all');
  await expect(records).toHaveCount(93);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('grid and table retain the same filtered page and remember the layout', async ({ page }) => {
  await groupedFixture(page);
  await page.goto('/management/catalogue/blue');
  await page.getByLabel('Items per page').selectOption('10');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const names = await page.locator('.catalogue-records h3').allTextContents();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const table = page.getByRole('table');
  await expect(table.locator('tbody tr')).toHaveCount(10);
  expect(await table.locator('h3').allTextContents()).toEqual(names);
  await page.getByLabel('Items per page').selectOption('all');
  await expect(table.locator('tbody tr')).toHaveCount(141);
  await page.getByLabel('Search products').fill('Oatmeal');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await table.getByRole('button', { name: 'Open Product Studio' }).first().click();
  await page.getByRole('button', { name: 'All products', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(page.locator('.catalogue-records > li')).toHaveCount(141);
});

test('editing a product SKU and cost preserves its imported menu membership', async ({ page }) => {
  const f = await groupedFixture(page);
  await page.goto('/management/catalogue/red');
  await page.getByRole('searchbox', { name: 'Search products' }).fill('TDH-RED-002');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Product details', exact: true }).click();
  const editor = page.locator('.dish-editor');
  await editor.getByLabel('SKU', { exact: true }).fill('HOTEL-WATER');
  await editor.getByLabel('Cost price (NGN)', { exact: true }).fill('650.25');
  await editor.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await page.getByRole('button', { name: 'All products', exact: true }).click();
  expect(f.writes[0]).toMatchObject({ sku: 'HOTEL-WATER', costPriceMinor: 65025 });
  await page.getByRole('searchbox', { name: 'Search products' }).fill('HOTEL-WATER');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(1);
  await expect(page.locator('.catalogue-summary span').first()).toContainText('93 products');
  await page.reload();
  await expect(page.locator('.catalogue-summary span').first()).toContainText('93 products');
});

test('property changes keep menu groups scoped', async ({ page }) => {
  await groupedFixture(page);
  await page.goto('/management/catalogue/blue');
  await expect(page.locator('.catalogue-summary span').first()).toContainText('141 products');
  await page
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await expect(page.locator('.catalogue-summary span').first()).toContainText('0 products');
  await expect(page.locator('.catalogue-records > li')).toHaveCount(0);
});

test('non-admin staff cannot access catalogue group pages', async ({ page }) => {
  await groupedFixture(page, 'waiter');
  await page.goto('/management/catalogue/red');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Product Catalogue', exact: true })).toHaveCount(0);
});

test('exports every matching product across pages and prints an individual product sheet', async ({
  page,
}, info) => {
  const { products } = await groupedFixture(page);
  const photo =
    'data:image/webp;base64,' +
    readFileSync('config/hotel/product-images/TDH-RED-093.webp').toString('base64');
  Object.assign(
    products.find((p) => p.sku === 'TDH-RED-093'),
    { imageUrl: photo },
  );
  await page.goto('/management/catalogue/red');
  const controls = page.locator('.catalogue-export');
  await controls.locator('summary').click();
  await expect(controls).toContainText('93 matching products');
  async function download(suffix: string) {
    const waiting = page.waitForEvent('download');
    await controls.getByRole('button', { name: 'Download PDF' }).click();
    const file = await waiting;
    expect(file.suggestedFilename()).toMatch(new RegExp(suffix + '\\.pdf$'));
    const path = info.outputPath(file.suggestedFilename());
    await file.saveAs(path);
    const pdf = readFileSync(path);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.includes(Buffer.from('/Subtype /Image'))).toBe(true);
  }
  await download('list');
  await page.getByRole('searchbox', { name: 'Search products' }).fill('TDH-RED-093');
  await controls.locator('summary').click();
  await expect(controls).toContainText('1 matching product');
  await controls.getByLabel('PDF layout').selectOption('details');
  await download('details');
  await page.getByRole('button', { name: 'Open Product Studio' }).first().click();
  await controls.locator('summary').click();
  await expect(controls).toContainText('Saved product details');
  await download('TDH-RED-093-details');
  const popup = page.waitForEvent('popup');
  await controls.getByRole('button', { name: 'Print', exact: true }).click();
  const preview = await popup;
  await expect(preview.getByRole('heading', { name: 'Goldberg Lager' })).toBeVisible();
  await expect(preview.getByRole('cell', { name: 'TDH-RED-093', exact: true })).toBeVisible();
  await expect(preview.getByRole('img', { name: 'Goldberg Lager' })).toBeVisible();
  await preview.emulateMedia({ media: 'print' });
  await expect(preview.getByRole('button', { name: 'Print' })).toBeHidden();
  await preview.close();
});
