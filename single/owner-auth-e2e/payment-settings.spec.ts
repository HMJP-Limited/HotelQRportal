import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { paymentFixture } from './payment-fixture.js';
const providerOption = (page: import('@playwright/test').Page, value: string) =>
  page.locator(`input[type=radio][value="${value}"]`);
const setup = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Set up credentials' }).click();
  const dialog = page.getByRole('dialog');
  for (const field of await dialog.locator('input').all()) {
    await field.fill(
      (await field.getAttribute('type')) === 'email'
        ? 'test@example.test'
        : 'test-only-credential'.repeat(2),
    );
  }
  await dialog.getByRole('button', { name: 'Save credentials' }).click();
  await expect(
    page.locator('.payment-selection-tag').filter({ hasText: 'Credentials saved' }),
  ).toBeVisible();
};
const saved = (page: import('@playwright/test').Page) =>
  expect(page.locator('.policy-save-status')).toContainText('Changes saved.');
const review = async (page: import('@playwright/test').Page) => {
  const dialog = page.getByRole('dialog', { name: 'Review FIRS configuration' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm and save', exact: true }).click();
};

test('all payment gateways save and reload without changing PMS or printer settings', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/providers');
  await expect(page.locator('input[name=pspProvider]')).toHaveCount(3);
  for (const provider of ['flutterwave', 'stripe', 'paystack']) {
    await providerOption(page, provider).check();
    await setup(page);
    await expect(page.locator('.studio-saved-values')).toContainText(
      new RegExp('Unsaved · ' + provider, 'i'),
    );
    await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
    await saved(page);
    expect(f.attempts.at(-1)?.body).toMatchObject({
      pspProvider: provider,
      pmsProvider: 'local_ledger',
      pmsCredentialsRef: 'vault://test/pms',
      printerProvider: 'none',
    });
    expect(f.attempts.at(-1)?.body).not.toHaveProperty('updatedAt');
    expect(f.attempts.at(-1)?.body).not.toHaveProperty('id');
    await page.reload();
    await expect(providerOption(page, provider)).toBeChecked();
    await expect(page.getByRole('button', { name: 'Update credentials' })).toBeVisible();
  }
  expect(f.integration.pspCredentialsRef).toBeNull();
});

test('credential validation and failed payment saves keep the editable draft for retry', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/providers');
  await page.getByRole('button', { name: 'Set up credentials' }).click();
  const dialog = page.getByRole('dialog');
  const secret = dialog.getByLabel('Secret API key');
  await secret.fill('short');
  await dialog.getByRole('button', { name: 'Save credentials' }).click();
  await expect(secret).toBeFocused();
  expect(f.attempts).toHaveLength(0);
  await secret.fill('test-only-secret');
  f.failSave(true);
  await dialog.getByRole('button', { name: 'Save credentials' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(secret).toHaveValue('test-only-secret');
  f.failSave(false);
  await dialog.getByRole('button', { name: 'Save credentials' }).click();
  await page.getByRole('button', { name: 'Update credentials' }).click();
  await expect(secret).toHaveValue('');
  await page.keyboard.press('Escape');
  await providerOption(page, 'stripe').check();
  f.failSave(true);
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('kept for retry');
  await expect(providerOption(page, 'stripe')).toBeChecked();
  f.failSave(false);
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await saved(page);
});

test('all PMS providers preserve unrelated settings and disabling clears the saved reference', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/room-charges');
  await expect(page.locator('input[name=pmsProvider]')).toHaveCount(6);
  for (const provider of ['opera', 'protel', 'cloudbeds', 'mews', 'local_ledger']) {
    await providerOption(page, provider).check();
    if (provider !== 'local_ledger') await setup(page);
    await page.getByRole('button', { name: 'Save room-charge integration', exact: true }).click();
    await saved(page);
    expect(f.attempts.at(-1)?.body).toMatchObject({
      pmsProvider: provider,
      pspProvider: 'paystack',
      pspCredentialsRef: 'vault://test/psp',
      printerProvider: 'none',
    });
    await page.reload();
    await expect(providerOption(page, provider)).toBeChecked();
  }
  await providerOption(page, 'none').check();
  await expect(page.locator('.connection-profile')).toHaveCount(0);
  expect(f.integration.pmsProvider).toBe('local_ledger');
  await page.getByRole('button', { name: 'Save room-charge integration', exact: true }).click();
  await saved(page);
  expect(f.integration.pmsCredentialsRef).toBeNull();
  await page.reload();
  await expect(providerOption(page, 'none')).toBeChecked();
});

test('FIRS local sandbox validates TIN, reviews changes and persists both transmission schedules', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await expect(page.getByRole('radio')).toHaveCount(3);
  await page.getByRole('radio', { name: /Sandbox \/ test/ }).check();
  await expect(page.getByLabel('Provider', { exact: true })).toHaveValue('local_sandbox');
  await expect(page.locator('.connection-profile')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await expect(page.getByLabel('Hotel TIN', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(f.attempts).toHaveLength(0);
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678-0001');
  await page.getByLabel('Transmission schedule', { exact: true }).selectOption('24h');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Review FIRS configuration' });
  await expect(dialog).toContainText('Local sandbox');
  expect(f.attempts).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Back to editing', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Sandbox \/ test/ })).toBeChecked();
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await review(page);
  await saved(page);
  expect(f.attempts.at(-1)?.body).toEqual({
    mode: 'sandbox',
    provider: 'local_sandbox',
    merchantTin: '12345678-0001',
    credentialsRef: null,
    transmissionSchedule: '24h',
  });
  await page.reload();
  await expect(page.getByRole('radio', { name: /Sandbox \/ test/ })).toBeChecked();
  await page.getByLabel('Transmission schedule', { exact: true }).selectOption('immediate');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await saved(page);
  expect(f.firs.transmissionSchedule).toBe('immediate');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('FIRS provider sandbox and live use separate managed credentials; disabling retains identity and preserves timing', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await page.getByRole('radio', { name: /Sandbox \/ test/ }).check();
  await page.getByLabel('Provider', { exact: true }).selectOption('nibss_ninvoicex');
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678');
  await setup(page);
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await review(page);
  await saved(page);
  expect(f.firs).toMatchObject({
    mode: 'sandbox',
    provider: 'nibss_ninvoicex',
    credentialsRef: 'managed',
  });
  await page.getByRole('radio', { name: /Live/ }).check();
  await expect(page.getByLabel('Provider', { exact: true })).toBeDisabled();
  await setup(page);
  await page.getByLabel('Transmission schedule', { exact: true }).selectOption('24h');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await review(page);
  await saved(page);
  await page.reload();
  await expect(page.getByRole('radio', { name: /Live/ })).toBeChecked();
  await page.getByRole('radio', { name: /Disabled/ }).check();
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('TIN and credentials will be retained');
  await review(page);
  await saved(page);
  expect(f.firs).toMatchObject({
    mode: 'disabled',
    provider: 'none',
    merchantTin: '12345678',
    credentialsRef: null,
    transmissionSchedule: '24h',
  });
});

test('FIRS errors remain in the review dialog and retry succeeds without losing entered details', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await page.getByRole('radio', { name: /Live/ }).check();
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678');
  await setup(page);
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  f.failSave(true);
  await review(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('kept for retry');
  await expect(dialog).toContainText('12345678');
  f.failSave(false);
  await review(page);
  await saved(page);
  await expect(dialog).toHaveCount(0);
});

for (const [path, label, change] of [
  ['providers', 'Save payment provider', 'stripe'],
  ['room-charges', 'Save room-charge integration', 'opera'],
  ['firs', 'Save FIRS configuration', 'Transmission schedule'],
] as const) {
  test(`${path}: changed saved configuration preserves the draft until explicit reload`, async ({
    page,
  }) => {
    const f = await paymentFixture(page);
    await page.goto(`/payments/${path}`);
    if (path === 'firs') {
      await page.getByLabel(change, { exact: true }).selectOption('24h');
      f.firs.transmissionSchedule = '24h';
    } else {
      await providerOption(page, change).check();
      if (path === 'providers') f.integration.pspCredentialsRef = 'vault://hotel/another-admin';
      else f.integration.pmsCredentialsRef = 'vault://hotel/another-admin';
    }
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Load latest settings', exact: true }),
    ).toBeVisible();
    expect(f.attempts).toHaveLength(0);
    if (path !== 'firs') await expect(providerOption(page, change)).toBeChecked();
    await page.getByRole('button', { name: 'Load latest settings', exact: true }).click();
    await expect(page.getByRole('button', { name: label, exact: true })).toBeDisabled();
    if (path !== 'firs')
      await expect(
        providerOption(page, path === 'providers' ? 'paystack' : 'local_ledger'),
      ).toBeChecked();
  });
  test(`${path}: navigation guards preserve unsaved settings and pending writes cannot duplicate`, async ({
    page,
  }) => {
    const f = await paymentFixture(page);
    await page.goto(`/payments/${path}`);
    if (path === 'firs') await page.getByLabel(change, { exact: true }).selectOption('24h');
    else await providerOption(page, change).check();
    page.once('dialog', (dialog) => dialog.dismiss());
    const other = page
      .getByRole('navigation', { name: 'Payment settings pages' })
      .getByRole('link', {
        name: path === 'firs' ? 'Providers' : 'eInvoicing',
        exact: true,
      });
    await other.click();
    await expect(page).toHaveURL(new RegExp(`/payments/${path}$`));
    f.hold(true);
    const saveButton = page.getByRole('button', { name: label, exact: true });
    await saveButton.click();
    await expect(page.locator('.policy-save-actions button[type=submit]')).toBeDisabled();
    await expect.poll(() => f.attempts.length).toBe(1);
    await page.getByRole('form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await other.click();
    await expect(page).toHaveURL(new RegExp(`/payments/${path}$`));
    expect(f.attempts).toHaveLength(1);
    f.hold(false);
    f.release();
    await saved(page);
  });
  test(`${path}: unavailable settings offer retry without mounting an empty editor`, async ({
    page,
  }) => {
    const f = await paymentFixture(page);
    f.failRead(true);
    await page.goto(`/payments/${path}`);
    const retry = page.getByRole('button', { name: 'Retry loading', exact: true });
    await expect(retry).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('form')).toHaveCount(0);
    f.failRead(false);
    await retry.click();
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    expect(f.attempts).toHaveLength(0);
  });
  test(`${path}: failed background refresh keeps the dirty editor and recovers explicitly`, async ({
    page,
  }) => {
    const f = await paymentFixture(page);
    await page.goto(`/payments/${path}`);
    if (path === 'firs') await page.getByLabel(change, { exact: true }).selectOption('24h');
    else await providerOption(page, change).check();
    f.failRead(true);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
    await expect(page.locator('.general-refresh-warning')).toBeVisible({ timeout: 20000 });
    if (path === 'firs') await expect(page.getByLabel(change, { exact: true })).toHaveValue('24h');
    else await expect(providerOption(page, change)).toBeChecked();
    f.failRead(false);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
    await expect(page.locator('.general-refresh-warning')).toHaveCount(0);
    if (path === 'firs') await expect(page.getByLabel(change, { exact: true })).toHaveValue('24h');
    else await expect(providerOption(page, change)).toBeChecked();
    expect(f.attempts).toHaveLength(0);
  });
  test(`${path}: responsive forms and keyboard focus fit all supported sizes`, async ({ page }) => {
    test.setTimeout(90000);
    await paymentFixture(page);
    await page.goto(`/payments/${path}`);
    if (path === 'firs') await page.getByRole('radio', { name: /Live/ }).check();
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
        `${path} ${width}px overflow`,
      ).toBe(true);
      for (const control of await page
        .locator(
          'input[name=pspProvider],input[name=pmsProvider],.payment-field input:not(:disabled),.payment-field select:not(:disabled)',
        )
        .all()) {
        await control.focus();
        await expect(control).toBeInViewport();
        await expect
          .poll(
            () =>
              control.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const visible = document.elementFromPoint(
                  r.left + r.width / 2,
                  r.top + r.height / 2,
                );
                return visible === el || el.contains(visible);
              }),
            { message: `${path} control must be uncovered at ${width}px` },
          )
          .toBe(true);
      }
      await page.evaluate(() => scrollTo(0, 0));
      if ([1440, 768, 390, 320].includes(width))
        await page.screenshot({
          path: test.info().outputPath(`${path}-${test.info().project.name}-${width}.png`),
          fullPage: width === 1440,
        });
    }
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  });
}

