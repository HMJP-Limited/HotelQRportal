import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, propertyId, outletId, dishId } from './fixtures.js';

const roomsId = '55555555-5555-4555-8555-555555555555';
const barId = '66666666-6666-4666-8666-666666666666';
async function pricingFixture(page: Page, theme = 'slate_operations') {
  await fixture(page);
  const outlets = [
    {
      id: outletId,
      nameI18n: { en: 'Palm Court' },
      propertyId,
      type: 'restaurant',
      status: 'active',
      leadTimeMinutes: 15,
      _count: { outletMenuItems: 1, tables: 0 },
    },
    {
      id: roomsId,
      nameI18n: { en: 'Rooms' },
      propertyId,
      type: 'in_room_dining',
      status: 'active',
      leadTimeMinutes: 15,
      _count: { outletMenuItems: 1, tables: 0 },
    },
    {
      id: barId,
      nameI18n: { en: 'Bar' },
      propertyId,
      type: 'lobby_bar',
      status: 'active',
      leadTimeMinutes: 15,
      _count: { outletMenuItems: 1, tables: 0 },
    },
  ];
  const item = {
    id: dishId,
    propertyId,
    sku: 'MALT-330',
    baseNameI18n: { en: 'Malta Guinness' },
    baseDescI18n: { en: 'Malt drink' },
    category: null,
    categoryId: null,
    allergenTags: [],
    dietaryTags: [],
    translations: [],
    modifierGroups: [],
    isActive: true,
    reviewRequired: false,
    catalogManaged: true,
    catalogAssignmentMode: 'legacy',
    catalogOutletIds: [],
    catalogOutletId: null,
    basePriceMinor: 150000,
    revision: 3,
    stockTracked: true,
    stockUnit: 'bottle',
    packageSize: '330 ml',
    stockBalances: [{ id: 'stock', locationKey: 'shared', onHand: 156, reserved: 12, revision: 2 }],
    outletMenuItems: [
      {
        id: 'binding-palm',
        outletId,
        currency: 'NGN',
        priceMinor: 150000,
        priceOverrideMinor: null,
        priceSource: 'default',
        isAvailable: false,
        stockMode: 'shared',
        revision: 2,
        kitchenStation: 'bar',
        availabilityWindows: ['dinner'],
        sortOrder: 5,
        featured: true,
      },
      {
        id: 'binding-rooms',
        outletId: roomsId,
        currency: 'NGN',
        priceMinor: 180000,
        priceOverrideMinor: 180000,
        priceSource: 'custom',
        isAvailable: true,
        stockMode: 'outlet',
        revision: 8,
        kitchenStation: 'cold',
        availabilityWindows: ['all_day'],
        sortOrder: 7,
        featured: false,
      },
      {
        id: 'binding-bar',
        outletId: barId,
        currency: 'USD',
        priceMinor: 500,
        priceOverrideMinor: 500,
        priceSource: 'custom',
        isAvailable: true,
        stockMode: 'shared',
        revision: 4,
        kitchenStation: 'bar',
        availabilityWindows: ['all_day'],
        sortOrder: 0,
        featured: false,
      },
    ],
  };
  const writes: any[] = [];
  let conflict = false;
  await page.route('**/api/v1/staff/appearance', (route) => route.fulfill({ json: { theme } }));
  await page.route('**/api/v1/admin/outlets?*', (route) => route.fulfill({ json: outlets }));
  await page.route('**/api/v1/admin/menu-items?*', (route) => route.fulfill({ json: [item] }));
  await page.route('**/api/v1/admin/product-workspace', async (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    if (conflict)
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: 'PRODUCT_WORKSPACE_CONFLICT',
            message:
              'A product or outlet changed. Reload the latest values and review your changes again.',
          },
        },
      });
    const patch = body.products[0];
    if (patch.basePriceMinor !== undefined) item.basePriceMinor = patch.basePriceMinor;
    for (const binding of item.outletMenuItems) {
      const edit = patch.outlets?.find((value: any) => value.outletId === binding.outletId);
      if (edit?.priceMode === 'custom') {
        binding.priceMinor = edit.priceMinor;
        binding.priceSource = 'custom';
        binding.priceOverrideMinor = edit.priceMinor;
      }
      if (edit?.priceMode === 'default') {
        binding.priceSource = 'default';
        binding.priceOverrideMinor = null;
      }
      if (binding.priceSource === 'default') binding.priceMinor = item.basePriceMinor;
    }
    item.revision++;
    return route.fulfill({ json: { products: [item], updatedProducts: 1 } });
  });
  return {
    writes,
    item,
    setConflict: (value: boolean) => {
      conflict = value;
    },
  };
}
const grid = (page: Page) => page.locator('.bulk-desktop-grid:visible, .bulk-mobile-grid:visible');

