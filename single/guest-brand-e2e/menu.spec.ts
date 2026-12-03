import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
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
const origin = 'http://127.0.0.1:3310';
const photo =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#e9d7ab"/><circle cx="320" cy="240" r="160" fill="#fffaf0"/><circle cx="320" cy="240" r="120" fill="#b87338"/><path d="M200 220q120-120 240 0" stroke="#386243" stroke-width="35" fill="none"/></svg>';
async function configure(
  page: import('@playwright/test').Page,
  settings: Record<string, unknown> = {},
) {
  await page.request.post('http://127.0.0.1:3311/fixture/menu', {
    data: { rich: true, ...settings },
  });
}
test.beforeEach(async ({ page, context }) => {
  await page.request.post('http://127.0.0.1:3311/fixture/appearance', { data: {} });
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
test('populated menus and filter drawers fit every active design at seven screen sizes', async ({
  page,
  context,
}) => {
  test.setTimeout(300000);
  for (const design of designs) {
    await context.addCookies([{ name: 'hotelqr-design-preview', value: design, url: origin }]);
    for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
      await page.goto('/menu');
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      await expect(page.locator('.menu-card').first()).toBeVisible();
      await expect(page.locator('.guest-basket-bar')).toBeHidden();
      if (width <= 767) {
        const cards = page.locator('.menu-card');
        const first = await cards.nth(0).boundingBox();
        const second = await cards.nth(1).boundingBox();
        expect(
          first &&
            second &&
            Math.abs(first.y - second.y) < 1 &&
            second.x >= first.x + first.width - 1,
          design,
        ).toBe(true);
        expect((await page.locator('.guest-menu-hero').boundingBox())!.height, design).toBeLessThan(
          160,
        );
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${design} ${width}`,
      ).toBe(true);
      if (
        ['express', 'boutique', 'bistro', 'market', 'spotlight'].includes(design) &&
        [390, 1440].includes(width)
      ) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.guest-menu')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({ path: `/tmp/hotelqr-menu-${design}-${width}.png`, scale: 'css' });
      }
      await page.getByRole('button', { name: /^Filters/ }).click();
      const drawer = page.getByRole('dialog', { name: 'Filters', exact: true });
      await expect(drawer).toBeVisible();
      expect(
        await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        `${design} filter ${width}`,
      ).toBe(true);
      if (design === 'express' && [390, 1440].includes(width)) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.menu-filter-drawer')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({ path: `/tmp/hotelqr-menu-filters-${width}.png`, scale: 'css' });
      }
      await page.keyboard.press('Escape');
      await expect(drawer).not.toBeVisible();
      await expect(page.getByRole('button', { name: /^Filters/ })).toBeFocused();
    }
  }
});
test('search, categories, server filters and saved preference requests work together', async ({
  page,
}) => {
  await page.goto('/menu');
  await page.getByRole('searchbox', { name: 'Search menu', exact: true }).fill('rice');
  await expect(page.locator('.menu-card')).toHaveCount(1);
  await expect(page).toHaveURL(/q=rice/);
  await page.getByRole('button', { name: /^Filters/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Filters', exact: true });
  await drawer.getByRole('checkbox', { name: 'Vegan', exact: true }).check();
  await drawer.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search menu', exact: true })).toHaveValue(
    'rice',
  );
  await expect(page.locator('.menu-card')).toHaveCount(1);
  await expect(page).toHaveURL(/dietary=vegan/);
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(page.locator('.menu-card')).toHaveCount(4);
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Peanuts', exact: true }).check();
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.menu-card')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice', exact: true })).toHaveCount(
    0,
  );
  await expect
    .poll(async () => {
      const requests = await (
        await page.request.get('http://127.0.0.1:3311/fixture/requests')
      ).json();
      return requests.some(
        (r: any) =>
          r.path.endsWith('/preferences') &&
          r.body.allergenExclusions.includes('peanuts') &&
          r.body.dietaryRequirements.includes('vegan'),
      );
    })
    .toBe(true);
  await page.getByRole('link', { name: 'Clear filters: Peanuts', exact: true }).click();
  await expect(page.locator('.menu-card')).toHaveCount(4);
  await page.getByRole('button', { name: 'Drinks', exact: true }).click();
  await expect(page.locator('.menu-card')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search menu', exact: true }).fill('not on this menu');
  await expect(page.locator('.empty-state')).toBeVisible();
  await page.getByRole('link', { name: 'Reset menu', exact: true }).click();
  await expect(page.locator('.menu-card')).toHaveCount(8);
});
test('details retain required customization before adding an item to the basket', async ({
  page,
}) => {
  await page.goto('/menu');
  await page.getByRole('link', { name: 'Smoky jollof rice', exact: true }).click();
  await page.waitForURL('**/menu/item/**');
  await page.getByRole('button', { name: /Add to cart/ }).click();
  await expect(page.locator('.commerce-form').getByRole('alert')).toContainText(
    'Review the highlighted choices',
  );
  await expect(page.locator('.guest-item-field-error')).toContainText('Choose 1');
  let writes = await (await page.request.get('http://127.0.0.1:3311/fixture/requests')).json();
  expect(writes.filter((r: any) => r.path.endsWith('/cart/items'))).toHaveLength(0);
  await page.getByRole('radio', { name: /^Classic/ }).check();
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByLabel('Notes for the kitchen', { exact: true }).fill('No garnish');
  await page.getByRole('button', { name: /Add to cart/ }).click();
  await expect(page.getByRole('heading', { name: 'Cart', exact: true })).toBeVisible();
  writes = await (await page.request.get('http://127.0.0.1:3311/fixture/requests')).json();
  expect(writes.find((r: any) => r.path.endsWith('/cart/items')).body).toMatchObject({
    quantity: 2,
    notes: 'No garnish',
    selectedModifiers: [
      {
        groupId: '50000000-0000-4000-8000-000000000001',
        optionId: '60000000-0000-4000-8000-000000000001',
        qty: 1,
      },
    ],
  });
  await page.getByRole('link', { name: '← Continue browsing', exact: true }).click();
  await expect(page.locator('.guest-basket-bar')).toContainText('(2)');
});
test('hotel services and reservation handoff use only authenticated guest actions', async ({
  page,
  browser,
}) => {
  const anonymous = await browser.newContext();
  const noSession = await anonymous.request.post(origin + '/guest-api/service/requests', {
    data: { type: 'towels', quantity: 2 },
  });
  expect(noSession.status()).toBe(401);
  await anonymous.close();
  expect((await page.request.get(origin + '/guest-api/service/requests')).status()).toBe(404);
  expect(
    (await page.request.post(origin + '/guest-api/admin/properties', { data: {} })).status(),
  ).toBe(404);
  await page.goto('/menu');
  await page.locator('.service-menu-panel > summary').click();
  await page
    .getByRole('combobox', { name: 'What can we help with?', exact: true })
    .selectOption('towels');
  await page.getByLabel('Number of towels', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Send request', exact: true }).click();
  await expect(page.locator('.service-menu-panel').getByRole('status')).toContainText(
    'sent to the hotel team',
  );
  const writes = await (await page.request.get('http://127.0.0.1:3311/fixture/requests')).json();
  expect(writes.find((r: any) => r.path.endsWith('/service/requests'))).toMatchObject({
    method: 'POST',
    session: 'fixture-session',
    body: { type: 'towels', quantity: 3 },
  });
  await page.route('https://booking.fixture.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Hotel booking</h1>' }),
  );
  await page.getByRole('button', { name: 'Book another stay', exact: true }).click();
  await expect(page).toHaveURL('https://booking.fixture.test/stay');
});
test('paused, hidden-feature, currency-error and preference-retry states remain usable', async ({
  page,
}) => {
  await configure(page, {
    paused: true,
    presentation: {
      showSearch: false,
      showServices: false,
      showReservationLink: false,
      stickyBasket: false,
    },
  });
  await page.goto('/menu');
  await expect(page.getByText('Ordering is paused', { exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.locator('.service-menu-panel')).toHaveCount(0);
  await expect(page.locator('.reservation-handoff')).toHaveCount(0);
  expect(
    await page.locator('.guest-basket-bar').evaluate((el) => getComputedStyle(el).position),
  ).toBe('static');
  // Let the first page finish its preference sync before resetting the API fixture.
  // Otherwise its late keepalive request can consume the next page's injected failure.
  await expect
    .poll(async () => {
      const requests = await (
        await page.request.get('http://127.0.0.1:3311/fixture/requests')
      ).json();
      return requests.some((request: { path: string }) =>
        request.path.endsWith('/session/preferences'),
      );
    })
    .toBe(true);
  await page.goto('about:blank');
  await configure(page, { failCurrency: true, failPreferences: true });
  await page.goto('/menu');
  await expect(page.locator('.menu-preference-error')).toBeVisible();
  await page
    .locator('.menu-preference-error')
    .getByRole('button', { name: 'Retry', exact: true })
    .click();
  await expect(page.locator('.menu-preference-error')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Display currency', exact: true }).selectOption('USD');
  await expect(
    page.locator('.menu-select-control').filter({ hasText: 'Currency update unavailable' }),
  ).toBeVisible();
  await page.getByRole('combobox', { name: 'Display currency', exact: true }).selectOption('USD');
  await expect(page.locator('.currency-disclosure')).toBeVisible();
  await expect(page.locator('.menu-card .price-stack').first()).toContainText('1.00');
});
test('Arabic menu and filter drawer fit narrow screens and keep declared allergens visible', async ({
  page,
}) => {
  await configure(page, { rtl: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/menu?lang=ar');
  await expect(page.locator('.guest-menu')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.tag-list--warning').first()).toBeVisible();
  await page.getByRole('button', { name: /^التصفية/ }).click();
  const dialog = page.getByRole('dialog', { name: 'التصفية', exact: true });
  await expect(dialog).toHaveAttribute('dir', 'rtl');
  await expect(dialog.getByRole('checkbox', { name: 'الفول السوداني', exact: true })).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('closing the order panel frees the footer and language changes keep the menu filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/menu');
  const menu = page.locator('.guest-menu-scroll');
  const dock = page.locator('.order-dock');
  await expect(dock).toBeHidden();
  await page.getByRole('button', { name: /^Show order summary/ }).click();
  const openHeight = await menu.evaluate((el) => el.clientHeight);
  await page.getByRole('button', { name: 'Hide order summary' }).click();
  await expect(dock).toBeHidden();
  expect(await menu.evaluate((el) => el.clientHeight)).toBeGreaterThan(openHeight + 40);
  await page.getByRole('button', { name: 'Show order summary' }).click();
  await expect(dock.getByRole('link')).toBeVisible();
  expect((await menu.boundingBox())!.y + (await menu.boundingBox())!.height).toBeLessThanOrEqual(
    (await dock.boundingBox())!.y + 1,
  );
  await page.getByRole('searchbox').fill('rice');
  await page.getByRole('button', { name: /^Language ·/ }).click();
  await page
    .getByRole('dialog', { name: 'Language', exact: true })
    .getByRole('button', { name: 'العربية', exact: true })
    .click();
  await expect(page.locator('.guest-menu')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveURL(/q=rice/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'اللغة · العربية' })).toBeVisible();
});

test('category search and inline quantities stay in sync with a dismissed basket', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/menu');
  const dock = page.locator('.order-dock');
  await expect(dock).toBeHidden();
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Categories' });
  await chooser.getByRole('searchbox').fill('dri');
  await chooser.getByRole('button', { name: /Drinks/ }).click();
  const product = page.locator('.menu-card').filter({ hasText: 'Citrus cooler' }).first();
  await product.getByRole('button', { name: /Add to cart/ }).click();
  await expect(dock).toContainText('(1)');
  await product.getByRole('button', { name: /Increase/ }).click();
  await expect(dock).toContainText('(2)');
  await page.getByRole('button', { name: 'Hide order summary' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show order summary (2)' })).toBeVisible();
  await product.getByRole('button', { name: /Decrease/ }).click();
  await expect(page.getByRole('button', { name: 'Show order summary (1)' })).toBeVisible();
  await product.getByRole('button', { name: /Decrease/ }).click();
  await expect(product.getByRole('button', { name: /Add to cart/ })).toBeVisible();
  await expect(dock).toBeHidden();
});

test('all language switchers change the session language and retain menu search', async ({
  page,
}) => {
  for (const [index, design] of [
    'sheet',
    'dropdown',
    'native',
    'tabs',
    'inline',
    'search',
  ].entries()) {
    await configure(page, { presentation: { languageSwitcher: design } });
    await page.setViewportSize({ width: index % 2 ? 1280 : 320, height: 820 });
    await page.goto('/menu?lang=en&q=rice');
    const picker = page.locator('.hq-language');
    await expect(picker).toHaveAttribute('data-picker', design);
    if (design === 'native') await picker.getByRole('combobox').selectOption('ar');
    else {
      if (design !== 'tabs') await picker.getByRole('button', { name: /^Language ·/ }).click();
      if (design === 'search') await picker.getByRole('searchbox').fill('ar');
      await picker.getByRole('button', { name: 'العربية', exact: true }).click();
    }
    await expect(page.locator('.guest-menu')).toHaveAttribute('dir', 'rtl');
    await expect(page).toHaveURL(/q=rice/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test('extra photos load when browsed and are shared by quick view and item details', async ({
  page,
}) => {
  await configure(page, { gallery: true });
  let extraRequests = 0;
  page.on('request', (req) => {
    if (req.url().includes('second-view.svg')) extraRequests++;
  });
  await page.goto('/menu');
  const card = page.locator('article.menu-card').first();
  await expect(card.getByRole('button', { name: /2 photos/ })).toBeEnabled();
  expect(extraRequests).toBe(0);
  await card.getByRole('button', { name: /2 photos/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Next photo' }).click();
  await expect(dialog.getByAltText('Side of the dish')).toBeVisible();
  expect(extraRequests).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await card.locator('.menu-card__photo-link').click();
  await page.getByRole('button', { name: 'Next photo' }).click();
  await expect(page.getByAltText('Side of the dish')).toBeVisible();
});
