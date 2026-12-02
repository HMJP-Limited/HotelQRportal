import { test, expect } from '@playwright/test';
import { fixture, dishId, outletId, propertyId } from './fixtures.js';

test('studio previews inherited outlet impact and saves only explicitly changed values', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByLabel('Default selling price', { exact: true }).fill('1600.25');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Palm Court');
  await expect(review).toContainText('Price · follows default');
  await expect(review).toContainText('1,600.25');
  await review.getByRole('button', { name: 'Publish changes' }).click();
  await expect(review).toHaveCount(0);
  expect(f.writes[0]).toEqual({
    path: '/api/v1/admin/product-workspace',
    method: 'PUT',
    body: {
      propertyId,
      products: [
        {
          menuItemId: dishId,
          expectedRevision: 0,
          basePriceMinor: 160025,
          outlets: [{ outletId, expectedRevision: 0 }],
        },
      ],
    },
  });
  await expect(page.getByLabel('Default selling price', { exact: true })).toHaveValue('1600.25');
  await expect(page.getByLabel('Available at Palm Court')).toBeChecked();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByText('No recorded changes yet.', { exact: true })).toBeVisible();
  expect(f.reads).toContain(`/api/v1/admin/menu-items/${dishId}/history`);
});

test('studio preserves drafts when view, hotel scope or editor navigation is cancelled', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByLabel('Default selling price', { exact: true }).fill('1700');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Bulk pricing', exact: true }).click();
  await expect(page.getByLabel('Default selling price', { exact: true })).toHaveValue('1700');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await expect(page.getByRole('combobox', { name: 'Property', exact: true })).toHaveValue(
    propertyId,
  );
  await expect(page.getByLabel('Default selling price', { exact: true })).toHaveValue('1700');
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await page.getByRole('button', { name: 'Product details', exact: true }).click();
  await page.getByLabel('Brand', { exact: true }).fill('Unfinished brand');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await expect(page.getByLabel('Brand', { exact: true })).toHaveValue('Unfinished brand');
});

test('service settings remain in the product draft until reviewed together', async ({ page }) => {
  const f = await fixture(page);
  await page.goto(`/management/dishes?product=${dishId}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Preparation station').selectOption('cold');
  await dialog.getByLabel('all day', { exact: true }).uncheck();
  await dialog.getByLabel('dinner', { exact: true }).check();
  await dialog.getByLabel('Featured on this outlet’s menu').check();
  await dialog.getByRole('button', { name: 'Done · keep in draft' }).click();
  expect(f.writes).toHaveLength(0);
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Preparation station');
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    products: [
      {
        menuItemId: dishId,
        expectedRevision: 0,
        outlets: [
          {
            outletId,
            expectedRevision: 0,
            kitchenStation: 'cold',
            availabilityWindows: ['dinner'],
            featured: true,
          },
        ],
      },
    ],
  });
  expect((f.writes[0].body.products as Array<Record<string, unknown>>)[0]).not.toHaveProperty(
    'basePriceMinor',
  );
});
