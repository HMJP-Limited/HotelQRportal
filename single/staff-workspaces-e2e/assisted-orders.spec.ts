import { test, expect } from '@playwright/test';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, outletId, propertyId } from './fixtures.js';

for (const design of STAFF_PORTAL_THEMES) {
  test(
    design.name + ' supports selecting an outlet, building and reviewing an order',
    async ({ page }, info) => {
      await fixture(page, 'cashier');
      await page.route('**/api/v1/staff/appearance', (route) =>
        route.fulfill({ json: { theme: design.id } }),
      );
      const prefix = '**/api/v1/staff/assisted-orders/';
      await page.route(prefix + 'outlets', (route) =>
        route.fulfill({
          json: [
            { id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true },
            { id: 'paused', name: 'Pool bar', property: 'Test Hotel', open: false },
          ],
        }),
      );
      await page.route(prefix + 'pending-cards', (route) => route.fulfill({ json: [] }));
      await page.route(prefix + 'outlets/' + outletId + '*', (route) =>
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
      if (design === STAFF_PORTAL_THEMES[0]) {
        await page.route('**/api/v1/staff/assisted-orders', (route) =>
          route.fulfill({
            json: {
              id: 'placed-one',
              number: 'PC-123',
              currency: 'NGN',
              totalMinor: 275000,
              status: 'new',
              placedBy: 'Front desk',
              paymentMethod: 'cash_on_delivery',
            },
          }),
        );
        let printed = false;
        await page.route(
          prefix + 'outlets/' + outletId + '/print/placed-one?print=1&output=web',
          (route) => {
            printed = true;
            return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF' });
          },
        );
        await page.getByRole('button', { name: 'Place order', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Order PC-123 placed' })).toBeVisible();
        await page.getByRole('button', { name: 'Print', exact: true }).click();
        await expect.poll(() => printed).toBe(true);
        return;
      }
      await page.getByRole('button', { name: 'Edit order' }).click();
      await page.getByRole('button', { name: 'Remove Dish 6' }).click();
      await expect(page.getByText('Your order is empty')).toBeVisible();
    },
  );
}

test('a cashier can open payments and table checks directly, print an outstanding bill and print after confirmation', async ({
  page,
}) => {
  await fixture(page, 'cashier');
  let paid = false;
  const printed: boolean[] = [];
  await page.route('**/assisted-orders/outlets', (route) =>
    route.fulfill({
      json: [{ id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route('**/assisted-orders/outlets/' + outletId + '*', (route) =>
    route.fulfill({ json: { currency: 'NGN', tables: [], rooms: [], items: [] } }),
  );
  await page.route('**/manual-payments?*', (route) =>
    route.fulfill({
      json: paid
        ? []
        : [
            {
              id: 'bill-one',
              number: 'PC-0001',
              currency: 'NGN',
              method: 'manual_transfer',
              dueMinor: 150000,
            },
          ],
    }),
  );
  await page.route('**/till?*', (route) =>
    route.fulfill({ json: { day: null, shift: null, orders: [], currency: 'NGN' } }),
  );
  await page.route('**/manual-payments/method?number=PC-0001', (route) =>
    route.fulfill({
      json: {
        id: 'bill-one',
        number: 'PC-0001',
        revision: 1,
        currency: 'NGN',
        method: 'manual_transfer',
        dueMinor: paid ? 0 : 150000,
        enabled: ['manual_transfer'],
      },
    }),
  );
  await page.route('**/manual-payments/bill-one/confirm', (route) => {
    paid = true;
    return route.fulfill({ json: {} });
  });
  await page.route(
    '**/assisted-orders/outlets/' + outletId + '/print/bill-one?print=1&output=web',
    (route) => {
      printed.push(paid);
      return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF' });
    },
  );
  await page.goto('/assisted-orders/table-checks');
  await expect(page.getByRole('heading', { name: 'Table checks', level: 1 })).toBeVisible();
  const nav = page.locator('.staff-sidebar');
  if (await nav.isVisible()) await nav.getByRole('link', { name: 'Cashier & payments' }).click();
  else {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Staff navigation' })
      .getByRole('link', { name: 'Cashier & payments' })
      .click();
  }
  await expect(page).toHaveURL(/assisted-orders\/cashier$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cashier & payments', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View order details for PC-0001' })).toBeVisible();
  await page.getByRole('button', { name: 'Print', exact: true }).first().click();
  await expect.poll(() => printed.slice()).toEqual([false]);
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await page.getByLabel('Amount received').fill('1500');
  await page.getByLabel('Credited bank transaction reference').fill('TEST-0001');
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await page.getByRole('button', { name: 'Print payment receipt' }).click();
  await expect.poll(() => printed.slice()).toEqual([false, true]);
});

test('cashier workspaces fit every portal design', async ({ page }) => {
  test.setTimeout(120000);
  await fixture(page, 'cashier');
  let activeTheme = STAFF_PORTAL_THEMES[0]!.id;
  await page.route('**/api/v1/staff/appearance', (route) =>
    route.fulfill({ json: { theme: activeTheme } }),
  );
  await page.route('**/assisted-orders/outlets', (route) =>
    route.fulfill({
      json: [{ id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route('**/manual-payments?*', (route) => route.fulfill({ json: [] }));
  await page.route('**/till?*', (route) =>
    route.fulfill({ json: { day: null, shift: null, orders: [], currency: 'NGN' } }),
  );
  for (const design of STAFF_PORTAL_THEMES) {
    activeTheme = design.id;
    // A new page paints the previous design from storage until the policy arrives.
    // Check the server's selection and the resulting layout independently.
    const [response] = await Promise.all([
      page.waitForResponse('**/api/v1/staff/appearance'),
      page.goto('/'),
    ]);
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({ theme: design.id });
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
    const cards = page.locator('.daily-workspace-grid');
    await expect(cards.getByRole('link', { name: 'Table checks' })).toBeVisible();
    await expect(cards.getByRole('link', { name: 'Kitchen' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await cards.getByRole('link', { name: 'Cashier & payments' }).click();
    await expect(page.getByRole('heading', { name: 'Print an order document' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test('service team can open table checks and cannot open the cashier workspace', async ({
  page,
}) => {
  await fixture(page, 'waiter');
  await page.route('**/assisted-orders/outlets', (route) =>
    route.fulfill({
      json: [{ id: outletId, propertyId, name: 'Palm Court', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route('**/assisted-orders/outlets/' + outletId + '*', (route) =>
    route.fulfill({ json: { currency: 'NGN', tables: [], rooms: [], items: [] } }),
  );
  await page.route('**/outlets/' + outletId + '/checks', (route) => route.fulfill({ json: [] }));

  await page.goto('/assisted-orders/table-checks');
  await expect(
    page.getByRole('heading', { name: 'Table checks', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cashier & payments' })).toHaveCount(0);
  await page.goto('/assisted-orders/cashier');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('link', { name: 'Cashier & payments' })).toHaveCount(0);
});
test('accountant opens finance and can select the assigned property', async ({ page }) => {
  await fixture(page, 'accountant');
  await page.goto('/finance');
  await expect(page.getByRole('combobox', { name: 'Property', exact: true })).toContainText(
    'Ternopil Test Hotel',
  );
  await page.goto('/assisted-orders');
  await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
  await expect(page.getByRole('link', { name: 'Place an order' })).toHaveCount(0);
});
