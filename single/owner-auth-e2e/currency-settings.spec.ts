import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
const annexId = '66666666-6666-4666-8666-666666666666';
async function fixture(page: Page, empty = false) {
  const source = await adminFixture(page);
  const first = {
    ...source.property,
    currencyDisplay: empty
      ? null
      : {
          rates: { USD: '0.00065', EUR: '0.0006' } as Record<string, string>,
          updatedAt: '2026-11-09T15:15:00.000Z',
        },
  };
  const annex = {
    ...first,
    id: annexId,
    name: 'Annex Hotel',
    baseCurrency: 'USD',
    timeZone: 'Europe/London',
    currencyDisplay: {
      rates: { NGN: '1500' } as Record<string, string>,
      updatedAt: '2026-11-09T15:15:00.000Z',
    },
  };
  const attempts: Array<{ id: string; method: string; body: { rates: Record<string, string> } }> =
    [];
  let reads = 0,
    readFailure = false,
    saveFailure = false,
    holdSave = false,
    holdRead = false;
  let release: (() => void) | undefined;
  await page.route('**/api/v1/superadmin/overview', (route) =>
    route.fulfill({
      json: {
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [first, annex],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.route(
    /\/api\/v1\/admin\/properties\/[a-f0-9-]+(?:\/currency-display)?$/,
    async (route) => {
      const record = route.request().url().includes(annexId) ? annex : first;
      if (route.request().method() === 'GET') {
        reads++;
        if (holdRead)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return route.fulfill(
          readFailure
            ? { status: 503, json: { error: { message: 'Currency settings unavailable' } } }
            : { json: record },
        );
      }
      const body = route.request().postDataJSON();
      attempts.push({ id: record.id, method: route.request().method(), body });
      if (holdSave)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      if (saveFailure)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unable to save currencies' } },
        });
      record.currencyDisplay = { rates: body.rates, updatedAt: '2026-11-10T12:00:00.000Z' };
      return route.fulfill({ json: record });
    },
  );
  return {
    first,
    annex,
    attempts,
    reads: () => reads,
    failRead: (value: boolean) => {
      readFailure = value;
    },
    failSave: (value: boolean) => {
      saveFailure = value;
    },
    hold: (value: boolean) => {
      holdSave = value;
    },
    holdRead: (value: boolean) => {
      holdRead = value;
    },
    release: () => release?.(),
  };
}
const save = (page: Page) =>
  page.getByRole('button', { name: 'Save currency settings', exact: true });
const rate = (page: Page, code = 'USD', base = 'NGN') =>
  page.getByLabel(`1 ${base} in ${code}`, { exact: true });
const toggle = (page: Page, code: string) =>
  page.getByRole('switch', { name: `Enable ${code}`, exact: true });
const status = (page: Page) => page.locator('.currency-save-status');
async function navigateToConfiguration(page: Page) {
  if (await page.evaluate(() => matchMedia('(max-width:1000px)').matches))
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('.owner-sidebar a[href="/configuration"]').click();
  const menu = page.getByRole('dialog', { name: 'QR Admin menu' });
  if (await menu.isVisible())
    await menu.getByRole('button', { name: 'Close menu', exact: true }).click();
}
const refresh = async (page: Page) => {
  await page.clock.fastForward(16000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
};

test('settlement, saved overview and all supported currencies are organized with honest pricing guidance', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await expect(page.getByRole('heading', { name: 'Currency Settings', exact: true })).toBeVisible();
  await expect(page.locator('.currency-settlement')).toContainText('NGN');
  await expect(page.locator('.currency-summary-stat').first()).toContainText('3 / 7');
  await expect(page.locator('.currency-updated')).toContainText('9 Nov 2026, 16:15');
  await expect(page.getByRole('switch')).toHaveCount(6);
  await expect(page.getByRole('switch', { name: 'Enable NGN' })).toHaveCount(0);
  await expect(toggle(page, 'USD')).toBeChecked();
  await expect(toggle(page, 'GBP')).not.toBeChecked();
  await expect(page.locator('.currency-guidance')).toContainText('Set menu prices in NGN');
  await expect(save(page)).toBeDisabled();
  await page.getByRole('button', { name: 'How currencies work', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'How currencies work' });
  await expect(dialog.locator('section')).toHaveCount(4);
  await expect(dialog).toContainText('no automatic exchange-rate feed');
  await expect(dialog).toContainText('0.00065');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'How currencies work', exact: true }),
  ).toBeFocused();
  expect(f.attempts).toHaveLength(0);
});

