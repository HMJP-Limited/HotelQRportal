import { checkActionLayout } from './action-layout';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const origin = 'http://127.0.0.1:3310',
  fixture = 'http://127.0.0.1:3311';
const path = '/menu/item/30000000-0000-4000-8000-000000000001';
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
async function configure(
  page: import('@playwright/test').Page,
  settings: Record<string, unknown> = {},
) {
  await page.request.post(fixture + '/fixture/menu', { data: { rich: true, ...settings } });
}
async function writes(page: import('@playwright/test').Page) {
  return (await (await page.request.get(fixture + '/fixture/requests')).json()).filter((x: any) =>
    x.path.endsWith('/cart/items'),
  );
}
test.beforeEach(async ({ page, context }) => {
  await page.request.post(fixture + '/fixture/appearance', { data: {} });
  await configure(page, { complex: true });
  await context.addCookies([{ name: 'sid', value: 'fixture-session', url: origin }]);
  await page.route('**/brand-assets/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: photo }),
  );
  await page.route('https://menu.fixture.test/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: photo }),
  );
  await page.route('**/telemetry/**', (route) => route.fulfill({ status: 204 }));
});
test('item details preserve every design across seven viewports with accessible controls', async ({
  page,
  context,
}) => {
  test.setTimeout(300000);
  for (const design of designs) {
    await context.addCookies([{ name: 'hotelqr-design-preview', value: design, url: origin }]);
    for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      await expect(
        page.getByRole('heading', { name: 'Smoky jollof rice', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.guest-item-header .guest-hotel-logo img')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        design + ' ' + width,
      ).toBe(true);
      if (width === 1440)
        expect(
          await page.locator('.guest-item').evaluate((el) => el.getBoundingClientRect().width),
        ).toBeGreaterThan(1100);
      await checkActionLayout(page, width <= 768);
      const actionPosition = await page
        .locator('.guest-item-action')
        .evaluate((el) => getComputedStyle(el).position);
      expect(actionPosition).toBe('static');
      await page.getByLabel('Quantity', { exact: true }).scrollIntoViewIfNeeded();
      await expect(page.getByLabel('Quantity', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /^Add to cart/ }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: /^Add to cart/ })).toBeVisible();
      if (
        ['express', 'boutique', 'spotlight', 'market', 'bistro'].includes(design) &&
        [390, 1440].includes(width)
      ) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.guest-item')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({
          path: `/tmp/hotelqr-item-${design}-${width}.png`,
          fullPage: true,
          scale: 'css',
        });
      }
    }
  }
});
test('required and optional choices, limit controls and quantity update the submitted configuration', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  await page.getByRole('button', { name: /^Add to cart/ }).click();
  await expect(page.locator('.guest-item-error')).toContainText('highlighted');
  expect(await writes(page)).toHaveLength(0);
  await expect(page.getByRole('group', { name: /Choose your style/ })).toBeFocused();
  await page.getByRole('radio', { name: /With chicken/ }).check();
  await page.getByRole('checkbox', { name: /Creamy sauce/ }).check();
  await page.getByRole('checkbox', { name: /Crunchy topping/ }).check();
  await expect(page.getByRole('checkbox', { name: /Extra vegetables/ })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /Crunchy topping/ })).toHaveAccessibleName(
    /Contains: Tree nuts/,
  );
  await page.getByRole('radio', { name: /Fresh herbs/ }).check();
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Fresh herbs/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
  await expect(page.locator('.guest-item-subtotal')).toContainText('NGN 5,800.00');
  await page.getByLabel('Notes for the kitchen', { exact: false }).fill('Dressing on the side');
  await page.getByRole('button', { name: /^Add to cart/ }).click();
  await expect(page).toHaveURL('/cart');
  const sent = await writes(page);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({
    quantity: 2,
    notes: 'Dressing on the side',
    allergenAcknowledgements: [],
  });
  expect(sent[0].body.selectedModifiers).toHaveLength(3);
});
test('invalid quantities cannot submit and number controls respect both bounds', async ({
  page,
}) => {
  await configure(page, { detail: { modifierGroups: [] } });
  await page.goto(path);
  const quantity = page.getByLabel('Quantity', { exact: true }),
    add = page.getByRole('button', { name: /^Add to cart/ });
  for (const value of ['', '0', '100', '1.5']) {
    await quantity.fill(value);
    await add.click();
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.guest-item-field-error')).toContainText('whole quantity');
  }
  expect(await writes(page)).toHaveLength(0);
  await quantity.fill('1');
  await expect(page.getByRole('button', { name: 'Decrease quantity', exact: true })).toBeDisabled();
  await quantity.fill('99');
  await expect(page.getByRole('button', { name: 'Increase quantity', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Decrease quantity', exact: true }).click();
  await expect(quantity).toHaveValue('98');
  await quantity.fill('3');
  await expect(page.locator('.guest-item-subtotal')).toContainText('NGN 6,000.00');
});
test('allergen conflicts require every acknowledgement and failures preserve choices for retry', async ({
  page,
}) => {
  await configure(page, { complex: true, conflicts: ['peanuts', 'milk'], cartFailure: true });
  await page.goto(path);
  await page.getByRole('radio', { name: /Classic/ }).check();
  await page.getByRole('checkbox', { name: /Creamy sauce/ }).check();
  await page.getByLabel('Notes for the kitchen', { exact: false }).fill('No garnish');
  const add = page.getByRole('button', { name: /^Add to cart/ });
  await add.click();
  await expect(page.locator('.guest-item-error')).toContainText('kitchen connection');
  await expect(page.getByRole('radio', { name: /Classic/ })).toBeChecked();
  await expect(page.getByLabel('Notes for the kitchen', { exact: false })).toHaveValue(
    'No garnish',
  );
  await add.click();
  const acknowledgement = page.getByRole('group', {
    name: 'Allergen safety acknowledgement',
    exact: true,
  });
  await expect(acknowledgement).toBeVisible();
  await expect(acknowledgement).toBeFocused();
  await acknowledgement.getByRole('checkbox', { name: /Peanuts/ }).check();
  await add.click();
  expect(await writes(page)).toHaveLength(2);
  await expect(page.locator('.guest-item-error')).toContainText('every allergen');
  await acknowledgement.getByRole('checkbox', { name: /Milk/ }).check();
  await add.click();
  await expect(page).toHaveURL('/cart');
  expect((await writes(page)).at(-1).body.allergenAcknowledgements).toEqual(['peanuts', 'milk']);
});
test('one pending add action cannot submit twice and unavailable dishes stay blocked', async ({
  page,
}) => {
  await configure(page, { cartDelay: 600, detail: { modifierGroups: [] } });
  await page.goto(path);
  const add = page.getByRole('button', { name: /^Add to cart/ });
  await add.click();
  await expect(page.getByRole('button', { name: 'Adding…', exact: true })).toBeDisabled();
  await page.locator('.guest-item-form').evaluate((form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await expect(page).toHaveURL('/cart');
  expect(await writes(page)).toHaveLength(1);
  await configure(page, {
    detail: { available: false, is86d: true, imageUrl: null, modifierGroups: [] },
  });
  await page.goto(path);
  await expect(
    page.getByRole('button', { name: 'Currently unavailable', exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel('Quantity', { exact: true })).toBeDisabled();
  await expect(page.locator('.item-hero')).toHaveAttribute('role', 'img');
  expect(await writes(page)).toHaveLength(0);
});
test('Arabic details, missing photos and long recommendations fit small screens', async ({
  page,
}) => {
  await configure(page, {
    rtl: true,
    complex: true,
    detail: {
      imageUrl: null,
      recommendations: [
        {
          type: 'cross_sell',
          item: {
            id: '30000000-0000-4000-8000-000000000004',
            name: 'مشروب طازج مع وصف طويل لاختبار العرض على الشاشات الصغيرة',
            priceMinor: '80000',
            regularPriceMinor: '80000',
            currency: 'NGN',
            imageUrl: null,
          },
        },
      ],
    },
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(path + '?lang=ar');
  await expect(page.locator('.guest-item')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.guest-item-allergens')).toContainText('الفول السوداني');
  await expect(page.getByLabel('الكمية', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await expect(page.getByRole('button', { name: /أضف إلى السلة/ })).toBeEnabled();
  await expect(page.locator('.guest-item-recommendations a')).toHaveAttribute('href', /lang=ar/);
});

test('sticky preference, image fit and expired-session recovery preserve the hotel configuration', async ({
  page,
}) => {
  await configure(page, {
    presentation: { stickyBasket: false, imageFit: 'contain' },
    detail: { modifierGroups: [] },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  await expect(page.locator('.guest-item')).toHaveAttribute('data-sticky-action', 'false');
  expect(
    await page.locator('.guest-item-action').evaluate((el) => getComputedStyle(el).position),
  ).toBe('static');
  expect(
    await page.locator('.item-hero img').evaluate((el) => getComputedStyle(el).objectFit),
  ).toBe('contain');
  await page.route('**/guest-api/cart/items', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'NO_SESSION', message: 'Expired' } }),
    }),
  );
  await page.getByRole('button', { name: /^Add to cart/ }).click();
  await expect(page.locator('.guest-item-error')).toContainText('session has expired');
  await expect(page.locator('.guest-item-error a')).toHaveAttribute('href', '/');
  await expect(page.getByRole('button', { name: /^Add to cart/ })).toBeDisabled();
});
