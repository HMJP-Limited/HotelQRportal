import { test, expect } from '@playwright/test';
import { fixture, propertyId } from './fixtures.js';
test('Hotel manager sees operational exceptions on sign-in', async ({ page }) => {
  await fixture(page, 'hotel_manager');
  await page.route('**/api/**', (route) =>
    route.request().resourceType() === 'script' ? route.continue() : route.fallback(),
  );
  const now = new Date().toISOString();
  await page.route('**/api/v1/staff/hotel-operations/**', (r) =>
    r.fulfill({
      json: {
        label: 'Operating shift',
        hotel: { name: 'Test', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
        now,
        today: '2026-12-29',
        day: '2026-12-29',
        start: now,
        end: now,
        checks: [
          {
            subject: 'Review order 101',
            source: 'review/order/101',
            group: 'Balance due',
            category: 'Settlement',
            detail: 'Confirm service',
            due: 100000,
            currency: 'NGN',
            urgent: true,
          },
        ],
        rights: ['sales', 'coordinate', 'stock', 'breakfast', 'rooms'],
        queue: Array.from({ length: 9 }, (_, i) => ({
          id: String(i),
          subject: 'Check stock at outlet ' + i,
          state: 'Open',
          handler: 'Test supervisor',
          due: now,
          source: 'follow-up-' + i,
        })),
        limits: [],
        people: [],
        rooms: [],
        breakfast: [],
        stock: Array.from({ length: 96 }, (_, i) => ({
          id: String(i),
          location: 'Inner Bar',
          product: 'Water',
          minimum: 5,
          available: 0,
          updated: now,
        })),
        terminals: [],
      },
    }),
  );
  await page.goto('/?propertyId=' + propertyId);
  await expect(page.locator('.ho h1')).toContainText('Hotel Operations', { timeout: 15000 });
  await expect(page.locator('.ho-cards')).toContainText('Unverified');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.ho-print-brief')).toBeVisible();
  await expect(page.locator('.ho-signals')).toBeHidden();
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const pdf = await page.pdf({
      format: 'A4',
      margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' },
    });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  }
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: /Zero or below/ }).click();
  await expect(page.locator('.ho table')).toContainText('Water');
  await expect(page.getByText('Approval limits')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cross-shift review' }).click();
  await expect(page.getByText('Review order 101')).toBeVisible();
  await expect(page.locator('.duty h3')).toContainText('NGN 1,000.00');
  await page.getByRole('button', { name: 'Assign review' }).click();
  await expect(page.locator('[role=dialog] textarea')).toHaveValue('Confirm service');
});