test('activation, rates, changes review and deactivation persist without modifying settlement or branding', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await toggle(page, 'GBP').check();
  await rate(page, 'GBP').fill(' 0.0005 ');
  await rate(page).fill('0.0007');
  await toggle(page, 'EUR').uncheck();
  await expect(
    page.getByRole('heading', { name: 'Euro', exact: true }).locator('..'),
  ).toContainText('Deactivates after saving');
  await page.locator('.currency-change-list summary').click();
  await expect(page.locator('.currency-change-list')).toContainText('Review 3 currency changes');
  await expect(page.locator('.currency-change-list')).toContainText('Deactivate guest display');
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(f.attempts).toEqual([
    { id: propertyId, method: 'PUT', body: { rates: { USD: '0.0007', GBP: '0.0005' } } },
  ]);
  expect(f.first.baseCurrency).toBe('NGN');
  expect(f.first.branding).toBeNull();
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expect(rate(page)).toHaveValue('0.0007');
  await expect(toggle(page, 'EUR')).not.toBeChecked();
  await expect(rate(page, 'GBP')).toHaveValue('0.0005');
});

test('all additional currencies can be activated and safely removed leaving base currency available', async ({
  page,
}) => {
  const f = await fixture(page, true);
  await page.goto('/settings/currencies');
  await expect(page.locator('.currency-updated')).toContainText('No manual rates saved');
  await expect(page.locator('.currency-preview-empty')).toBeVisible();
  const codes = ['USD', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR'];
  for (const code of codes) {
    await toggle(page, code).check();
    await rate(page, code).fill('0.00000001');
  }
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(Object.keys(f.attempts[0].body.rates)).toHaveLength(6);
  await expect(page.locator('.currency-summary-stat').first()).toContainText('7 / 7');
  for (const code of codes) await toggle(page, code).uncheck();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  expect(f.attempts[1].body).toEqual({ rates: {} });
  await expect(page.locator('.currency-settlement')).toContainText('Always active');
  await page.reload();
  await expect(page.locator('.currency-summary-stat').first()).toContainText('1 / 7');
});

test('invalid, missing and excessive precision rates are explained and focused before sending any request', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  for (const invalid of ['', '0', '-1', '1e-3', '1,000', '0.000000001', 'Infinity']) {
    await rate(page).fill(invalid);
    await save(page).click();
    await expect(page.locator('.currency-error')).toBeFocused();
    await expect(rate(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-currency=USD]')).toHaveText('Enter a valid rate');
    await page.locator('.currency-error button').first().click();
    await expect(rate(page)).toBeFocused();
  }
  expect(f.attempts).toHaveLength(0);
  await rate(page).fill('0.00065');
  await expect(save(page)).toBeDisabled();
});

test('conversion examples use draft rates, round consistently and never mark configuration dirty', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await expect(page.locator('[data-currency=USD]')).toHaveText('USD 6.50');
  await page.getByLabel('Example amount in NGN', { exact: true }).fill('123.45');
  await expect(page.locator('[data-currency=USD]')).toHaveText('USD 0.08');
  await expect(save(page)).toBeDisabled();
  await rate(page).fill('0.001');
  await expect(page.locator('[data-currency=USD]')).toHaveText('USD 0.12');
  await page.getByLabel('Example amount in NGN', { exact: true }).fill('-1');
  await expect(page.getByLabel('Example amount in NGN', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(page.locator('[data-currency=USD]')).toHaveText('Enter a valid rate');
  expect(f.attempts).toHaveLength(0);
});

test('toggles remember draft rates, discard uses saved values and navigation protection reflects actual edits', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/currencies');
  await toggle(page, 'USD').uncheck();
  await toggle(page, 'USD').check();
  await expect(rate(page)).toHaveValue('0.00065');
  await expect(save(page)).toBeDisabled();
  await rate(page).fill('0.0008');
  const dialog = page.waitForEvent('dialog');
  const navigating = navigateToConfiguration(page);
  await (await dialog).dismiss();
  await navigating;
  await expect(page).toHaveURL(/\/settings\/currencies$/);
  await expect(rate(page)).toHaveValue('0.0008');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(rate(page)).toHaveValue('0.00065');
  await expect(status(page)).toHaveText('All changes saved');
  await navigateToConfiguration(page);
  await expect(page).toHaveURL(/\/configuration$/);
});

test('pending saves disable fields and navigation; failed saves retain values and can retry', async ({
  page,
}) => {
  const f = await fixture(page);
  f.hold(true);
  f.failSave(true);
  await page.goto('/settings/currencies');
  await rate(page).fill('0.0009');
  await save(page).click();
  await expect.poll(() => f.attempts.length).toBe(1);
  await expect(rate(page)).toBeDisabled();
  await expect(toggle(page, 'GBP')).toBeDisabled();
  await navigateToConfiguration(page);
  await expect(page).toHaveURL(/\/settings\/currencies$/);
  f.release();
  await expect(page.locator('.currency-save-error')).toContainText('Unable to save currencies');
  await expect(rate(page)).toHaveValue('0.0009');
  await expect(save(page)).toBeEnabled();
  f.hold(false);
  f.failSave(false);
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(f.attempts).toHaveLength(2);
});

test('a failed pre-save read preserves the draft and no update is sent without current saved rates', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await rate(page).fill('0.0009');
  f.failRead(true);
  await save(page).click();
  await expect(page.locator('.currency-save-error')).toContainText('Currency settings unavailable');
  expect(f.attempts).toHaveLength(0);
  await expect(rate(page)).toHaveValue('0.0009');
  f.failRead(false);
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
});

