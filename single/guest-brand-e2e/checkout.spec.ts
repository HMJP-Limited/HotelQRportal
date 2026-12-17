import { soundFixture } from '../e2e/support/order-sound';
import { checkActionLayout } from './action-layout';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const origin = 'http://127.0.0.1:3310',
  fixture = 'http://127.0.0.1:3311';
async function configure(
  page: import('@playwright/test').Page,
  options: Record<string, unknown> = {},
) {
  await page.request.post(fixture + '/fixture/menu', {
    data: { rich: true, seedCart: true, complex: true, ...options },
  });
}
async function writes(page: import('@playwright/test').Page) {
  return (await page.request.get(fixture + '/fixture/requests')).json();
}
async function acknowledge(page: import('@playwright/test').Page) {
  await page
    .getByRole('group', { name: 'Final allergen acknowledgement' })
    .getByRole('checkbox')
    .check();
}
test.beforeEach(async ({ page, context }) => {
  await page.request.post(fixture + '/fixture/appearance', { data: {} });
  await configure(page);
  await context.addCookies([{ name: 'sid', value: 'fixture-session', url: origin }]);
  await page.route('**/brand-assets/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="200" height="60" fill="#155e45"/></svg>',
    }),
  );
  await page.route('https://menu.fixture.test/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#eee"/></svg>',
    }),
  );
  await page.route('https://payment.fixture.test/**', (r) =>
    r.fulfill({ body: 'Secure fixture payment' }),
  );
  await page.route('**/telemetry/**', (r) => r.fulfill({ status: 204 }));
});
test('checkout respects all ten designs at seven widths with accessible payment and billing controls', async ({
  page,
  context,
}) => {
  test.setTimeout(300000);
  for (const design of [
    'express',
    'boutique',
    'bistro',
    'gallery',
    'garden',
    'spotlight',
    'concierge',
    'market',
    'mosaic',
    'resort',
  ]) {
    await context.addCookies([{ name: 'hotelqr-design-preview', value: design, url: origin }]);
    for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 1000 });
      await page.goto('/checkout');
      await expect(page.getByRole('heading', { name: 'Checkout', exact: true })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        design + ' ' + width,
      ).toBe(true);
      await checkActionLayout(page, width <= 768);
      await expect(page.getByRole('heading', { name: 'Order summary' })).toBeVisible();
      await expect(page.locator('.totals-card')).toContainText('NGN 9,150.00');
      await expect(page.getByLabel('Bill a company or government entity')).toBeVisible();
      if (
        ['express', 'boutique', 'market', 'spotlight'].includes(design) &&
        [390, 1440].includes(width)
      ) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.guest-checkout')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({
          path: `/tmp/hotelqr-checkout-${design}-${width}.png`,
          fullPage: true,
          scale: 'css',
        });
      }
    }
  }
});
test('card checkout retains billing, SMS consent, split charge currency, loyalty and scheduling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await configure(page, { currency: 'USD' });
  await page.goto('/checkout');
  await acknowledge(page);
  await page.getByLabel('Email for the hosted payment').fill('guest@example.test');
  await page.getByLabel('Split this payment').check();
  await page.getByLabel('Amount for the first payment (NGN)').fill('3000.50');
  await page.getByLabel('Schedule delivery for later').check();
  await page.getByLabel('Delivery date and time').fill('2026-11-20T18:00');
  await page.getByLabel('Redeem loyalty points').check();
  await page.getByLabel('Membership code').fill('HQTEST');
  await page.getByLabel('Loyalty PIN').fill('123456');
  await page.getByLabel('Points to redeem').fill('10');
  await page.getByLabel('Bill a company').check();
  await page.getByLabel('Buyer type').selectOption('b2g');
  await page.getByLabel('Buyer TIN').fill('123456789');
  await page.getByLabel('Legal buyer name').fill('Government Buyer');
  await page.getByLabel('Send order updates by SMS').check();
  await page.getByLabel('Mobile number').fill('+2348012345678');
  await page.getByRole('button', { name: 'Continue to secure payment' }).click();
  await expect(page).toHaveURL('https://payment.fixture.test/secure');
  const requests = await writes(page),
    order = requests.find((r: any) => r.path === '/api/v1/orders'),
    payment = requests.find((r: any) => r.path === '/api/v1/payments/intent');
  expect(order.body).toMatchObject({
    paymentMethod: 'card',
    buyer: { kind: 'b2g', tin: '123456789', name: 'Government Buyer' },
    notify: { smsOptIn: true, phone: '+2348012345678' },
    loyalty: { memberCode: 'HQTEST', pin: '123456', redeemPoints: 10 },
  });
  expect(order.body.allergenAcknowledgements).toHaveLength(1);
  expect(payment.body).toMatchObject({ amountMinor: 300050, email: 'guest@example.test' });
});
test('payment retry reuses saved order and ambiguous payment key without duplicating checkout', async ({
  page,
}) => {
  await configure(page, { paymentFailure: true });
  await page.goto('/checkout');
  await acknowledge(page);
  await page.getByLabel('Email for the hosted payment').fill('guest@example.test');
  await page.getByRole('button', { name: 'Continue to secure payment' }).click();
  await expect(page.locator('.guest-checkout [role=alert]')).toContainText(
    'Payment temporarily unavailable',
  );
  await expect(page.getByRole('link', { name: 'Open saved order' })).toBeVisible();
  await expect(page.getByLabel('Email for payment retry')).toBeDisabled();
  await page.getByRole('button', { name: 'Retry secure payment' }).click();
  await expect(page).toHaveURL('https://payment.fixture.test/secure');
  const requests = await writes(page);
  expect(requests.filter((r: any) => r.path === '/api/v1/orders')).toHaveLength(1);
  const intents = requests.filter((r: any) => r.path === '/api/v1/payments/intent');
  expect(intents).toHaveLength(2);
  expect(intents[0].idempotencyKey).toBe(intents[1].idempotencyKey);
});
test('ambiguous order and idempotency conflict retries retain the same request and freeze fields', async ({
  page,
}) => {
  for (const failure of [503, 409]) {
    await configure(page, { orderFailure: failure });
    await page.goto('/checkout');
    await acknowledge(page);
    await page.getByLabel('Email for the hosted payment').fill('guest@example.test');
    await page.getByRole('button', { name: 'Continue to secure payment' }).click();
    await expect(page.locator('.guest-checkout [role=alert]')).toBeVisible();
    await expect(page.getByLabel('Email for the hosted payment')).toBeDisabled();
    await page.getByRole('button', { name: 'Continue to secure payment' }).click();
    await expect(page).toHaveURL('https://payment.fixture.test/secure');
    const orders = (await writes(page)).filter((r: any) => r.path === '/api/v1/orders');
    expect(orders).toHaveLength(2);
    expect(orders[0].idempotencyKey).toBe(orders[1].idempotencyKey);
    expect(orders[0].body).toEqual(orders[1].body);
  }
});
test('disabled hotel allergen feature hides acknowledgements and sends none despite retained cart metadata', async ({
  page,
}) => {
  await configure(page, { allergensEnabled: false, paymentFailure: true });
  await page.goto('/checkout');
  await expect(page.getByRole('group', { name: 'Final allergen acknowledgement' })).toHaveCount(0);
  await expect(page.locator('.checkout-allergen-tags')).toHaveCount(0);
  await page.getByLabel('Email for the hosted payment').fill('guest@example.test');
  await page.getByRole('button', { name: 'Continue to secure payment' }).click();
  await expect(page.locator('.guest-checkout [role=alert]')).toContainText(
    'Payment temporarily unavailable',
  );
  expect(
    (await writes(page)).find((r: any) => r.path === '/api/v1/orders').body
      .allergenAcknowledgements,
  ).toEqual([]);
});
test('room charge and cash checkout require their fields and never start hosted payment', async ({
  page,
}) => {
  for (const method of ['room_charge', 'cash_on_delivery']) {
    await configure(page, {
      location:
        method === 'room_charge' ? { type: 'room', label: '204' } : { type: 'table', label: '12' },
    });
    await page.goto('/checkout');
    await acknowledge(page);
    await page.locator(`input[value="${method}"]`).check();
    if (method === 'room_charge') {
      await page.getByLabel('Room number', { exact: true }).fill('204');
      await page.getByLabel('Guest name on the room').fill('Fixture Guest');
    }
    await page.route('**/orders/80000000-0000-4000-8000-000000000001', (r) =>
      r.fulfill({ body: 'Saved order' }),
    );
    await page.getByRole('button', { name: /^Place order · / }).click();
    await expect(page).toHaveURL(/orders\/80000000/);
    const requests = await writes(page);
    expect(requests.filter((r: any) => r.path === '/api/v1/payments/intent')).toHaveLength(0);
    const order = requests.find((r: any) => r.path === '/api/v1/orders');
    expect(order.body.paymentMethod).toBe(method);
    if (method === 'room_charge')
      expect(order.body.roomCharge).toEqual({ roomNumber: '204', guestName: 'Fixture Guest' });
  }
});

