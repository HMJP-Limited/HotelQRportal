import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
const annexId = '66666666-6666-4666-8666-666666666666';
async function fixture(page: Page, assignedCode = false) {
  const source = await adminFixture(page);
  const first = {
    ...source.property,
    mobileCode: assignedCode ? 'HQ-HOTEL' : null,
    reservationUrl: 'https://book.example.test/hotel',
    branding: { primaryColor: '#123456' },
  };
  const annex = {
    ...first,
    id: annexId,
    name: 'Annex Hotel',
    baseCurrency: 'USD',
    locale: 'en',
    timeZone: 'Europe/London',
    reservationUrl: null,
    mobileCode: null,
  };
  const writes: Array<{ id: string; body: Record<string, unknown> }> = [];
  let reads = 0;
  let readFailure = false,
    saveFailure = false,
    holdSave = false;
  let release: (() => void) | undefined;
  await page.route('**/api/v1/superadmin/overview', (route) =>
    route.fulfill({
      json: {
        generatedAt: '2026-11-09T16:00:00Z',
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [first, annex],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.route(/\/api\/v1\/admin\/properties\/[a-f0-9-]+$/, async (route) => {
    const property = route.request().url().endsWith(annexId) ? annex : first;
    if (route.request().method() === 'GET') {
      reads++;
      return route.fulfill(
        readFailure
          ? { status: 503, json: { error: { message: 'Hotel settings are unavailable' } } }
          : { json: property },
      );
    }
    const body = route.request().postDataJSON();
    writes.push({ id: property.id, body });
    if (holdSave)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (saveFailure)
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Unable to save hotel settings' } },
      });
    Object.assign(property, body);
    return route.fulfill({ json: property });
  });
  return {
    first,
    annex,
    reads: () => reads,
    writes,
    failRead: (value: boolean) => {
      readFailure = value;
    },
    failSave: (value: boolean) => {
      saveFailure = value;
    },
    hold: (value: boolean) => {
      holdSave = value;
    },
    release: () => release?.(),
  };
}
const form = (page: Page) => page.locator('.general-settings');
const save = (page: Page) =>
  page.getByRole('button', { name: 'Save general settings', exact: true });

test('five fields are organized with a saved profile and correctly scoped related workspaces', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/general');
  for (const title of [
    'Hotel identity',
    'Regional preferences',
    'Reservations',
    'Related settings',
  ])
    await expect(form(page).getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(form(page).locator('input,select')).toHaveCount(5);
  await expect(page.locator('.general-profile')).toContainText('NGN');
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Open saved booking page' })).toHaveAttribute(
    'href',
    f.first.reservationUrl,
  );
  for (const section of ['settings/brand', 'settings/currencies', 'settings/appearance'])
    await expect(
      page.locator(`.general-related a[href="/${section}?propertyId=${propertyId}"]`),
    ).toHaveCount(1);
  await page
    .getByRole('combobox', { name: 'Selected property', exact: true })
    .selectOption(annexId);
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Annex Hotel');
  await expect(page.locator('.general-profile')).toContainText('USD');
  await page.locator('.general-related a[href^="/settings/currencies?"]').click();
  await expect(page).toHaveURL(/\/settings\/currencies$/);
  await expect(page.getByRole('combobox', { name: 'Selected property', exact: true })).toHaveValue(
    annexId,
  );
  expect(f.writes).toHaveLength(0);
});

test('saving normalizes edited fields, retains unrelated configuration and persists after reload', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('  Modern Hotel  ');
  await page.getByLabel('Mobile hotel code', { exact: true }).fill('new-hotel');
  await page.getByLabel('Guest locale', { exact: true }).selectOption('fr');
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Paris');
  await page
    .getByLabel('PMS reservation URL', { exact: true })
    .fill('https://book.example.test/new');
  await expect(page.locator('.general-profile')).toContainText('Ternopil Test Hotel');
  await save(page).click();
  await expect(page.locator('.general-save-status')).toHaveText('Changes saved.');
  expect(f.writes).toEqual([
    {
      id: propertyId,
      body: {
        name: 'Modern Hotel',
        locale: 'fr',
        timeZone: 'Europe/Paris',
        mobileCode: 'NEW-HOTEL',
        reservationUrl: 'https://book.example.test/new',
      },
    },
  ]);
  expect(f.first.branding).toEqual({ primaryColor: '#123456' });
  expect(f.first.baseCurrency).toBe('NGN');
  await expect(page.locator('.general-profile')).toContainText('Modern Hotel');
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Modern Hotel');
  await expect(page.getByLabel('Time zone', { exact: true })).toHaveValue('Europe/Paris');
  await expect(page.getByLabel('Mobile hotel code', { exact: true })).toHaveValue('NEW-HOTEL');
});

test('a one-field update sends only that field and an optional reservation handoff can be removed', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/general');
  // Another administrator changed a different field after this form loaded.
  f.first.locale = 'fr';
  await page.getByLabel('Property name', { exact: true }).fill('Renamed Hotel');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  expect(f.writes[0].body).toEqual({ name: 'Renamed Hotel' });
  await expect(page.getByLabel('Guest locale', { exact: true })).toHaveValue('fr');
  await expect(page.locator('.general-profile')).toContainText('French');
  await page.getByLabel('PMS reservation URL', { exact: true }).fill('');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  expect(f.writes[1].body).toEqual({ reservationUrl: null });
  await expect(page.getByRole('link', { name: 'Open saved booking page' })).toHaveCount(0);
  await expect(page.locator('.general-profile')).toContainText('Not configured');
});