test('the pre-save read is guarded against navigation and duplicate submissions', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await rate(page).fill('0.0009');
  f.holdRead(true);
  const previous = f.reads();
  await save(page).click();
  await expect.poll(() => f.reads()).toBeGreaterThan(previous);
  await expect(rate(page)).toBeDisabled();
  const count = f.reads();
  await page
    .locator('form[aria-label="Currency settings"]')
    .evaluate((form) =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
  expect(f.reads()).toBe(count);
  // The workspace's dirty guard is dismissed, and the preflight also blocks leaving.
  page.once('dialog', (dialog) => dialog.accept());
  await navigateToConfiguration(page);
  await expect(page).toHaveURL(/\/settings\/currencies$/);
  f.holdRead(false);
  f.release();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(f.attempts).toHaveLength(1);
});

test('changed saved rates are detected before saving and can be loaded without losing drafts silently', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await rate(page).fill('0.0009');
  f.first.currencyDisplay = {
    rates: { USD: '0.0008', GBP: '0.0004' },
    updatedAt: '2026-11-10T11:00:00Z',
  };
  await save(page).click();
  await expect(page.getByText('Saved rates have changed', { exact: true })).toBeVisible();
  await expect(rate(page)).toHaveValue('0.0009');
  expect(f.attempts).toHaveLength(0);
  await expect(save(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Load latest saved rates' }).click();
  await expect(rate(page)).toHaveValue('0.0008');
  await expect(rate(page, 'GBP')).toHaveValue('0.0004');
  await rate(page).fill('0.00085');
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(f.attempts).toHaveLength(1);
});

test('background refresh updates pristine forms, preserves drafts on errors, and property switching changes the base', async ({
  page,
}) => {
  await page.clock.install();
  const f = await fixture(page);
  await page.goto('/settings/currencies');
  await expect(rate(page)).toHaveValue('0.00065');
  f.first.currencyDisplay!.rates.USD = '0.0008';
  let reads = f.reads();
  await refresh(page);
  await expect.poll(() => f.reads()).toBeGreaterThan(reads);
  await expect(rate(page)).toHaveValue('0.0008');
  await rate(page).fill('0.0009');
  f.failRead(true);
  reads = f.reads();
  await refresh(page);
  await expect.poll(() => f.reads()).toBeGreaterThan(reads);
  await expect(rate(page)).toHaveValue('0.0009');
  f.failRead(false);
  const dialog = page.waitForEvent('dialog');
  const selection = page
    .getByRole('combobox', { name: 'Selected property', exact: true })
    .selectOption(annexId);
  await (await dialog).accept();
  await selection;
  await expect(rate(page, 'NGN', 'USD')).toHaveValue('1500');
  await expect(page.locator('.currency-settlement')).toContainText('USD');
  await expect(page.getByRole('switch', { name: 'Enable USD', exact: true })).toHaveCount(0);
  await rate(page, 'NGN', 'USD').fill('1600');
  await save(page).click();
  await expect(status(page)).toHaveText('Currency settings saved.');
  expect(f.attempts[0]).toEqual({ id: annexId, method: 'PUT', body: { rates: { NGN: '1600' } } });
});

test('initial loading failure offers retry instead of editable empty settings', async ({
  page,
}) => {
  const f = await fixture(page);
  f.failRead(true);
  await page.goto('/settings/currencies');
  await expect(page.getByRole('button', { name: 'Retry loading' })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.currency-settings')).toHaveCount(0);
  f.failRead(false);
  await page.getByRole('button', { name: 'Retry loading' }).click();
  await expect(rate(page)).toHaveValue('0.00065');
});

test('desktop, tablet, phone and landscape layouts fit every enabled field with usable keyboard focus and accessible help', async ({
  page,
}) => {
  test.setTimeout(90000);
  const f = await fixture(page);
  f.first.currencyDisplay!.rates = {
    USD: '0.00065',
    EUR: '0.0006',
    GBP: '0.0005',
    GHS: '0.01',
    KES: '0.1',
    ZAR: '0.02',
  };
  await page.goto('/settings/currencies');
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
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px page overflow`,
    ).toBe(true);
    for (const code of Object.keys(f.first.currencyDisplay!.rates)) {
      const field = rate(page, code);
      await field.focus();
      await expect(field).toBeInViewport();
      await expect
        .poll(
          () =>
            field.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return hit === el || el.contains(hit);
            }),
          { message: `${width}px ${code} must remain uncovered` },
        )
        .toBe(true);
    }
    await page.getByLabel('Example amount in NGN', { exact: true }).focus();
    await expect(page.getByLabel('Example amount in NGN', { exact: true })).toBeInViewport();
    await rate(page).fill('0.0009');
    await save(page).scrollIntoViewIfNeeded();
    await expect(save(page)).toBeInViewport();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: `/srv/hotelqr-provisioning/20261110-currency-settings/currencies-${test.info().project.name}-${width}.png`,
      fullPage: width === 1440,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const audit = await new AxeBuilder({ page })
    .include('.currency-settings-page')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    audit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })),
  ).toEqual([]);
  await page.getByRole('button', { name: 'How currencies work', exact: true }).click();
  const dialogAudit = await new AxeBuilder({ page })
    .include('.admin-dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    dialogAudit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
  await page.setViewportSize({ width: 320, height: 568 });
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await dialog.getByRole('button', { name: 'Got it', exact: true }).focus();
  await expect(dialog.getByRole('button', { name: 'Got it', exact: true })).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
});