test('manual transfer and POS show the approved instructions and exact charge in Pidgin', async ({
  page,
}) => {
  await configure(page, {
    locale: 'pcm',
    checkoutMethods: ['manual_transfer', 'manual_pos'],
    transferAccount: {
      bankName: 'Demo bank',
      accountName: 'Fixture hotel',
      accountNumber: '0001234567',
    },
    posCollection: 'at_cashier',
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/checkout');
  await expect(page.getByRole('heading', { name: 'Finish your order' })).toBeVisible();
  await expect(page.locator('.manual-payment-info')).toContainText('0001234567');
  await expect(page.locator('.checkout-submit-panel button')).toContainText('9,150.00');
  await page.locator('input[value="manual_pos"]').check();
  await expect(page.locator('.manual-payment-info')).toContainText(/cashier/i);
  await expect(page.locator('.manual-payment-info')).not.toContainText('0001234567');
  await expect(page.locator('.order-destination')).toContainText('Table 12');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('checkout sound waits for confirmation and continues through QR order tracking', async ({
  page,
}) => {
  const sound = await soundFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const orderId = '99999999-9999-4999-8999-999999999999';
  await configure(page, { location: { type: 'table', label: '04' }, orderFailure: 503 });
  await page.route('**/guest-api/orders', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const json = await response.json();
    json.order.id = orderId;
    return route.fulfill({ response, json });
  });
  await page.goto('/checkout');
  await acknowledge(page);
  await page.locator('input[value="cash_on_delivery"]').check();
  const choice = page.getByLabel('Play a sound for confirmation');
  await expect(choice).not.toBeChecked();
  await choice.check();
  await expect.poll(sound.notes).toBe(0);
  const place = page.getByRole('button', { name: /^Place order · / });
  await place.click();
  await expect(page.locator('.guest-checkout [role=alert]')).toBeVisible();
  expect(await sound.notes()).toBe(0);
  await place.click();
  await expect(page.getByRole('button', { name: 'Mute order sounds' })).toBeVisible();
  await expect.poll(sound.notes).toBe(2);
  await sound.emit('order.status', { orderId, status: 'preparing', revision: 2 });
  await expect.poll(sound.notes).toBe(4);
});
