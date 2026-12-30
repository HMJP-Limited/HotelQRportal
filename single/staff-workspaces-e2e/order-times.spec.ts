import { test, expect } from '@playwright/test';
import { fixture, propertyId, outletId, dishId } from './fixtures.js';
test('My Orders shows order and paid timestamps on both sides in hotel time', async ({ page }) => {
  await fixture(page, 'waiter');
  await page.route('**/assisted-orders/move-outlet/*/access', (route) =>
    route.fulfill({ json: { all: false, outlets: [], destinations: [] } }),
  );
  const order = {
    id: dishId,
    outletId,
    number: 'QA-0001',
    dailyNumber: '00001',
    financialRevision: 1,
    table: null,
    room: null,
    placedAt: '2026-12-29T22:15:01Z',
    paidAt: '2026-12-29T23:32:04Z',
    status: 'delivered',
    paymentMethod: 'manual_pos',
    paymentState: 'paid',
    clockState: 'Paid',
    currency: 'NGN',
    totalMinor: 120000,
    subtotalMinor: 120000,
    serviceChargeMinor: 0,
    taxMinor: 0,
    tipMinor: null,
    dueMinor: 0,
    items: [{ name: 'Test', quantity: 1, linePriceMinor: 120000, status: 'delivered' }],
  };
  await page.route('**/assisted-orders/history/**', (route) =>
    route.fulfill({
      json: {
        propertyName: 'Test',
        timeZone: 'Africa/Lagos',
        today: '2026-12-30',
        outlets: [{ id: outletId, name: 'Test outlet' }],
        total: 2,
        pageSize: 20,
        orders: [
          order,
          {
            ...order,
            id: propertyId,
            number: 'QA-0002',
            status: 'placed',
            paymentState: 'pending',
            paidAt: null,
            clockState: 'Not paid',
            dueMinor: 120000,
          },
        ],
      },
    }),
  );
  await page.goto('/my-orders?propertyId=' + propertyId);
  for (const section of ['.history-list button:first-child', '.history-detail']) {
    const labels = page.locator(section + ' .order-times');
    await expect(labels).toBeVisible();
    await expect(labels).toContainText('Order time · 29 Dec 2026, 23:15:01');
    await expect(labels).toContainText('Paid time · 30 Dec 2026, 00:32:04');
  }
  await page.locator('.history-list button').nth(1).click();
  await expect(page.locator('.history-detail .order-times')).toContainText('Paid time · Not paid');
});
