import { expect, test } from '@playwright/test';
import { blankGuestCard } from '../packages/contracts/src/schemas/guest-information.js';
import { fixture } from './fixtures.js';
test('property administrator sees the published card and can export an image', async ({ page }) => {
  await fixture(page, 'property_admin');
  let format = '';
  await page.route(/\/api\/.*\/guest-information(?:[/?]|$)/, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/print')) {
      if (url.searchParams.has('format')) {
        format = url.searchParams.get('format')!;
        return route.fulfill({ contentType: 'image/jpeg', body: 'sample' });
      }
      return route.fulfill({
        json: {
          page: 1,
          pages: 1,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="594"/>',
        },
      });
    }
    return route.fulfill({
      json: {
        revision: 1,
        propertyName: 'Test Hotel',
        currency: 'NGN',
        card: { ...blankGuestCard(), contacts: [{ label: 'Reception', number: '101' }] },
      },
    });
  });
  await page.goto('/management/guest-information');
  await page.getByRole('button', { name: 'Download JPEG' }).click();
  await expect.poll(() => format).toBe('jpeg');
  await expect(page.getByRole('button', { name: 'Publish card' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
