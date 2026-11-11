import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { serviceFixture, id, outletId } from './service-workspaces-fixture.js';
test.setTimeout(60000);
test.use({ timezoneId: 'America/New_York' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
async function ready(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('.ops-summary').first()).toBeVisible({ timeout: 30000 });
}
async function confirm(page: Page) {
  await page
    .getByRole('dialog')
    .last()
    .getByRole('checkbox', { name: 'I have reviewed the details and confirm this action.' })
    .check();
}
async function printReview(page: Page) {
  await page
    .getByRole('checkbox', {
      name: 'I checked the destinations, placement, paper size and approved design.',
    })
    .check();
}
async function fits(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
async function axe(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
}
async function go(page: Page, path: string) {
  if (new URL(page.url()).pathname !== path) {
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
      await menu.click();
    const nav = page.getByRole('navigation', { name: 'Staff navigation' }),
      group = nav.getByRole('button', { name: 'Management', exact: true });
    if ((await group.count()) && (await group.getAttribute('aria-expanded')) === 'false')
      await group.click();
    await nav
      .getByRole('link', {
        name:
          path === '/restaurant'
            ? 'Restaurant setup'
            : path.endsWith('/qr-cards')
              ? 'Print QR Cards'
              : 'Outlet Menus',
        exact: true,
      })
      .click();
  }
  await expect(page.locator('.ops-summary').first()).toBeVisible({ timeout: 30000 });
}

test('menu filters search across products and preserve exact outlet price overrides', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/outlet-menu');
  await expect(page.locator('.ops-summary')).toContainText('2');
  await page.getByLabel('Kitchen station filter').selectOption('bar');
  await expect(page.locator('.menu-product-card')).toHaveCount(1);
  await page.getByLabel('Kitchen station filter').selectOption('all');
  await page.getByLabel('Search menu').fill('SKU-1');
  const card = page.locator('.menu-product-card');
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: 'Edit price & availability' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Price (GBP)').fill('0.29');
  await d.getByLabel('Menu position').fill('3');
  await d.getByLabel('Available to guests').uncheck();
  await d.getByRole('button', { name: 'Save menu item' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    priceMinor: 29,
    sortOrder: 3,
    isAvailable: false,
    availabilityWindows: ['all_day'],
  });
  expect(f.writes.at(-1)?.path).toBe(`/api/v1/admin/outlet-menu/${id(10)}`);
});

test('menu add, failed edits and confirmed removal retain the shared product', async ({ page }) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/outlet-menu');
  await page.getByRole('button', { name: 'Add dish', exact: true }).click();
  let d = page.getByRole('dialog');
  await d.getByRole('combobox', { name: 'Dish', exact: true }).selectOption(id(3));
  await d.getByLabel('Price (GBP)').fill('15.00');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Add to outlet' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Price (GBP)')).toHaveValue('15.00');
  await d.getByRole('button', { name: 'Add to outlet' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    menuItemId: id(3),
    outletId,
    priceMinor: 1500,
    currency: 'GBP',
  });
  const card = page.locator('.menu-product-card').filter({ hasText: 'Garden salad' });
  await card.getByRole('button', { name: 'Remove', exact: true }).click();
  d = page.getByRole('dialog');
  await d.getByRole('button', { name: 'Confirm remove' }).click();
  await expect(d).toHaveCount(0);
  expect(f.state.products).toHaveLength(3);
});

