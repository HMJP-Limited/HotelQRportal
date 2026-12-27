import { expect, test } from '@playwright/test';
import { adminFixture } from './administration-fixture.js';

test('outlet rates have their own page and every outlet inherits hotel VAT', async ({ page }) => {
  await adminFixture(page);
  const a = '22222222-2222-4222-8222-222222222222',
    b = '33333333-3333-4333-8333-333333333333';
  let reads = 0;
  let saved = {
    revision: 0,
    vatPercent: 7.5,
    defaultPercent: 10,
    currency: 'NGN',
    outlets: [
      { id: a, name: 'Palm Court' },
      { id: b, name: 'Rooms' },
    ],
    plan: {
      outlets: { [b]: { enabled: false, percentBps: null, specialRateId: null } },
      specialRates: [],
    },
  };
  await page.route('**/service-charges', async (route) => {
    if (route.request().method() === 'PUT') {
      const change = route.request().postDataJSON();
      expect(change.revision).toBe(saved.revision);
      saved = { ...saved, ...change, revision: saved.revision + 1 };
    } else reads++;
    await route.fulfill({ json: saved });
  });
  await page.goto('/payments/providers');
  const nav = page.getByRole('navigation', { name: 'Payment settings pages' });
  await expect(nav).toBeVisible();
  expect(reads).toBe(0);
  await nav.getByRole('link', { name: 'VAT & charges' }).click();
  await expect(page).toHaveURL(/\/payments\/vat-service-charges$/);
  const rows = page.locator('.charge-outlet summary');
  await expect(rows.first()).toContainText('7.5%');
  await expect(rows.first()).toContainText('10%');
  await expect(rows.nth(1)).toContainText('Exempt · no charge');
  await page.getByLabel('VAT included in item prices (%)').fill('8');
  await rows.first().click();
  await page.getByLabel('Palm Court standard percentage').fill('12');
  await page.getByRole('button', { name: 'Save VAT and service charges' }).click();
  await expect(page.getByText('VAT and service charges saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(rows.first()).toContainText('12%');
  await expect(rows.first()).toContainText('8%');
  await expect(rows.nth(1)).toContainText('8%');
  await expect(rows.nth(1)).toContainText('Exempt · no charge');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
