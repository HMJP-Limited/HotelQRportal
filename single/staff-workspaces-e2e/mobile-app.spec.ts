import { test, expect } from '@playwright/test';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, propertyId, outletId } from './fixtures.js';
test('unified staff mobile scans a destination and preserves a draft across navigation', async ({
  page,
}, info) => {
  await fixture(page, 'waiter');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: navigator.userAgent + ' HotelQRStaff/1.0.0',
    });
    Object.assign(window, {
      ReactNativeWebView: {
        postMessage: (input: string) => {
          const { type } = JSON.parse(input);
          const detail =
            type === 'scan'
              ? { type: 'card', token: 'signed-fixture' }
              : { type: 'device', version: '1.0.0', platform: 'android', lock: false };
          window.dispatchEvent(new CustomEvent('hotelqr:native', { detail }));
        },
      },
    });
  });
  await page.route('**/api/v1/staff/mobile/session', (route) =>
    route.fulfill({ json: { notifications: false } }),
  );
  await page.route('**/api/v1/staff/mobile/destination', (route) => {
    expect(route.request().postDataJSON().qrToken).toBe('signed-fixture');
    return route.fulfill({ json: { outletId, destination: 'table/4' } });
  });
  let theme = 'courtyard';
  await page.route('**/api/v1/staff/appearance', (route) => route.fulfill({ json: { theme } }));
  await page.route('**/api/v1/auth/sso/status', (route) =>
    route.fulfill({ json: { enabled: false, hotelName: 'Ternopil Dew Hotel & Suite' } }),
  );
  const products = [
    ['Jollof rice', 'Mains', 'jollof', 150000],
    ['Chicken wrap', 'Sandwiches', '052', 400000],
    ['Chicken salad', 'Salads', '040', 350000],
    ['Seafood pasta', 'Mains', '086', 650000],
    ['Chilled zobo', 'Drinks', 'PERF-ZOBO', 120000],
    ['Chicken sandwich', 'Sandwiches', '048', 300000],
    ['Vegetable salad', 'Salads', '041', 250000],
    ['Vegetable spaghetti', 'Mains', '088', 350000],
    ['Bottled water', 'Drinks', 'missing', 100000],
  ] as const;
  await page.route('**/fixture-photo/*', (route) => {
    const photo = route.request().url().split('/').pop()!;
    if (photo === 'missing') return route.abort();
    return route.fulfill({
      path:
        photo === 'jollof'
          ? 'e2e/fixtures/guest-designs/jollof.jpg'
          : 'config/hotel/product-images/' +
            (photo.startsWith('PERF') ? photo : 'TDH-BLUE-' + photo) +
            '.webp',
    });
  });
  const base = '**/api/v1/staff/assisted-orders/';
  await page.route(base + 'pending-cards', (r) => r.fulfill({ json: [] }));
  await page.route(base + 'outlets', (r) =>
    r.fulfill({
      json: [
        {
          id: outletId,
          propertyId,
          name: 'Restaurant',
          property: 'Ternopil Dew Hotel & Suite',
          open: true,
        },
        {
          id: 'bar',
          propertyId,
          name: 'Outside Pool Bar',
          property: 'Ternopil Dew Hotel & Suite',
          open: true,
        },
        {
          id: 'rooms',
          propertyId,
          name: 'Rooms',
          property: 'Ternopil Dew Hotel & Suite',
          open: true,
        },
        {
          id: 'other',
          propertyId,
          name: 'Palm Court',
          property: 'Ternopil Dew Hotel & Suite',
          open: true,
        },
      ],
    }),
  );
  await page.route(base + 'outlets/' + outletId + '*', (r) =>
    r.fulfill({
      json: {
        paused: false,
        currency: 'NGN',
        checkoutMethods: ['cash_on_delivery'],
        rooms: [],
        tables: [{ id: '4', label: '04' }],
        items: products.map(([name, category, photo, price], i) => ({
          category: { id: category, name: category },
          imageUrl: '/fixture-photo/' + photo,
          name,
          id: 'product' + i,
          priceMinor: String(price),
          allergenTags: [],
          modifierGroups: [],
        })),
      },
    }),
  );
  await page.route(base + 'outlets/bar*', (r) =>
    r.fulfill({ json: { currency: 'NGN', tables: [], rooms: [], items: [] } }),
  );
  await page.route('**/outlets/*/checks', (r) => r.fulfill({ json: [] }));
  await page.route(base + 'review', (r) => {
    const draft = r.request().postDataJSON();
    expect(draft.destination).toEqual({ kind: 'table', id: '4' });
    expect(draft.items[0].quantity).toBe(2);
    return r.fulfill({
      json: {
        currency: 'NGN',
        itemsSubtotal: '300000',
        serviceCharge: '30000',
        ofWhichVat: '0',
        total: '330000',
      },
    });
  });
  await page.goto('/assisted-orders');
  const dock = page.getByRole('navigation', { name: 'Quick access' });
  await expect(dock).toBeVisible();
  await expect(dock.getByText('Till')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Scan a table or room' })).toBeEnabled();
  await capture('-start');
  await page.getByRole('button', { name: 'Scan a table or room' }).click();
  const destination = page.getByRole('button', { name: /Restaurant · Table 04/ });
  await expect(destination).toBeVisible();
  await destination.click();
  await expect(page.getByRole('combobox', { name: 'Destination', exact: true })).toHaveValue(
    'table/4',
  );
  await destination.click();
  const desktop = info.project.name === 'desktop';
  for (const width of desktop ? [768, 1024] : [320, 390]) {
    await page.setViewportSize({ width, height: desktop ? 768 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expect(page.locator('.staff-sidebar')).toBeHidden();
    expect(
      await dock.locator('a,button').evaluateAll((nodes) =>
        nodes.every((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.width >= 44 &&
            r.height >= 44 &&
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.bottom <= innerHeight &&
            el.scrollWidth <= el.clientWidth + 1
          );
        }),
      ),
    ).toBe(true);
  }
  async function capture(suffix: string) {
    if (!process.env.MOBILE_EVIDENCE) return;
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.querySelectorAll<HTMLImageElement>('.mobile-photo img')]
          .filter(
            (img) => img.getClientRects().length && img.getBoundingClientRect().top < innerHeight,
          )
          .map((img) => img.decode().catch(() => {})),
      );
    });
    await page.screenshot({
      path: process.env.MOBILE_EVIDENCE + '/' + info.project.name + suffix + '.png',
      scale: 'css',
      animations: 'disabled',
    });
  }
  for (const design of [...STAFF_PORTAL_THEMES, { id: 'courtyard' }]) {
    theme = design.id;
    await page.evaluate(() =>
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'hotelqr.staff.appearance.fixture-owner' }),
      ),
    );
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme);
    await expect(page.locator('h1')).toHaveCSS('font-family', /Oxanium|Inter Variable/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (theme === 'graphite_night') await capture('-dark');
  }
  await capture('');
  await page.getByRole('button', { name: 'Drinks', exact: true }).click();
  await expect(page.locator('.mobile-product')).toHaveCount(2);
  await page.getByRole('searchbox').fill('water');
  await expect(page.locator('.mobile-product')).toHaveCount(1);
  await expect(page.locator('.mobile-product .mobile-photo svg')).toBeVisible();
  await page.getByRole('searchbox').clear();
  await page.getByRole('button', { name: 'All items', exact: true }).click();
  await page.getByRole('button', { name: /Jollof rice/ }).click();
  await page.getByRole('button', { name: 'Increase quantity' }).click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('2');
  await capture('-item');
  await page.getByRole('button', { name: /Add to order/ }).click();
  const badge = dock.locator('.mobile-dock-icon b');
  await expect(badge).toHaveText('2');
  await capture('-cart');
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  const lastAction = desktop
    ? page.locator('.mobile-product').last()
    : page
        .getByRole('group', { name: 'Order details' })
        .getByRole('button', { name: /View order/ });
  await expect
    .poll(async () =>
      lastAction.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          document.querySelector('.mobile-dock-bar')!.getBoundingClientRect().top,
      ),
    )
    .toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await dock.getByRole('link', { name: 'Tables' }).click();
  await expect(dock.locator('[aria-current]')).toHaveText('Tables');
  await expect(page.getByLabel('Service outlet')).toBeEnabled();
  await page.getByLabel('Service outlet').selectOption('bar');
  await expect(page.getByLabel('Service outlet')).toHaveValue('bar');
  await expect(badge).toHaveText('2');
  await capture('-tables');
  await dock.getByRole('link', { name: 'Order' }).click();
  await expect(dock.locator('[aria-current]')).toHaveAccessibleName('Order');
  await expect(destination).toBeVisible();
  await expect(badge).toHaveText('2');
  if (!desktop) {
    await page
      .locator('.staff-page__header')
      .getByRole('button', { name: 'View order (2)', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Review order' })).toBeInViewport();
    await capture('-summary');
    await page.getByRole('button', { name: 'Back to menu' }).click();
  }
  await page.reload();
  if (!desktop)
    await page
      .getByRole('group', { name: 'Order details' })
      .getByRole('button', { name: /View order/ })
      .click();
  await expect(page.getByText('2 × Jollof rice')).toBeVisible();
  await dock.getByText('Switch').click();
  const dialog = page.getByRole('dialog', { name: 'Workspaces' });
  await expect(dialog.getByRole('button', { name: /Device lock/ })).toBeVisible();
  await expect(dialog.getByText('Cashier & payments')).toHaveCount(0);
  await capture('-switch');
  const previousTabs = await dock.locator('a').allTextContents();
  await dialog.getByLabel('Open after sign-in').selectOption('/runner');
  await dialog.getByRole('button', { name: 'Close workspaces' }).click();
  expect(await dock.locator('a').allTextContents()).toEqual(previousTabs);
  await page.getByRole('button', { name: 'Review order' }).click();
  await expect(page.getByText('Total due')).toBeVisible();
  await capture('-review');
  const ids: string[] = [];
  await page.route('**/api/v1/staff/assisted-orders', (r) => {
    const draft = r.request().postDataJSON();
    ids.push(draft.requestId);
    expect(draft.expectedTotalMinor).toBe(330000);
    if (ids.length === 1) return r.abort();
    return r.fulfill({
      json: {
        id: 'ticket',
        number: '0042',
        placedBy: 'Service team',
        paymentMethod: 'cash_on_delivery',
        status: 'placed',
        currency: 'NGN',
        totalMinor: 330000,
      },
    });
  });
  await page.getByRole('button', { name: 'Place order', exact: true }).click();
  await page.getByRole('button', { name: 'Retry same order' }).click();
  await expect(page.getByText('Order 0042 placed')).toBeVisible();
  await expect(badge).toHaveCount(0);
  expect(ids[0]).toBeTruthy();
  expect(ids[0]).toBe(ids[1]);
});