test('promotions validate paired times and date order and convert device timestamps correctly', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/outlet-menu');
  await page
    .locator('.menu-product-card')
    .first()
    .getByRole('button', { name: 'Promotions & recommendations' })
    .click();
  await page.getByRole('button', { name: 'New promotion', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'New promotion', exact: true });
  await d.getByLabel('Promotion name').fill('Happy hour');
  await d.getByLabel('Promo price (GBP)').fill('10.00');
  await d.getByLabel('Daily start').fill('16:00');
  await d.getByRole('button', { name: 'Add promotion', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('together');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Daily end').fill('18:00');
  await d.getByLabel('Starts (device time)').fill('2026-11-12T09:00');
  await d.getByLabel('Ends (device time)').fill('2026-11-13T09:00');
  await d.getByLabel('Mon', { exact: true }).check();
  await d.getByRole('button', { name: 'Add promotion', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    priceMinor: 1000,
    startsAt: '2026-11-12T14:00:00.000Z',
    endsAt: '2026-11-13T14:00:00.000Z',
    dailyStart: '16:00',
    dailyEnd: '18:00',
    daysOfWeek: [1],
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Confirm delete' }).click();
  expect(f.writes.at(-1)?.method).toBe('DELETE');
});

test('recommendations stay in the same outlet and use confirmation for removal', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/outlet-menu');
  await page
    .locator('.menu-product-card')
    .first()
    .getByRole('button', { name: 'Promotions & recommendations' })
    .click();
  const main = page.getByRole('dialog');
  await main.getByRole('button', { name: 'Recommendations', exact: true }).click();
  await main.getByRole('button', { name: 'New recommendation', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'New recommendation', exact: true });
  await d.getByRole('combobox', { name: 'Recommended item', exact: true }).selectOption(id(11));
  await d.getByLabel('Recommendation type').selectOption('upsell');
  await d.getByRole('button', { name: 'Add recommendation' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({ targetOutletMenuItemId: id(11), type: 'upsell' });
  await main.getByRole('button', { name: 'Remove', exact: true }).click();
  expect(f.writes).toHaveLength(1);
  await page.getByRole('dialog').last().getByRole('button', { name: 'Confirm remove' }).click();
  expect(f.writes.at(-1)?.path).toContain('/recommendations/');
});

test('category editors preserve translations and exclude cyclic parent choices', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/restaurant');
  await page
    .locator('#ops-panel-categories .ops-card')
    .filter({ has: page.getByRole('heading', { name: 'Food', exact: true }) })
    .getByRole('button', { name: 'Edit category' })
    .click();
  const d = page.getByRole('dialog');
  await expect(
    d.getByRole('combobox', { name: 'Parent category', exact: true }).getByRole('option'),
  ).toHaveCount(1);
  await d.getByLabel('Category name').fill('Dining');
  await d.getByRole('button', { name: 'Save category', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.nameI18n).toEqual({ en: 'Dining', fr: 'Nourriture' });
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await d.getByLabel('Category name').fill('Drinks');
  await d.getByLabel('Category code').fill('DRINKS');
  await d.getByRole('button', { name: 'Save category', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({ code: 'DRINKS', nameI18n: { en: 'Drinks' } });
});

test('table metadata editing uses valid clearing semantics and retains failed input', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/restaurant');
  await tab(page, 'Table directory').click();
  await page
    .locator('#ops-panel-tables .ops-card')
    .first()
    .getByRole('button', { name: 'Edit table' })
    .click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Table label').fill('Terrace 1');
  await d.getByLabel('Section', { exact: true }).fill('');
  await d.getByLabel('Seats', { exact: true }).fill('6');
  await d.getByLabel('Delivery instructions').fill('');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Save table', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Table label')).toHaveValue('Terrace 1');
  await d.getByRole('button', { name: 'Save table', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    label: 'Terrace 1',
    section: '',
    seats: 6,
    directions: '',
  });
});

test('table grouping reviews eligible members, survives conflicts and requires a reason to split', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/restaurant');
  await tab(page, 'Table groups').click();
  await expect(
    page.locator('.restaurant-table-choice').filter({ hasText: 'T3' }).getByRole('checkbox'),
  ).toBeDisabled();
  for (const text of ['T1', 'T2'])
    await page
      .locator('.restaurant-table-choice')
      .filter({ hasText: text })
      .getByRole('checkbox')
      .check();
  await page.getByRole('button', { name: 'Review 2 selected tables' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Combined table label').fill('Terrace party');
  await expect(d.getByRole('button', { name: 'Confirm table group' })).toBeDisabled();
  await confirm(page);
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Confirm table group' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Combined table label')).toHaveValue('Terrace party');
  await d.getByRole('button', { name: 'Confirm table group' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    outletId,
    label: 'Terrace party',
    tableIds: [id(30), id(31)],
  });
  await page
    .locator('.ops-records>li')
    .filter({ hasText: 'Terrace party' })
    .getByRole('button', { name: 'Split group' })
    .click();
  await d.getByLabel('Reason for splitting').fill('Guest party finished');
  await confirm(page);
  await d.getByRole('button', { name: 'Split group', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toEqual({ reason: 'Guest party finished' });
});

test('table selections do not leak between outlets or become vacancy claims', async ({ page }) => {
  const f = await serviceFixture(page);
  await ready(page, '/restaurant');
  await tab(page, 'Table groups').click();
  await page.locator('.restaurant-table-choice').first().getByRole('checkbox').check();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await expect(page.getByText(/Ungrouped does not mean vacant/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Outlet', exact: true }).selectOption(id(80));
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review 0 selected tables' })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test('managers can read restaurant setup without requesting admin-only property lists', async ({
  page,
}) => {
  const f = await serviceFixture(page, 'manager');
  await ready(page, '/restaurant');
  await expect(page.getByRole('button', { name: 'Add category', exact: true })).toHaveCount(0);
  await tab(page, 'Table groups').click();
  await expect(
    page.locator('.restaurant-table-choice').first().getByRole('checkbox'),
  ).toBeDisabled();
  expect(f.reads.some((p) => p.includes('/admin/properties'))).toBe(false);
  expect(f.writes).toHaveLength(0);
});

test('print workspace exposes only the approved design and exact destination batch selection', async ({
  page,
}) => {
  const f = await serviceFixture(page, 'property_admin');
  await ready(page, '/management/qr-cards');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Use selected design' })).toHaveCount(0);
  await expect(page.locator('.ops-summary')).toContainText('Midnight Brass');
  await page.getByLabel('Destination selection').selectOption('selected');
  await page
    .locator('.qr-target-picker .restaurant-table-choice')
    .filter({ hasText: 'Table T2' })
    .getByRole('checkbox')
    .check();
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByText('1 cards ready')).toBeVisible();
  expect(f.writes.at(-1)?.body).toEqual({
    outletId,
    type: 'table',
    placement: 'table_tent',
    targetIds: [id(31)],
  });
  expect(f.writes.some((w) => w.path.endsWith('/qr-design'))).toBe(false);
});

test('print review and paper choices guard PDF and full-resolution image exports', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeDisabled();
  await page.getByLabel('PDF paper size').selectOption('a6');
  await printReview(page);
  let waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
  expect((await waiting).suggestedFilename()).toBe('hotelqr-cards.pdf');
  expect(f.reads.some((p) => p.includes('/qr/pdf?') && p.includes('paperSize=a6'))).toBe(true);
  await page.getByText('Other print formats · PNG, JPEG and SVG').click();
  waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JPEG images (ZIP)' }).click();
  expect((await waiting).suggestedFilename()).toBe('hotelqr-cards.zip');
  expect(f.reads.some((p) => p.includes('/qr/export?') && p.includes('format=jpeg'))).toBe(true);
  await page.getByLabel('PDF paper size').selectOption('a5');
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeDisabled();
});

test('a newly approved design requires renewed review before any file is downloaded', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await printReview(page);
  f.state.design = 'ivory_editorial';
  f.state.revision++;
  await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
  await expect(page.getByText(/Super Admin changed the approved design/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeDisabled();
  expect(f.reads.some((p) => p.includes('/qr/pdf?'))).toBe(false);
  await expect(page.locator('.ops-summary')).toContainText('Ivory Editorial');
});

test('print scope changes invalidate batches while failed exports retain them for retry', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await printReview(page);
  f.state.downloadFailure = true;
  await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Download unavailable' })).toBeVisible();
  await expect(page.getByText('4 cards ready')).toBeVisible();
  await page.getByLabel('Print placement').selectOption('desk');
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Print choices changed' })).toBeVisible();
});

test('malformed prepared cards never become printable success', async ({ page }) => {
  const f = await serviceFixture(page);
  f.state.malformedBatch = true;
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toHaveCount(0);
});

test('offline and failed reads disable related mutations without hiding unrelated restaurant data', async ({
  page,
  context,
}) => {
  const f = await serviceFixture(page);
  f.state.fail = '/table-merges';
  await ready(page, '/restaurant');
  await tab(page, 'Table groups').click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Table groups could not be loaded' }).first(),
  ).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Review 0 selected tables' })).toBeDisabled();
  await tab(page, 'Menu categories').click();
  await expect(page.getByRole('heading', { name: 'Food', exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Add category', exact: true })).toBeDisabled();
  await context.setOffline(false);
  expect(f.writes).toHaveLength(0);
});

test('QR batch limits require a deliberate subset and generic outlet cards omit target IDs', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  f.state.tables = Array.from({ length: 501 }, (_, i) => ({
    ...f.state.tables[0],
    id: id(1000 + i),
    label: `T${i + 1}`,
  }));
  await ready(page, '/management/qr-cards');
  await expect(page.getByRole('button', { name: 'Prepare print batch' })).toBeDisabled();
  await expect(page.getByText(/Exports support up to 500/)).toBeVisible();
  await page.getByLabel('Destination selection').selectOption('selected');
  await page
    .locator('.qr-target-picker .restaurant-table-choice')
    .first()
    .getByRole('checkbox')
    .check();
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByText('1 cards ready')).toBeVisible();
  expect(f.writes.at(-1)?.body.targetIds).toEqual([id(1000)]);
  await page.getByLabel('Destination type').selectOption('outlet');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByText('1 cards ready')).toBeVisible();
  expect(f.writes.at(-1)?.body).toEqual({ outletId, type: 'outlet', placement: 'table_tent' });
});
test('prepared manifests and print review remain accessible at phone width', async ({ page }) => {
  await serviceFixture(page);
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await page.getByText('Prepared destination list · 4').click();
  await page.getByText('Other print formats · PNG, JPEG and SVG').click();
  await page.setViewportSize({ width: 320, height: 568 });
  await fits(page);
  await axe(page);
  await expect(page.getByRole('list', { name: 'Prepared destinations' })).toBeVisible();
});
test('refreshed group membership invalidates the merge review before any mutation', async ({
  page,
}) => {
  const f = await serviceFixture(page);
  await page.clock.install();
  await ready(page, '/restaurant');
  await tab(page, 'Table groups').click();
  for (const text of ['T1', 'T2'])
    await page
      .locator('.restaurant-table-choice')
      .filter({ hasText: text })
      .getByRole('checkbox')
      .check();
  await page.getByRole('button', { name: 'Review 2 selected tables' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Combined table label').fill('Guest party');
  await confirm(page);
  f.state.merges.push({
    id: id(98),
    label: 'Another service group',
    status: 'active',
    members: [{ tableId: id(30), leftAt: null, table: f.state.tables[0] }],
  });
  await page.clock.fastForward(31000);
  await expect(d.getByRole('alert')).toContainText('selection changed');
  await expect(d.getByRole('button', { name: 'Confirm table group' })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
test('a cancelled print download keeps the batch and never starts a file download', async ({
  page,
}) => {
  await serviceFixture(page);
  let release: () => void = () => {};
  await page.route('**/api/v1/admin/qr/pdf?*', async (route) => {
    await new Promise<void>((r) => (release = r));
    try {
      await route.fulfill({ contentType: 'application/pdf', body: '%PDF-cancelled' });
    } catch {
      /* Request intentionally aborted. */
    }
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  await ready(page, '/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await printReview(page);
  await page.getByRole('button', { name: 'Download print-ready PDF' }).click();
  await page.getByRole('button', { name: 'Cancel download' }).click();
  release();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeEnabled();
  await expect(page.getByText('4 cards ready')).toBeVisible();
  expect(downloads).toBe(0);
});

for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: menus, restaurant setup and print-only QR cards fit all screen sizes`, async ({
    page,
  }) => {
    test.setTimeout(240000);
    const f = await serviceFixture(page);
    f.state.theme = theme.id;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await ready(page, '/management/outlet-menu');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1024, 900],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      for (const path of ['/management/outlet-menu', '/restaurant', '/management/qr-cards']) {
        await go(page, path);
        await fits(page);
        if (path === '/restaurant') {
          for (const name of ['Menu categories', 'Table directory', 'Table groups']) {
            await tab(page, name).click();
            await fits(page);
            if (
              [1440, 320].includes(width) &&
              ['command_desk', 'slate_operations', 'graphite_night'].includes(theme.id)
            )
              await axe(page);
          }
          await tab(page, 'Table directory').click();
          await page
            .locator('#ops-panel-tables .ops-card')
            .first()
            .getByRole('button', { name: 'Edit table' })
            .click();
        } else if (path.endsWith('/outlet-menu')) {
          if ([1440, 320].includes(width)) await axe(page);
          await page
            .locator('.menu-product-card')
            .first()
            .getByRole('button', { name: 'Edit price & availability' })
            .click();
        } else {
          if ([1440, 320].includes(width)) await axe(page);
          await expect(page.getByRole('radio')).toHaveCount(0);
          await expect(page.getByRole('button', { name: 'Prepare print batch' })).toBeEnabled();
        }
        if (await page.getByRole('dialog').count()) {
          await expect(page.getByRole('dialog')).toBeVisible();
          expect(
            await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          ).toBe(true);
          if (width === 320) await axe(page);
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog')).toHaveCount(0);
        }
        if (process.env.SERVICE_SCREENSHOTS && [1440, 390].includes(width)) {
          await page.evaluate(() => {
            document.activeElement instanceof HTMLElement && document.activeElement.blur();
            scrollTo(0, 0);
          });
          await page.screenshot({
            path: `${process.env.SERVICE_SCREENSHOTS}/${theme.id}-${test.info().project.use.browserName ?? 'chromium'}-${path === '/restaurant' ? 'restaurant' : path.endsWith('/outlet-menu') ? 'menu' : 'print'}-${width}.png`,
            fullPage: true,
          });
        }
      }
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
