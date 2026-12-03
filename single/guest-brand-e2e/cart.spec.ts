import { checkActionLayout } from './action-layout';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const origin = 'http://127.0.0.1:3310',
  fixture = 'http://127.0.0.1:3311';
const rice = 'Smoky jollof rice',
  fish = 'Grilled catch with seasonal vegetables';
const designs = [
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
];
const photo =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#e9d7ab"/><circle cx="320" cy="240" r="160" fill="#fffaf0"/><circle cx="320" cy="240" r="120" fill="#b87338"/></svg>';
const lineId = '70000000-0000-4000-8000-000000000001';
async function configure(
  page: import('@playwright/test').Page,
  settings: Record<string, unknown> = {},
) {
  await page.request.post(fixture + '/fixture/menu', {
    data: { rich: true, seedCart: true, complex: true, ...settings },
  });
}
async function writes(page: import('@playwright/test').Page) {
  return await (await page.request.get(fixture + '/fixture/requests')).json();
}
test.beforeEach(async ({ page, context }) => {
  await page.request.post(fixture + '/fixture/appearance', { data: {} });
  await configure(page);
  await context.addCookies([{ name: 'sid', value: 'fixture-session', url: origin }]);
  await page.route('**/brand-assets/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: photo }),
  );
  await page.route('https://menu.fixture.test/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: photo }),
  );
  await page.route('**/telemetry/**', (route) => route.fulfill({ status: 204 }));
});
test('cart and editor preserve all designs at seven viewports with readable totals and accessible controls', async ({
  page,
  context,
}) => {
  test.setTimeout(300000);
  for (const design of designs) {
    await context.addCookies([{ name: 'hotelqr-design-preview', value: design, url: origin }]);
    for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
      await page.goto('/cart');
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      await expect(page.getByRole('heading', { name: 'Cart', exact: true })).toBeVisible();
      await expect(page.locator('.guest-cart-line')).toHaveCount(2);
      expect(
        await page
          .locator('.guest-cart-line')
          .first()
          .evaluate(
            (el) =>
              el.querySelector('.commerce-item-photo')!.getBoundingClientRect().right + 8 <=
              el.querySelector('.cart-line__body')!.getBoundingClientRect().left,
          ),
      ).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        design + ' ' + width,
      ).toBe(true);
      await checkActionLayout(page, width <= 768);
      await expect(page.locator('.totals-card .total-row')).toContainText('NGN 9,150.00');
      await expect(page.locator('.totals-card')).toContainText('Gratuity');
      if (width === 1440)
        expect(
          await page.locator('.guest-cart').evaluate((el) => el.getBoundingClientRect().width),
        ).toBeGreaterThan(1100);
      if (
        ['express', 'boutique', 'bistro', 'market', 'spotlight'].includes(design) &&
        [390, 1440].includes(width)
      ) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.guest-cart')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({
          path: `/tmp/hotelqr-cart-${design}-${width}.png`,
          fullPage: true,
          scale: 'css',
        });
      }
      await page.getByRole('button', { name: `Edit item: ${rice}`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: `Edit item: ${rice}`, exact: true });
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      if (design === 'express' && [390, 1440].includes(width)) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.guest-cart-dialog')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({ path: `/tmp/hotelqr-cart-editor-${width}.png`, scale: 'css' });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(
        page.getByRole('button', { name: `Edit item: ${rice}`, exact: true }),
      ).toBeFocused();
    }
  }
});
test('quantity mutations lock checkout and use the complete authoritative cart response', async ({
  page,
}) => {
  await configure(page, { mutationDelay: 600 });
  await page.goto('/cart');
  const increase = page.getByRole('button', { name: `Increase ${rice}`, exact: true });
  await increase.click();
  await expect(
    page.getByRole('button', { name: 'Continue to checkout', exact: true }),
  ).toBeDisabled();
  await expect(increase).toBeDisabled();
  await expect(page.locator('.totals-card .total-row')).toContainText('NGN 11,400.00');
  await expect(
    page.getByRole('button', { name: 'Continue to checkout', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('group', { name: `Quantity: ${rice}`, exact: true }).getByRole('status'),
  ).toHaveText('3');
  expect((await writes(page)).filter((r: any) => r.method === 'PATCH')).toHaveLength(1);
  await expect(page.locator('.guest-cart-modifiers').first()).toContainText('Classic');
  await expect(page.locator('.guest-cart-allergens').first()).toContainText('Milk');
});
test('editing a line preserves the cart identity and updates options, notes, allergens and totals', async ({
  page,
}) => {
  await page.goto('/cart');
  await page.getByRole('button', { name: `Edit item: ${rice}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog.getByLabel('Quantity', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect((await writes(page)).filter((r: any) => r.method === 'PATCH')).toHaveLength(0);
  await dialog.getByLabel('Quantity', { exact: true }).fill('3');
  await dialog.getByRole('radio', { name: /With chicken/ }).check();
  await dialog.getByRole('checkbox', { name: /Crunchy topping/ }).check();
  await expect(dialog.getByRole('checkbox', { name: /Extra vegetables/ })).toBeDisabled();
  await dialog.getByLabel('Notes for the kitchen', { exact: true }).fill('No onions');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.guest-cart-line').first()).toContainText('No onions');
  await expect(page.locator('.guest-cart-line').first()).toContainText('Tree nuts');
  await expect(page.locator('.totals-card .total-row')).toContainText('NGN 13,350.00');
  const sent = (await writes(page)).find((r: any) => r.method === 'PATCH');
  expect(sent.path).toBe('/api/v1/cart/items/' + lineId);
  expect(sent.body).toMatchObject({ quantity: 3, notes: 'No onions' });
  expect(sent.body.selectedModifiers).toHaveLength(3);
  expect(
    (await writes(page)).filter((r: any) => r.method === 'POST' && r.path.endsWith('/cart/items')),
  ).toHaveLength(0);
});
test('removal can be cancelled and removing the final line yields a useful empty state', async ({
  page,
}) => {
  await page.goto('/cart');
  await page.getByRole('button', { name: `Remove: ${rice}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await writes(page)).filter((r: any) => r.method === 'DELETE')).toHaveLength(0);
  for (const name of [rice, fish]) {
    await page.getByRole('button', { name: `Remove: ${name}`, exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Remove item', exact: true })
      .click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  }
  await expect(
    page.getByRole('heading', { name: 'Your cart is waiting', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse the menu', exact: true })).toHaveAttribute(
    'href',
    /\/menu/,
  );
  await expect(page.locator('.guest-cart-checkout')).toHaveCount(0);
});
test('uncertain failures require reconciliation and preserve quantities instead of silently retrying', async ({
  page,
}) => {
  await configure(page, { failMutation: true });
  await page.goto('/cart');
  await page.getByRole('button', { name: `Increase ${rice}`, exact: true }).click();
  await expect(page.locator('.guest-cart-error').first()).toContainText('Reload to confirm');
  await expect(
    page.getByRole('button', { name: 'Continue to checkout', exact: true }),
  ).toBeDisabled();
  expect((await writes(page)).filter((r: any) => r.method === 'PATCH')).toHaveLength(1);
  await page
    .locator('.guest-cart-error')
    .getByRole('button', { name: 'Reload cart', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Continue to checkout', exact: true }),
  ).toBeEnabled();
  await expect(page.locator('.totals-card .total-row')).toContainText('NGN 9,150.00');
  await page.route('**/guest-api/cart/items/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ incomplete: true }),
    }),
  );
  await page.getByRole('button', { name: `Increase ${rice}`, exact: true }).click();
  await expect(page.locator('.guest-cart-error')).toContainText(
    'We could not confirm this change.',
  );
  await expect(
    page.getByRole('button', { name: 'Continue to checkout', exact: true }),
  ).toBeDisabled();
});
test('checkout validation surfaces price changes and navigates only after explicit repricing and revalidation', async ({
  page,
}) => {
  await configure(page, {
    validationDelay: 500,
    validation: {
      valid: false,
      errors: [
        { code: 'PRICE_CHANGED', message: 'Item or modifier price has changed', itemId: lineId },
      ],
      requiredAllergenAcknowledgements: [],
    },
  });
  await page.goto('/cart');
  const checkout = page.getByRole('button', { name: 'Continue to checkout', exact: true });
  await checkout.click();
  await expect(
    page.getByRole('button', { name: 'Checking your order…', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.guest-cart-validation')).toBeFocused();
  await expect(page).toHaveURL('/cart');
  await page.getByRole('button', { name: 'Update to current price', exact: true }).click();
  await expect(page.locator('.guest-cart-validation')).toHaveCount(0);
  await checkout.click();
  await expect(page.getByRole('heading', { name: 'Checkout', exact: true })).toBeVisible();
  const sent = await writes(page);
  expect(sent.filter((r: any) => r.path === '/api/v1/cart/validate')).toHaveLength(2);
  expect(sent.filter((r: any) => r.path === '/api/v1/orders')).toHaveLength(0);
});
test('new allergen conflicts require explicit acknowledgement before saving the existing line', async ({
  page,
}) => {
  await configure(page, {
    requiredAck: ['milk'],
    validation: {
      valid: false,
      errors: [
        {
          code: 'ALLERGEN_ACK_REQUIRED',
          message: 'Explicit allergen acknowledgement is required',
          itemId: lineId,
        },
      ],
      requiredAllergenAcknowledgements: [{ itemId: lineId, allergens: ['milk'] }],
    },
  });
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Continue to checkout', exact: true }).click();
  await page.getByRole('button', { name: 'Review item', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('every listed conflict');
  expect((await writes(page)).filter((r: any) => r.method === 'PATCH')).toHaveLength(0);
  await dialog.getByRole('checkbox', { name: /I acknowledge the allergen conflict: Milk/ }).check();
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(
    (await writes(page)).find((r: any) => r.method === 'PATCH').body.allergenAcknowledgements,
  ).toEqual(['peanuts', 'milk']);
  await expect(page.locator('.guest-cart-warning').first()).toContainText('Milk');
});
test('removed option metadata is visible and must be explicitly cleared in the editor', async ({
  page,
}) => {
  await configure(page, { missingGroups: true });
  await page.goto('/cart');
  await expect(page.locator('.guest-cart-modifiers').first()).toContainText('no longer listed');
  await page.getByRole('button', { name: `Edit item: ${rice}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  expect((await writes(page)).filter((r: any) => r.method === 'PATCH')).toHaveLength(0);
  for (let i = 0; i < 2; i++)
    await dialog
      .getByRole('button', { name: /Remove · saved options/ })
      .first()
      .click();
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(
    (await writes(page)).find((r: any) => r.method === 'PATCH').body.selectedModifiers,
  ).toEqual([]);
});
test('Arabic, display currency, hidden sticky actions, legacy metadata and session expiry remain usable', async ({
  page,
}) => {
  await configure(page, {
    rtl: true,
    currency: 'USD',
    legacyCart: true,
    presentation: { stickyBasket: false },
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/cart');
  await expect(page.locator('.guest-cart')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  expect(
    await page.locator('.guest-cart-checkout').evaluate((el) => getComputedStyle(el).position),
  ).toBe('static');
  await expect(page.locator('.currency-disclosure')).toContainText('سيتم الدفع بعملة NGN');
  await expect(page.locator('.totals-card .total-row')).toContainText('4');
  await page.route('**/guest-api/cart/items/**', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'NO_SESSION', message: 'Expired' } }),
    }),
  );
  await page.locator('.quantity-stepper button').last().click();
  await expect(page.locator('.guest-cart-error a')).toHaveAttribute('href', '/');
  await expect(page.locator('.guest-cart-checkout button')).toBeDisabled();
});