test('kitchen reconnect isolates staff accounts and retains concurrent additions', async ({
  page,
}) => {
  await fixture(page, 'kitchen');
  const key = 'hotelqr.kds.offline-actions.v1.';
  await page.addInitScript((key) => {
    Object.defineProperty(navigator, 'userAgent', {
      value: navigator.userAgent + ' HotelQRStaff/1.0.0',
    });
    Object.assign(window, { ReactNativeWebView: { postMessage: () => undefined } });
    for (const id of ['fixture-owner', 'another']) {
      localStorage.setItem(
        key + id,
        JSON.stringify([
          { id, path: '/api/v1/staff/test/' + id, method: 'POST', queuedAt: '2026-01-01' },
        ]),
      );
    }
  }, key);
  const actions: string[] = [];
  await page.route('**/api/v1/staff/test/*', async (r) => {
    actions.push(r.request().url().split('/').pop()!);
    await page.evaluate((key) => {
      const queue = JSON.parse(localStorage.getItem(key)!);
      queue.push({ ...queue[0], id: 'queued-while-replaying' });
      localStorage.setItem(key, JSON.stringify(queue));
    }, key + 'fixture-owner');
    return r.fulfill({ json: {} });
  });
  await page.route('**/api/v1/staff/outlet/*/kds', (r) => r.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page).toHaveURL(/\/kds$/);
  await expect
    .poll(() =>
      page.evaluate(
        (k) => JSON.parse(localStorage.getItem(k)!).map((a: { id: string }) => a.id),
        key + 'fixture-owner',
      ),
    )
    .toEqual(['queued-while-replaying']);
  expect(actions).toEqual(['fixture-owner']);
  expect(await page.evaluate((k) => localStorage.getItem(k), key + 'another')).toContain('another');
});

