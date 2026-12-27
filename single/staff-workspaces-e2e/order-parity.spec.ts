import { test, expect } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

// Run the same contract against desktop web and the phone layout with its native bridge.
for (const scenario of [
  'offline',
  'cash_on_delivery',
  'manual_transfer',
  'manual_pos',
  'card',
  'room_charge',
]) {
  test(
    'staff order workflow matches the shared contract for ' + scenario,
    async ({ page }, info) => {
      const app = info.project.name === 'mobile';
      const method = scenario === 'offline' ? 'cash_on_delivery' : scenario;
      await fixture(page, 'waiter');
      if (app) {
        await page.addInitScript(() => {
          Object.defineProperty(navigator, 'userAgent', {
            value: navigator.userAgent + ' HotelQRStaff/1.0.0',
          });
          Object.assign(window, {
            ReactNativeWebView: {
              postMessage: (input: string) => {
                const msg = JSON.parse(input);
                if (msg.type === 'print') document.documentElement.dataset.print = msg.pdf;
              },
            },
          });
        });
      }
      const root = '**/api/v1/staff/assisted-orders';
      await page.route(root + '/pending-cards', (r) => r.fulfill({ json: [] }));
      await page.route(root + '/outlets', (r) =>
        r.fulfill({
          json: [
            { id: outletId, propertyId, name: 'Restaurant', property: 'Test Hotel', open: true },
          ],
        }),
      );
      await page.route(root + '/outlets/' + outletId + '*', (r) =>
        r.fulfill({
          json: {
            paused: false,
            pricing: { vatRate: 0, serviceChargeRate: 0.1 },
            currency: 'NGN',
            checkoutMethods: [
              'cash_on_delivery',
              'manual_transfer',
              'manual_pos',
              'card',
              'room_charge',
            ],
            cardAvailable: true,
            rooms: [
              { id: 'room', number: '103', roomChargeAvailable: true },
              { id: 'empty', number: '104', roomChargeAvailable: false },
            ],
            tables: [{ id: 'table', label: '04' }],
            items: [
              {
                id: 'rice',
                name: 'Jollof rice',
                priceMinor: '150000',
                allergenTags: ['milk'],
                modifierGroups: [
                  {
                    id: 'side',
                    name: 'Choose a side',
                    type: 'single',
                    min: 1,
                    max: 1,
                    options: [
                      {
                        id: 'plantain',
                        name: 'Plantain',
                        priceDeltaMinor: '50000',
                        allergenTags: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      );
      const room = method === 'room_charge';
      const pickup = method === 'cash_on_delivery';
      const destination = room
        ? { kind: 'room', id: 'room' }
        : pickup
          ? { kind: 'pickup' }
          : { kind: 'table', id: 'table' };
      const expected = {
        outletId,
        destination,
        items: [
          {
            outletMenuItemId: 'rice',
            quantity: 2,
            notes: 'No pepper',
            unitPriceMinor: 200000,
            selectedModifiers: [{ groupId: 'side', optionId: 'plantain', qty: 1 }],
          },
        ],
      };
      await page.route(root + '/review', (r) =>
        r.fulfill({
          json: {
            currency: 'NGN',
            itemsSubtotal: '400000',
            serviceCharge: '40000',
            ofWhichVat: '28000',
            total: '440000',
            verification: room ? 'room-proof' : undefined,
          },
        }),
      );
      await page.route(root, (r) =>
        r.fulfill({
          json: {
            id: 'ticket',
            number: 'X001',
            currency: 'NGN',
            placedBy: 'Service team',
            paymentMethod: method,
            totalMinor: 440000,
            status: method === 'card' ? 'cart_pending' : 'placed',
          },
        }),
      );
      await page.route(root + '/ticket/payment-status', (r) =>
        r.fulfill({
          json: {
            status: method === 'card' ? 'cart_pending' : 'placed',
            paymentStatus: null,
            folioPosted: room,
          },
        }),
      );
      await page.route(root + '/ticket/card-checkout', (r) =>
        r.fulfill({ json: { checkoutUrl: 'https://checkout.example.test/pay' } }),
      );
      await page.route(root + '/outlets/' + outletId + '/print/ticket?print=1&output=web', (r) =>
        r.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF' }),
      );
      await page.goto('/assisted-orders');
      if (app) await page.getByRole('button', { name: /Restaurant · Outlet pickup/ }).click();
      const dest = page.getByRole('combobox', { name: 'Destination', exact: true });
      await dest.selectOption('room/empty');
      await expect(page.locator('option[value="room_charge"]')).toHaveCount(0);
      if (app) await page.getByRole('button', { name: /Room 104/ }).click();
      await dest.selectOption(room ? 'room/room' : pickup ? 'pickup' : 'table/table');
      await page.getByRole('button', { name: /Jollof rice/ }).click();
      const add = page.getByRole('button', { name: /Add to order/ });
      await expect(add).toBeDisabled();
      await expect(page.getByText('Contains milk')).toBeVisible();
      await page.getByRole('checkbox', { name: /Plantain/ }).check();
      await page.getByLabel('Quantity', { exact: true }).fill('2');
      await page.getByLabel('Kitchen notes (optional)').fill('No pepper');
      await add.click();
      if (app) await page.locator('.mobile-cart').click();
      const pay = page.getByRole('combobox', { name: 'Payment method' });
      await expect(pay.locator('option')).toHaveCount(room ? 5 : 4);
      await pay.selectOption(method);
      const review = page.getByRole('button', { name: 'Review order' });
      if (room) {
        await expect(review).toBeDisabled();
        await page.getByLabel('Registered guest name').fill('Test Guest');
      }
      if (scenario === 'offline') {
        await page.context().setOffline(true);
        await expect(page.getByText(/Offline · kitchen/)).toBeVisible();
        if (!app) {
          await expect(review).toBeDisabled();
          return;
        }
        await review.click();
        await page.getByRole('button', { name: 'Queue cash order' }).click();
        await expect(page.getByText('Queued for connection')).toBeVisible();
        const submission = page.waitForRequest(root);
        await page.context().setOffline(false);
        expect((await submission).postDataJSON()).toEqual({
          ...expected,
          requestId: expect.any(String),
          expectedTotalMinor: 440000,
          expectedPromotionId: null,
          payment: { method },
        });
        await expect(page.getByText('Confirmed · X001')).toBeVisible();
        return;
      }
      const reviewRequest = page.waitForRequest(root + '/review');
      await review.click();
      const body = (await reviewRequest).postDataJSON();
      expect(body).toEqual({
        ...expected,
        payment: room
          ? { method, guestName: 'Test Guest', checkoutId: expect.any(String) }
          : { method },
      });
      await expect(page.getByText('VAT included')).toBeVisible();
      await expect(page.getByText('Service charge')).toBeVisible();
      await expect(page.getByText('Total due')).toBeVisible();
      const placement = page.waitForRequest(root);
      await page.getByRole('button', { name: 'Place order', exact: true }).click();
      const submitted = (await placement).postDataJSON();
      expect(submitted).toEqual({
        ...expected,
        requestId: room ? body.payment.checkoutId : expect.any(String),
        expectedTotalMinor: 440000,
        expectedPromotionId: null,
        payment: room ? { method, verification: 'room-proof' } : { method },
      });
      await expect(page.getByRole('heading', { name: /Order X001/ })).toBeVisible();
      if (room) await expect(page.getByText('Posted to the verified room folio.')).toBeVisible();
      if (method === 'card') {
        await page.getByLabel('Guest email for the payment provider').fill('guest@example.test');
        await page.getByRole('button', { name: 'Get secure checkout link' }).click();
        await expect(page.getByRole('link', { name: 'Open secure card checkout' })).toHaveAttribute(
          'href',
          'https://checkout.example.test/pay',
        );
      } else {
        const pdfRequest = page.waitForRequest(
          root + '/outlets/' + outletId + '/print/ticket?print=1&output=web',
        );
        await page.getByRole('button', { name: 'Print', exact: true }).click();
        await pdfRequest;
        if (app)
          await expect(page.locator('html')).toHaveAttribute(
            'data-print',
            'data:application/pdf;base64,JVBERi0xLjcKJSVFT0Y=',
          );
      }
    },
  );
}