test('FIRS review dialog fits narrow screens, traps focus and restores the editor', async ({
  page,
}) => {
  await paymentFixture(page);
  await page.goto('/payments/firs');
  await page.getByRole('radio', { name: /Live/ }).check();
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678');
  await setup(page);
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await dialog.getByRole('button', { name: 'Confirm and save', exact: true }).focus();
    await expect(
      dialog.getByRole('button', { name: 'Confirm and save', exact: true }),
    ).toBeInViewport();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('saving payment settings merges printer and PMS changes made by another administrator', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/providers');
  await providerOption(page, 'stripe').check();
  Object.assign(f.integration, {
    printerProvider: 'epson_escpos',
    printerEndpoint: 'https://printer.example.test/new',
    printerCredentialsRef: 'vault://hotel/new-printer',
    pmsProvider: 'opera',
    pmsCredentialsRef: 'vault://hotel/new-pms',
  });
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await saved(page);
  expect(f.attempts.at(-1)?.body).toMatchObject({
    pspProvider: 'stripe',
    printerProvider: 'epson_escpos',
    printerEndpoint: 'https://printer.example.test/new',
    printerCredentialsRef: 'vault://hotel/new-printer',
    pmsProvider: 'opera',
    pmsCredentialsRef: 'vault://hotel/new-pms',
  });
});

test('pending FIRS review blocks closing and submits only one configuration write', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await page.getByRole('radio', { name: /Live/ }).check();
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678');
  await setup(page);
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  f.hold(true);
  await review(page);
  const dialog = page.getByRole('dialog');
  await expect.poll(() => f.attempts.length).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Close panel', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: 'Saving…', exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  expect(f.attempts).toHaveLength(1);
  f.hold(false);
  f.release();
  await saved(page);
  await expect(dialog).toHaveCount(0);
});