test('default-price review includes inheriting outlets and preserves custom prices, stock and availability', async ({
  page,
}) => {
  const f = await pricingFixture(page);
  const before = structuredClone(f.item);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Bulk pricing', exact: true }).click();
  await grid(page)
    .getByLabel('Malta Guinness default price (NGN)', { exact: true })
    .fill('1600.25');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Palm Court');
  await expect(dialog).not.toContainText('Rooms');
  await expect(dialog).not.toContainText('Bar');
  await expect(dialog).toContainText('Follows default price');
  await dialog.getByRole('button', { name: 'Save all price changes' }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0]).toMatchObject({
    propertyId,
    products: [
      {
        menuItemId: dishId,
        expectedRevision: 3,
        basePriceMinor: 160025,
        outlets: [
          { outletId, expectedRevision: 2 },
          { outletId: roomsId, expectedRevision: 8 },
          { outletId: barId, expectedRevision: 4 },
        ],
      },
    ],
  });
  expect(f.item.outletMenuItems[1].priceMinor).toBe(180000);
  expect(f.item.outletMenuItems[2].priceMinor).toBe(500);
  expect(f.item.stockBalances).toEqual(before.stockBalances);
  expect(f.item.outletMenuItems[0].isAvailable).toBe(false);
  expect(f.item.outletMenuItems[0].kitchenStation).toBe('bar');
  await expect(
    grid(page).getByLabel('Malta Guinness default price (NGN)', { exact: true }),
  ).toHaveValue('1600.25');
});

test('bulk draft scopes only base-currency assigned outlets and conflict keeps edits available', async ({
  page,
}) => {
  const f = await pricingFixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Bulk pricing', exact: true }).click();
  await grid(page).getByLabel('Select Malta Guinness', { exact: true }).check();
  await page.getByLabel('Amount · NGN', { exact: true }).fill('1900');
  await page.getByRole('button', { name: 'Apply to draft' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Draft applied to 2 outlet prices' }),
  ).toBeVisible();
  f.setConflict(true);
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await page.getByRole('button', { name: 'Save all price changes' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'A product or outlet changed',
  );
  expect(f.writes[0].products[0].outlets).toHaveLength(2);
  expect(
    f.writes[0].products[0].outlets.every(
      (row: any) => row.priceMode === 'custom' && row.priceMinor === 190000,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Products', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bulk pricing', exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toBeDisabled();
});

test('product workspace and bulk pricing are responsive in every active portal theme', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  for (const theme of STAFF_PORTAL_THEMES) {
    await pricingFixture(page, theme.id);
    await page.goto('/management/dishes');
    await page.getByRole('button', { name: 'Bulk pricing', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
    await expect(
      grid(page).getByLabel('Malta Guinness default price (NGN)', { exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const analysis = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(analysis.violations, theme.id).toEqual([]);
    if (['slate_operations', 'graphite_night'].includes(theme.id)) {
      await page.screenshot({ path: testInfo.outputPath(`bulk-${theme.id}.png`), fullPage: true });
    }
    await page.getByRole('button', { name: 'Products', exact: true }).click();
    await page.getByRole('button', { name: 'Open Product Studio' }).click();
    await expect(page.getByRole('heading', { name: 'Malta Guinness', exact: true })).toBeVisible();
    await expect(page.getByLabel('Default selling price', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const studioAnalysis = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(studioAnalysis.violations, theme.id).toEqual([]);
    if (['slate_operations', 'graphite_night'].includes(theme.id)) {
      await page.screenshot({
        path: testInfo.outputPath(`studio-${theme.id}.png`),
        fullPage: true,
      });
    }
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('product workspace fits narrow phones, tablets and wide monitors', async ({ page }) => {
  await pricingFixture(page);
  await page.goto('/management/dishes');
  for (const width of [320, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: 'Bulk pricing', exact: true }).click();
    await expect(
      grid(page).getByLabel('Malta Guinness default price (NGN)', { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `bulk at ${width}`,
    ).toBe(true);
    await page.getByRole('button', { name: 'Products', exact: true }).click();
    await page.getByRole('button', { name: 'Open Product Studio' }).click();
    await expect(page.getByLabel('Default selling price', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `studio at ${width}`,
    ).toBe(true);
  }
});
