import { test, expect } from '@playwright/test';
import { studioFixture } from './studio-fixture.js';
test('replacing an unreachable photo restores the library image without reloading the page', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.items[0].imageUrl = 'https://photos.example.test/broken.png';
  await page.route('https://photos.example.test/broken.png', (route) =>
    route.fulfill({ status: 404, body: 'Not found' }),
  );
  await page.goto('/settings/guest-ordering');
  const image = page.locator('.studio-photo-card').first().locator('img');
  await expect(image).toBeAttached();
  await page.locator('.studio-photo-card').first().scrollIntoViewIfNeeded();
  await expect(image).toBeHidden();
  await page.getByRole('button', { name: 'Edit photo for Dish 1', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit dish photo' });
  await drawer
    .getByLabel('Photo URL for Dish 1', { exact: true })
    .fill('https://photos.example.test/replacement.png');
  await drawer.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(image).toHaveAttribute('src', 'https://photos.example.test/replacement.png');
  await expect(image).toBeVisible();
  expect(f.items[0].sku).toBe('DISH-1');
});
