import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { paymentFixture } from './payment-fixture.js';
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
  await expect(page.getByLabel('Payment provider', { exact: true }).locator('option')).toHaveCount(
    3,
  );
  for (const provider of ['flutterwave', 'stripe', 'paystack']) {
    await page.getByLabel('Payment provider', { exact: true }).selectOption(provider);
    await page
      .getByLabel('Payment credential reference', { exact: true })
      .fill(`vault://hotel/${provider}`);
    await expect(page.locator('.studio-summary').first()).not.toContainText('Draft selection');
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
    await expect(page.getByLabel('Payment provider', { exact: true })).toHaveValue(provider);
  }
  await page.getByLabel('Payment credential reference', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await saved(page);
  expect(f.integration.pspCredentialsRef).toBeNull();
});

test('credential validation and failed payment saves keep the editable draft for retry', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/providers');
  await page.getByLabel('Payment credential reference', { exact: true }).fill('an-api-key');
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await expect(page.getByLabel('Payment credential reference', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(f.attempts).toHaveLength(0);
  await page
    .getByLabel('Payment credential reference', { exact: true })
    .fill('aws-sm://hotel/paystack');
  f.failSave(true);
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('kept for retry');
  await expect(page.getByLabel('Payment credential reference', { exact: true })).toHaveValue(
    'aws-sm://hotel/paystack',
  );
  f.failSave(false);
  await page.getByRole('button', { name: 'Save payment provider', exact: true }).click();
  await saved(page);
});

test('all PMS providers preserve unrelated settings and disabling clears the saved reference', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/room-charges');
  await expect(page.getByLabel('PMS provider', { exact: true }).locator('option')).toHaveCount(4);
  for (const provider of ['opera', 'protel', 'local_ledger']) {
    await page.getByLabel('PMS provider', { exact: true }).selectOption(provider);
    await page
      .getByLabel('PMS credential reference', { exact: true })
      .fill(`gcp-sm://hotel/${provider}`);
    await page.getByRole('button', { name: 'Save room-charge integration', exact: true }).click();
    await saved(page);
    expect(f.attempts.at(-1)?.body).toMatchObject({
      pmsProvider: provider,
      pspProvider: 'paystack',
      pspCredentialsRef: 'vault://test/psp',
      printerProvider: 'none',
    });
    await page.reload();
    await expect(page.getByLabel('PMS provider', { exact: true })).toHaveValue(provider);
  }
  await page.getByLabel('PMS provider', { exact: true }).selectOption('none');
  await expect(page.getByLabel('PMS credential reference', { exact: true })).toBeDisabled();
  expect(f.integration.pmsProvider).toBe('local_ledger');
  await page.getByRole('button', { name: 'Save room-charge integration', exact: true }).click();
  await saved(page);
  expect(f.integration.pmsCredentialsRef).toBeNull();
  await page.reload();
  await expect(page.getByLabel('PMS provider', { exact: true })).toHaveValue('none');
});