test('Switch identifies an unpinned workspace and preserves the manager shortcuts', async ({
  page,
}) => {
  await fixture(page, 'manager');
  await page.route('**/api/v1/staff/assisted-orders/outlets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/staff/assisted-orders/pending-cards', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/reports/my?**', (r) =>
    r.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route('**/api/v1/reports/inbox', (r) =>
    r.fulfill({ json: { recipients: [], items: [] } }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: navigator.userAgent + ' HotelQRStaff/1.0.0',
    });
    Object.assign(window, { ReactNativeWebView: { postMessage: () => undefined } });
  });
  const now = new Date().toISOString();
  await page.route('**/api/v1/staff/hotel-operations/**', (route) =>
    route.fulfill({
      json: {
        label: 'Operating shift',
        hotel: { name: 'Test Hotel', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
        now,
        today: now.slice(0, 10),
        day: now.slice(0, 10),
        start: now,
        end: now,
        rights: ['coordinate'],
        queue: [],
        limits: [],
        people: [],
        rooms: [],
        breakfast: [],
        stock: [],
        terminals: [],
      },
    }),
  );
  await page.goto('/assisted-orders');
  await expect(page).toHaveURL('/hotel-operations?propertyId=' + propertyId);
  await expect(page.getByRole('button', { name: 'Place an order' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Hotel Operations Dashboard' })).toBeVisible();
  const menu = page.getByRole('button', { name: 'Open menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole('button', { name: 'Hotel operations', exact: true })).toBeVisible();
});

test('Switch opens unpinned reports and preserves the administrator shortcuts', async ({
  page,
}) => {
  await fixture(page, 'property_admin');

  await page.route('**/api/v1/staff/assisted-orders/outlets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/staff/assisted-orders/pending-cards', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/reports/my?**', (r) =>
    r.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route('**/api/v1/reports/inbox', (r) =>
    r.fulfill({ json: { recipients: [], items: [] } }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: navigator.userAgent + ' HotelQRStaff/1.0.0',
    });
    Object.assign(window, { ReactNativeWebView: { postMessage: () => undefined } });
  });
  await page.goto('/');
  const dock = page.getByRole('navigation', { name: 'Quick access' });
  const more = dock.getByRole('button', { name: 'Switch' });
  await expect(dock.locator('[aria-current]')).toHaveAccessibleName('Home');
  const first = dock.getByRole('link').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-current', /page|true/);
  const tabs = await dock.locator('a').allTextContents();
  await more.click();
  const sheet = page.getByRole('dialog', { name: 'Workspaces' });
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await sheet.getByRole('button', { name: 'My Reports' }).click();
  await expect(page).toHaveURL(/\/reports/);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(dock.locator('[aria-current]')).toHaveAccessibleName('Switch');
  expect(await dock.locator('a').allTextContents()).toEqual(tabs);
  await first.click();
  await expect(first).toHaveAttribute('aria-current', /page|true/);
});
