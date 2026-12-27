import { expect, test } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

test('workspace layout follows the screen and remembers the terminal preference', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/kds');
  const shell = page.locator('.staff-shell--fixed');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const choose = async (layout: string) => {
    await page.getByRole('button', { name: /Open profile for/ }).click();
    await page.getByLabel('Workspace layout').selectOption(layout);
    await page.getByRole('button', { name: 'Close profile' }).click();
  };
  await expect(shell).toHaveAttribute('data-compact', 'true');
  await expect(page.locator('.staff-sidebar')).toBeHidden();
  await expect(page.locator('.staff-topbar')).toHaveCSS('height', '54px');
  await expect(page.getByRole('heading', { name: 'Preparation queue' })).toBeInViewport();
  await menu.click();
  const nav = page.getByRole('dialog', { name: 'Staff navigation' });
  await nav.getByRole('link', { name: 'Outlet Management' }).click();
  await expect(nav).toBeHidden();
  await expect(page).toHaveURL(/management\/outlets/);
  await choose('full');
  await page.reload();
  await expect(page.locator('.staff-sidebar')).toBeVisible();
  await choose('compact');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.reload();
  await expect(menu).toBeVisible();
  await choose('auto');
  await expect(page.locator('.staff-sidebar')).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 660 });
  await expect(menu).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(shell).toHaveAttribute('data-compact', 'false');
});

test('cashier can use payment lookup and till side by side at POS size', async ({ page }) => {
  await fixture(page, 'cashier');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.route('**/assisted-orders/outlets', (route) =>
    route.fulfill({
      json: [{ id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route('**/assisted-orders/outlets/' + outletId + '*', (route) =>
    route.fulfill({
      json: { currency: 'NGN', rooms: [], tables: [], checkoutMethods: [], items: [] },
    }),
  );
  await page.route('**/manual-payments?*', (route) => route.fulfill({ json: [] }));
  await page.route('**/till?*', (route) =>
    route.fulfill({
      json: {
        currency: 'NGN',
        day: { id: 'day', collectionMode: 'till' },
        shift: null,
        orders: [],
        nextCursor: null,
      },
    }),
  );
  await page.goto('/assisted-orders');
  await page.getByRole('button', { name: 'Cashier & payments' }).click();
  await page.getByLabel('Service outlet').selectOption(outletId);
  await expect(page.getByLabel('Till name')).toBeInViewport();
  const manual = await page
    .getByRole('heading', { name: 'Confirm a manual payment' })
    .boundingBox();
  const till = await page.getByRole('heading', { name: 'Cashier till' }).boundingBox();
  expect(till!.x).toBeGreaterThan(manual!.x + manual!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
