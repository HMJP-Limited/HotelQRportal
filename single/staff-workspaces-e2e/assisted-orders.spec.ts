import { test, expect } from '@playwright/test';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, outletId } from './fixtures.js';

for (const design of STAFF_PORTAL_THEMES) {
  test(
    design.name + ' supports selecting an outlet, building and reviewing an order',
    async ({ page }, info) => {
      await fixture(page);
      await page.route('**/api/v1/staff/appearance', (route) =>
        route.fulfill({ json: { theme: design.id } }),
      );
      const prefix = '**/api/v1/staff/assisted-orders/';
      await page.route(prefix + 'outlets', (route) =>
        route.fulfill({
          json: [
            { id: outletId, name: 'Palm Court', property: 'Test Hotel', open: true },
            { id: 'paused', name: 'Pool bar', property: 'Test Hotel', open: false },
          ],
        }),
      );
      await page.route(prefix + 'pending-cards', (route) => route.fulfill({ json: [] }));
      await page.route(prefix + 'outlets/' + outletId, (route) =>
        route.fulfill({
          json: {
            paused: false,
            currency: 'NGN',
            checkoutMethods: ['cash_on_delivery'],
            cardAvailable: false,
            rooms: [],
            tables: [{ id: '4', label: '04' }],
            items: Array.from({ length: 7 }, (_, i) => ({
              id: 'dish' + i,
              name: 'Dish ' + i,
              priceMinor: '125000',
              allergenTags: [],
              modifierGroups: [],
            })),
          },
        }),
      );
      await page.route(prefix + 'review', (route) => {
        const draft = route.request().postDataJSON();
        expect(draft.destination).toEqual({ kind: 'table', id: '4' });
        expect(draft.items[0].quantity).toBe(2);
        return route.fulfill({
          json: {
            currency: 'NGN',
            itemsSubtotal: '250000',
            serviceCharge: '25000',
            ofWhichVat: '0',
            total: '275000',
          },
        });
      });
      const desktop = info.project.name === 'desktop';
      await page.goto('/assisted-orders');
      await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
      await expect(page.getByRole('button', { name: /Pool bar/ })).toBeDisabled();
      const fits = async () =>
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBeTruthy();
      for (const width of desktop ? [1440, 1024] : [320, 768, 390]) {
        await page.setViewportSize({ width, height: 900 });
        if (desktop)
          await expect(page.locator('.staff-sidebar')).toHaveCSS(
            'width',
            design.navigation === 'rail' ? '72px' : '288px',
          );
        else await expect(page.locator('.staff-sidebar')).toBeHidden();
        await fits();
      }
      if (desktop) {
        await page.setViewportSize({ width: 1024, height: 768 });
        await expect(page.locator('.staff-sidebar')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
        const details = await page.getByRole('group', { name: 'Order details' }).boundingBox();
        const summary = await page.locator('.assisted-ticket').boundingBox();
        expect(summary!.x).toBeGreaterThanOrEqual(details!.x + details!.width);
        await expect(page.getByRole('button', { name: 'Review order' })).toBeInViewport();
        await fits();
      }
      if (!desktop) {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        const drawer = page.getByRole('dialog', { name: 'Staff navigation' });
        await expect(drawer).toHaveCSS('width', '320px');
        await drawer.getByRole('button', { name: 'Close navigation' }).click();
      }
      await page.getByRole('button', { name: /Palm Court/ }).click();
      await page
        .getByRole('combobox', { name: 'Destination', exact: true })
        .selectOption('table/4');
      await page.getByRole('button', { name: 'Next products' }).click();
      await page.getByLabel('Search products').fill('Dish 6');
      await page.getByRole('button', { name: /Dish 6/ }).click();
      await page.getByLabel('Quantity', { exact: true }).fill('2');
      await page.getByRole('button', { name: /Add to order/ }).click();
      await expect(page.getByLabel('Service outlet')).toBeDisabled();
      await expect(page.getByText('Items subtotal')).toBeVisible();
      await page.getByRole('button', { name: 'Review order' }).click();
      await expect(page.getByRole('heading', { name: 'Confirm order' })).toBeVisible();
      await expect(page.getByText('Total due')).toBeVisible();
      await fits();
      await page.getByRole('button', { name: 'Edit order' }).click();
      await page.getByRole('button', { name: 'Remove Dish 6' }).click();
      await expect(page.getByText('Your order is empty')).toBeVisible();
    },
  );
}
