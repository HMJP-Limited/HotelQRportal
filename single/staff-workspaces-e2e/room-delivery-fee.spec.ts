import { expect, test } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

test('counter recalculates a single delivery fee when switching destinations', async ({ page }) => {
  await fixture(page, 'waiter');
  const prefix = '**/api/v1/staff/assisted-orders/';
  await page.route(prefix + 'outlets', (route) =>
    route.fulfill({
      json: [{ id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route(prefix + 'pending-cards', (route) => route.fulfill({ json: [] }));
  await page.route(prefix + 'outlets/' + outletId + '**', (route) =>
    route.fulfill({
      json: {
        paused: false,
        currency: 'NGN',
        checkoutMethods: ['cash_on_delivery'],
        pricing: { vatRate: 0.075, serviceChargeRate: 0 },
        roomPricing: { vatRate: 0.075, serviceChargeRate: 0, fixedChargeMinor: 100000 },
        rooms: [{ id: 'r', number: '1204', roomChargeAvailable: false }],
        tables: [{ id: 't', label: '04' }],
        items: [
          {
            id: 'dish',
            name: 'Jollof rice',
            priceMinor: '125000',
            allergenTags: [],
            modifierGroups: [],
          },
        ],
      },
    }),
  );
  await page.route(prefix + 'outlets/' + outletId + '/favourites**', (route) =>
    route.fulfill({ json: [{ id: 'dish', today: 3, units: 12, amount: 1500000 }] }),
  );
  await page.goto('/assisted-orders');
  await page.getByRole('button', { name: 'Counter view' }).click();
  const destination = page.locator('.pos-destination select');
  await destination.selectOption('room/r');
  const item = page.locator('.pos-product').filter({ hasText: 'Jollof rice' });
  const stats = item.locator('.pos-sales');
  await expect(stats).toContainText(/3 sold today;\s*12 sold in total\.\s*₦15,000/);
  await item.click();
  await item.click();
  const summary = page.locator('.pos-summary');
  await expect(summary).toContainText('1,000.00');
  await expect(summary).toContainText('3,500.00');
  for (const value of ['table/t', 'pickup']) {
    await destination.selectOption(value);
    await expect(summary).not.toContainText('1,000.00');
    await expect(summary).toContainText(/Total\s*₦2,500.00/);
  }
});
