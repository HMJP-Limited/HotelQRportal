import { test, expect } from '@playwright/test';
import { studioFixture } from './studio-fixture.js';
test('printer integration loading failure offers a retry while preserving the hotel context', async ({
  page,
}) => {
  const f = await studioFixture(page);
  let unavailable = true;
  await page.route('**/api/v1/admin/properties/*/integrations', (route) =>
    route.fulfill(
      unavailable
        ? { status: 503, json: { error: { message: 'Printer integration unavailable' } } }
        : { json: f.integration },
    ),
  );
  await page.goto('/settings/printers');
  await expect(page.getByRole('heading', { name: 'Kitchen Printing', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry loading', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole('form', { name: 'Kitchen printer settings' })).toHaveCount(0);
  unavailable = false;
  await page.getByRole('button', { name: 'Retry loading', exact: true }).click();
  await expect(page.getByLabel('Printer provider', { exact: true })).toHaveValue('none');
  expect(f.attempts).toHaveLength(0);
});
