import { Buffer } from 'node:buffer';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, dishId, outletId } from './fixtures.js';

test('product details and filters are editable without altering outlet assignments', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/dishes');
  await expect(page.getByRole('heading', { name: 'Product catalogue', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter products' }).selectOption('cost');
  await expect(page.getByText('Jollof rice', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Product details', exact: true }).click();
  const dialog = page.getByRole('region', { name: 'Product Studio: Jollof rice' });
  await dialog.getByLabel('Cost price (NGN)', { exact: true }).fill('650.25');
  await dialog.getByLabel('Brand', { exact: true }).fill('Test Brand');
  await dialog.getByLabel('Pack or serving size').fill('330 ml');
  await dialog.getByLabel('Needs review', { exact: true }).check();
  await expect(dialog.getByLabel('Published to assigned outlets')).toBeDisabled();
  await dialog.getByLabel('Review notes').fill('Check stock label');
  await dialog.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible();
  expect(f.writes[0]).toMatchObject({
    method: 'PUT',
    path: `/api/v1/admin/menu-items/${dishId}`,
    body: {
      costPriceMinor: 65025,
      brand: 'Test Brand',
      packageSize: '330 ml',
      reviewRequired: true,
      isActive: false,
      expectedRevision: 0,
    },
  });
  expect(f.writes[0].body).not.toHaveProperty('catalogOutletId');
  expect(f.writes[0].body).not.toHaveProperty('basePriceMinor');
  await page.getByRole('button', { name: 'All products', exact: true }).click();
  await expect(page.getByText('Jollof rice', { exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Filter products' }).selectOption('review');
  await expect(page.getByText('Jollof rice', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations,
  ).toEqual([]);
});

test('stock and outlet overrides expose independent quantities and inheritance', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByLabel('Palm Court price rule', { exact: true }).selectOption('custom');
  await page.getByLabel('Palm Court price in NGN', { exact: true }).fill('1800');
  await page.getByLabel('Palm Court stock source').selectOption('outlet');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Changing a stock source does not transfer inventory');
  await review.getByRole('button', { name: 'Publish changes' }).click();
  await expect(review).toHaveCount(0);
  expect(f.writes[0]).toMatchObject({
    method: 'PUT',
    path: '/api/v1/admin/product-workspace',
    body: {
      products: [
        {
          menuItemId: dishId,
          expectedRevision: 0,
          outlets: [
            {
              outletId,
              priceMode: 'custom',
              priceMinor: 180000,
              stockMode: 'outlet',
              expectedRevision: 0,
            },
          ],
        },
      ],
    },
  });
  await expect(
    page.getByRole('status').filter({ hasText: 'Product and outlet changes saved.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  const dialog = page.getByRole('region', { name: 'Product Studio: Jollof rice' });
  await dialog.getByLabel('Quantity (bottle)').fill('24');
  await dialog.getByLabel('Reason', { exact: true }).click();
  await dialog.getByRole('option', { name: 'Others', exact: true }).click();
  await dialog.getByLabel('Specific reason').fill('Opening stock count');
  await dialog.getByRole('button', { name: 'Save stock movement' }).click();
  await expect
    .poll(() => f.writes[1])
    .toMatchObject({
      body: {
        locationKey: 'shared',
        kind: 'receipt',
        quantity: 24,
        expectedRevision: 0,
        reason: 'Opening stock count',
      },
    });
  expect(f.writes[1].body.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
});

test('product images can be previewed, resized and uploaded from the dashboard', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Images', exact: true }).click();
  await page.getByRole('button', { name: /^(Add image|Manage photos)$/ }).click();
  const dialog = page.getByRole('dialog');
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#205c46';
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.getByLabel('Product image', { exact: true }).setInputFiles({
    name: 'product.png',
    mimeType: 'image/png',
    buffer: Buffer.from(encoded, 'base64'),
  });
  await expect(dialog.getByAltText('Preview of Jollof rice')).toBeVisible();
  await dialog
    .getByLabel('Image source page (optional)')
    .fill('https://manufacturer.example.test/product');
  await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0]).toMatchObject({
    path: `/api/v1/admin/menu-items/${dishId}/image`,
    method: 'POST',
    body: { expectedRevision: 0, sourceUrl: 'https://manufacturer.example.test/product' },
  });
  expect(
    Buffer.from(String(f.writes[0].body.data), 'base64').subarray(0, 4).toString('ascii'),
  ).toBe('RIFF');
});

test('replacing a photo clears its old source and supports another replacement', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Images', exact: true }).click();
  const upload = async (source?: string) => {
    await page.getByRole('button', { name: /^(Add image|Manage photos)$/ }).click();
    const dialog = page.getByRole('dialog');
    if (!source)
      await dialog.getByLabel('Upload destination').selectOption({ label: 'Replace cover photo' });
    const encoded = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await dialog.getByLabel('Product image', { exact: true }).setInputFiles({
      name: 'hotel-photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(encoded, 'base64'),
    });
    await expect(dialog.getByLabel('Image source page (optional)')).toHaveValue('');
    await expect(dialog.getByText('Selected: hotel-photo.png.', { exact: false })).toBeVisible();
    await expect(dialog.getByAltText('Preview of Jollof rice')).toBeVisible();
    if (source) await dialog.getByLabel('Image source page (optional)').fill(source);
    await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await upload('https://hotel.example.test/first-photo');
  await upload();
  expect(f.writes[0].body.sourceUrl).toBe('https://hotel.example.test/first-photo');
  expect(f.writes[1].body.replaceUrl).toBeTruthy();
  expect(f.writes[1].body.sourceUrl).toBeNull();
  expect(f.writes[1].body.expectedRevision).toBe(1);
});
