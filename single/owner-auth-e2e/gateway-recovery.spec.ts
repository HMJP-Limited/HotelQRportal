import { test, expect } from '@playwright/test';

test('a stalled deployment check times out and can recover without bypassing ownership', async ({
  page,
}) => {
  await page.clock.install();
  let stalled = true;
  await page.route('**/api/**', async (route) => {
    if (route.request().url().includes('/setup/status')) {
      if (stalled) return;
      return route.fulfill({
        json: { setupAvailable: false, setupConfigured: false, hotelName: 'Recovery Hotel' },
      });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/login');
  await expect(
    page.getByRole('status').filter({ hasText: 'Opening the hotel control centre…' }),
  ).toBeVisible();
  await expect(page.getByLabel('Owner email')).toHaveCount(0);
  await page.clock.runFor(10_100);
  await expect(
    page.getByRole('heading', { name: 'The control centre is unavailable' }),
  ).toBeVisible();
  await expect(page.getByLabel('Owner email')).toHaveCount(0);
  stalled = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Owner email')).toBeVisible();
});

test('an invalid successful gateway response fails closed', async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ json: {} }));
  await page.goto('/login');
  await expect(
    page.getByRole('heading', { name: 'The control centre is unavailable' }),
  ).toBeVisible();
  await expect(page.getByLabel('Owner email')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create Super Admin' })).toHaveCount(0);
});
