import { test, expect } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

test('rejects sold out and stale drinks before selection, and validates the full draft', async ({
  page,
}) => {
  await fixture(page);
  await page.route('**/api/v1/staff/promotions/**', (route) =>
    route.fulfill({
      json: { discountOutlets: [], campaigns: [], baseCurrency: 'NGN', timeZone: 'Africa/Lagos' },
    }),
  );
  await page.route('**/api/v1/staff/owner-orders/**', (route) =>
    route.fulfill({ json: { entries: [], zone: 'Africa/Lagos' } }),
  );
  const prefix = '**/api/v1/staff/assisted-orders/';
  await page.route(prefix + 'outlets', (route) =>
    route.fulfill({
      json: [
        { id: outletId, propertyId, name: 'Inner Bar', property: 'Test Hotel', open: true },
        { id: 'paused', name: 'Other', open: false },
      ],
    }),
  );
  await page.route(prefix + 'pending-cards', (route) => route.fulfill({ json: [] }));
  await page.route(prefix + 'outlets/' + outletId + '*', (route) =>
    route.fulfill({
      json: {
        paused: false,
        currency: 'NGN',
        checkoutMethods: ['cash_on_delivery'],
        cardAvailable: false,
        rooms: [],
        tables: [{ id: '4', label: '04' }],
        items: ['Maltina', 'Water', 'Exotic'].map((name, id) => ({
          id: String(id),
          name,
          priceMinor: '100000',
          allergenTags: [],
          modifierGroups: [],
          stockLimit: id === 0 ? 0 : 1,
        })),
      },
    }),
  );
  await page.route(prefix + 'outlets/' + outletId + '/stock/*', (route) =>
    route.fulfill({ json: { limit: route.request().url().endsWith('/1') ? 0 : 1 } }),
  );
  await page.goto('/assisted-orders');
  await page.getByRole('button', { name: /Inner Bar/ }).click();
  await page.getByRole('combobox', { name: 'Destination', exact: true }).selectOption('table/4');
  for (const name of ['Maltina', 'Water']) {
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Out of stock · ' + name }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Add to order/ })).toHaveCount(0);
  }
  await page.getByRole('button', { name: /Exotic/ }).click();
  const qty = page.getByLabel('Quantity', { exact: true });
  await qty.fill('2');
  await page.getByRole('button', { name: /Add to order/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Out of stock · Exotic' })).toBeVisible();
  await qty.fill('1');
  await page.getByRole('button', { name: /Add to order/ }).click();
  await expect(page.getByText('Items subtotal')).toBeVisible();
  await page
    .getByRole('button', { name: /Exotic/ })
    .first()
    .click();
  await expect(page.getByRole('alert').filter({ hasText: 'available to add: 0' })).toBeVisible();
});