test('invalid fields are explained and focused without sending a request', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('   ');
  await page.getByLabel('Mobile hotel code', { exact: true }).fill('A!');
  await page.getByLabel('PMS reservation URL', { exact: true }).fill('http://book.example.test');
  await save(page).click();
  await expect(page.locator('.general-validation')).toBeFocused();
  await expect(page.locator('.general-validation')).toContainText('https://');
  await expect(page.locator('[aria-invalid=true]')).toHaveCount(3);
  await page.locator('.general-validation button').first().click();
  await expect(page.getByLabel('Property name', { exact: true })).toBeFocused();
  expect(f.writes).toHaveLength(0);
});

test('an existing mobile code cannot silently disappear while other changes are saved', async ({
  page,
}) => {
  const f = await fixture(page, true);
  await page.goto('/settings/general');
  await page.getByLabel('Mobile hotel code', { exact: true }).fill('');
  await save(page).click();
  await expect(page.locator('.general-validation')).toContainText('replacement code');
  expect(f.writes).toHaveLength(0);
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByLabel('Mobile hotel code', { exact: true })).toHaveValue('HQ-HOTEL');
  await expect(save(page)).toBeDisabled();
});

test('discard and navigation protection reflect the actual draft rather than every change event', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('Unsaved hotel');
  const once = page.waitForEvent('dialog');
  const click = page.locator('.general-related a[href^="/settings/brand?"]').click();
  await (await once).dismiss();
  await click;
  await expect(page).toHaveURL(/\/settings\/general$/);
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Unsaved hotel');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.locator('.general-save-status')).toHaveText('All changes saved');
  await page.locator('.general-related a[href^="/settings/brand?"]').click();
  await expect(page).toHaveURL(/\/settings\/brand$/);
});

test('pending saves block duplicate requests and failures preserve the draft for retry', async ({
  page,
}) => {
  const f = await fixture(page);
  f.hold(true);
  f.failSave(true);
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('Retry Hotel');
  await save(page).click();
  await expect(page.getByLabel('Property name', { exact: true })).toBeDisabled();
  await page.locator('.general-related a[href^="/settings/brand?"]').click();
  await expect(page).toHaveURL(/\/settings\/general$/);
  expect(f.writes).toHaveLength(1);
  f.release();
  await expect(page.locator('.general-save-error')).toContainText('Unable to save');
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Retry Hotel');
  await expect(save(page)).toBeEnabled();
  f.hold(false);
  f.failSave(false);
  await save(page).click();
  await expect(page.locator('.general-save-status')).toHaveText('Changes saved.');
  expect(f.writes).toHaveLength(2);
});

test('loading failures have a usable retry instead of empty editable values', async ({ page }) => {
  const f = await fixture(page);
  f.failRead(true);
  await page.goto('/settings/general');
  await expect(page.getByRole('button', { name: 'Retry loading' })).toBeVisible({ timeout: 20000 });
  await expect(form(page)).toHaveCount(0);
  f.failRead(false);
  await page.getByRole('button', { name: 'Retry loading' }).click();
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue(f.first.name);
});

test('background refresh preserves a draft and a property change uses the new hotel values', async ({
  page,
}) => {
  await page.clock.install();
  const f = await fixture(page);
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('Draft stays');
  f.first.reservationUrl = 'https://book.example.test/server-update';
  const readsBefore = f.reads();
  await page.clock.fastForward(16_000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await expect.poll(() => f.reads()).toBeGreaterThan(readsBefore);
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Draft stays');
  const dialog = page.waitForEvent('dialog');
  const selecting = page
    .getByRole('combobox', { name: 'Selected property', exact: true })
    .selectOption(annexId);
  await (await dialog).accept();
  await selecting;
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue('Annex Hotel');
  await expect(page.getByLabel('PMS reservation URL', { exact: true })).toHaveValue('');
  await expect(save(page)).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test('all sections, controls and save feedback fit phones, tablets, landscape and desktops accessibly', async ({
  page,
}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto('/settings/general');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 1000],
    [1366, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await expect(
      page.getByRole('heading', { name: 'General Settings', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px overflow`,
    ).toBe(true);
    for (const field of ['name', 'mobileCode', 'locale', 'timeZone', 'reservationUrl']) {
      const control = form(page).locator(`[name="${field}"]`);
      await control.focus();
      await expect(control).toBeInViewport();
      await expect
        .poll(
          async () =>
            control.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              const hit = document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              );
              return {
                uncovered: hit === element || (hit !== null && element.contains(hit)),
                hit: hit?.tagName + ' ' + hit?.getAttribute('class'),
                fieldTop: rect.top,
                fieldBottom: rect.bottom,
                headerBottom: document.querySelector('.owner-header')?.getBoundingClientRect()
                  .bottom,
                saveBarTop: document.querySelector('.general-save-area')?.getBoundingClientRect()
                  .top,
              };
            }),
          { message: `${width}px ${field} focus must not be covered by fixed controls` },
        )
        .toMatchObject({ uncovered: true });
    }
    await page.getByLabel('Property name', { exact: true }).fill('Readable Hotel');
    await save(page).scrollIntoViewIfNeeded();
    await expect(save(page)).toBeInViewport();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: `/srv/hotelqr-provisioning/20261109-general-settings/general-${test.info().project.name}-${width}.png`,
      fullPage: width === 1440,
    });
  }
  const results = await new AxeBuilder({ page })
    .include('.general-settings-page')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
});
