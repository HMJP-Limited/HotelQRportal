import { test, expect } from '@playwright/test';
import { adminFixture, propertyId, staffId } from './administration-fixture';
test('owner can restrict an outlet print event independently', async ({ page }) => {
  await adminFixture(page);
  const writes: unknown[] = [];
  const site = { id: staffId, name: 'Inner Bar', revision: 0, rules: [] };
  await page.route(
    '**/api/v1/admin/properties/' + propertyId + '/print-management/rules',
    (route) => {
      if (route.request().method() === 'PUT') {
        const input = route.request().postDataJSON();
        writes.push(input);
        site.rules = input.rules;
        site.revision++;
      }
      return route.fulfill({ json: { printers: ['Bar'], outlets: [site] } });
    },
  );
  await page.goto('/printing/rules');
  const form = page.locator('.outlet-rules');
  await form.getByLabel('Printout type').selectOption('breakfast');
  await expect(form.getByLabel('When').locator('option')).toHaveCount(2);
  await form.getByLabel('Printout type').selectOption('merged');
  await form.getByLabel('When').selectOption('automatic');
  await form.getByLabel('Copies').selectOption('2');
  await form.getByLabel('Windows printer').fill('Bar');
  await form.getByText('Save rule', { exact: true }).click();
  await expect(form.getByText('Saved for Inner Bar.')).toBeVisible();
  expect(writes).toEqual([
    {
      outletId: staffId,
      revision: 0,
      rules: [{ kind: 'merged', event: 'automatic', copies: 2, printer: 'Bar', gateway: null }],
    },
  ]);
  await form.getByLabel('Copies').selectOption('0');
  await expect(form.getByLabel('Windows printer')).toHaveCount(0);
});
