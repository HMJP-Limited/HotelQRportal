import { expect, test } from '@playwright/test';
import { blankGuestCard } from '../packages/contracts/src/schemas/guest-information.js';
import { fixture } from './fixtures.js';
test('property administrator opens guest information from the menu and downloads each format', async ({
  page,
  isMobile,
}) => {
  await fixture(page, 'property_admin');
  let format = '';
  await page.route(/\/api\/.*\/guest-information(?:[/?]|$)/, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/print')) {
      if (url.searchParams.has('format')) {
        format = url.searchParams.get('format')!;
        return route.fulfill({
          contentType: format === 'pdf' ? 'application/pdf' : 'image/' + format,
          body: 'sample',
        });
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
  await page.goto('/');
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const link = page.getByRole('link', { name: 'Guest Information Cards', exact: true });
  await expect(link.locator('xpath=preceding-sibling::*[1]')).toHaveText('Print QR Cards');
  await link.click();
  await expect(
    page.getByRole('img', { name: 'Guest information card, page 1 of 1' }),
  ).toBeVisible();
  for (const kind of ['pdf', 'png', 'jpeg']) {
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download ' + kind.toUpperCase() }).click();
    expect((await downloaded).suggestedFilename()).toMatch(
      new RegExp('\\.' + (kind === 'jpeg' ? 'jpg' : kind) + '$'),
    );
    expect(format).toBe(kind);
  }
  await expect(page.getByRole('button', { name: 'Publish card' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('front desk cannot open the guest card print workspace', async ({ page, isMobile }) => {
  const { reads } = await fixture(page, 'front_desk');
  await page.goto('/management/guest-information');
  await expect(page).toHaveURL(/\/$/);
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Guest Information Cards', exact: true }),
  ).toHaveCount(0);
  expect(reads.some((path) => path.includes('/guest-information'))).toBe(false);
});