test('FIRS local sandbox validates TIN, reviews changes and persists both transmission schedules', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await expect(page.getByRole('radio')).toHaveCount(3);
  await page.getByRole('radio', { name: /Sandbox \/ test/ }).check();
  await expect(page.getByLabel('Provider', { exact: true })).toHaveValue('local_sandbox');
  await expect(page.getByLabel('FIRS credential reference', { exact: true })).toBeDisabled();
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

test('FIRS provider sandbox and live require a vaulted credential; disabling clears identity and preserves timing', async ({
  page,
}) => {
  const f = await paymentFixture(page);
  await page.goto('/payments/firs');
  await page.getByRole('radio', { name: /Sandbox \/ test/ }).check();
  await page.getByLabel('Provider', { exact: true }).selectOption('nibss_ninvoicex');
  await page.getByLabel('Hotel TIN', { exact: true }).fill('12345678');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await expect(page.getByLabel('FIRS credential reference', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await page.getByLabel('FIRS credential reference', { exact: true }).fill('azure-kv://hotel/firs');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await review(page);
  await saved(page);
  expect(f.firs).toMatchObject({
    mode: 'sandbox',
    provider: 'nibss_ninvoicex',
    credentialsRef: 'azure-kv://hotel/firs',
  });
  await page.getByRole('radio', { name: /Live/ }).check();
  await expect(page.getByLabel('Provider', { exact: true })).toBeDisabled();
  await page.getByLabel('Transmission schedule', { exact: true }).selectOption('24h');
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await review(page);
  await saved(page);
  await page.reload();
  await expect(page.getByRole('radio', { name: /Live/ })).toBeChecked();
  await page.getByRole('radio', { name: /Disabled/ }).check();
  await page.getByRole('button', { name: 'Save FIRS configuration', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('will be cleared');
  await review(page);
  await saved(page);
  expect(f.firs).toMatchObject({
    mode: 'disabled',
    provider: 'none',
    merchantTin: null,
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
  await page.getByLabel('FIRS credential reference', { exact: true }).fill('vault://hotel/firs');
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
  ['providers', 'Save payment provider', 'Payment credential reference'],
  ['room-charges', 'Save room-charge integration', 'PMS credential reference'],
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
      await page.getByLabel(change, { exact: true }).fill('vault://hotel/draft');
      if (path === 'providers') f.integration.pspCredentialsRef = 'vault://hotel/another-admin';
      else f.integration.pmsCredentialsRef = 'vault://hotel/another-admin';
    }
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Load latest settings', exact: true }),
    ).toBeVisible();
    expect(f.attempts).toHaveLength(0);
    if (path !== 'firs')
      await expect(page.getByLabel(change, { exact: true })).toHaveValue('vault://hotel/draft');
    await page.getByRole('button', { name: 'Load latest settings', exact: true }).click();
    await expect(page.getByRole('button', { name: label, exact: true })).toBeDisabled();
    if (path !== 'firs')
      await expect(page.getByLabel(change, { exact: true })).toHaveValue(
        'vault://hotel/another-admin',
      );
  });
  test(`${path}: navigation guards preserve unsaved settings and pending writes cannot duplicate`, async ({
    page,
  }) => {
    const f = await paymentFixture(page);
    await page.goto(`/payments/${path}`);
    if (path === 'firs') await page.getByLabel(change, { exact: true }).selectOption('24h');
    else await page.getByLabel(change, { exact: true }).fill('vault://hotel/draft');
    page.once('dialog', (dialog) => dialog.dismiss());
    const other = page
      .getByRole('navigation', { name: 'Payment settings pages' })
      .getByRole('link', {
        name: path === 'firs' ? 'Payment Providers' : 'FIRS eInvoicing',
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
    else await page.getByLabel(change, { exact: true }).fill('vault://hotel/kept-draft');
    f.failRead(true);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
    await expect(page.locator('.general-refresh-warning')).toBeVisible({ timeout: 20000 });
    await expect(page.getByLabel(change, { exact: true })).toHaveValue(
      path === 'firs' ? '24h' : 'vault://hotel/kept-draft',
    );
    f.failRead(false);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
    await expect(page.locator('.general-refresh-warning')).toHaveCount(0);
    await expect(page.getByLabel(change, { exact: true })).toHaveValue(
      path === 'firs' ? '24h' : 'vault://hotel/kept-draft',
    );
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
        .locator('.payment-field input:not(:disabled),.payment-field select:not(:disabled)')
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
          path: `${process.env.PAYMENT_SCREENSHOTS ?? '/srv/hotelqr-provisioning/20261110-payment-settings'}/${path}-${test.info().project.name}-${width}.png`,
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
  await page.getByLabel('FIRS credential reference', { exact: true }).fill('vault://hotel/firs');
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
  await page.getByLabel('Payment provider', { exact: true }).selectOption('stripe');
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
  await page.getByLabel('FIRS credential reference', { exact: true }).fill('vault://hotel/firs');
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
