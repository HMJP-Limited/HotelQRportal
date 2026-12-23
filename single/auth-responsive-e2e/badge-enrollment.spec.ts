import { test, expect } from '@playwright/test';
import { staffFixture, layout } from './helpers.js';
test('badge setup enrolls a privileged staff authenticator and shows recovery codes', async ({
  page,
}) => {
  await staffFixture(page, 'slate_access');
  let confirmation = false;
  await page.route('**/api/v1/auth/badge/login', (route) => {
    const body = route.request().postDataJSON();
    expect(body.credential).toBe('fixture-badge');
    expect(body.pin).toBe('482795');
    if (!body.mfaCode)
      return route.fulfill({
        json: {
          enrollment: {
            secret: 'JBSWY3DPEHPK3PXP',
            provisioningUri: 'otpauth://totp/HotelQR?secret=JBSWY3DPEHPK3PXP',
          },
        },
      });
    confirmation = true;
    return route.fulfill({
      json: {
        accessToken: 'fixture',
        user: {
          id: 'staff',
          email: 'staff@example.test',
          name: 'Alex',
          roles: [{ role: 'manager', propertyId: 'hotel' }],
        },
        recoveryCodes: Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JK${i}2`),
      },
    });
  });
  await page.goto('/login');
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'slate_access');
  await page.getByRole('button', { name: 'Use staff badge and PIN' }).click();
  await page.getByLabel('Badge code').fill('fixture-badge');
  const pin = page.getByLabel('Six-digit staff PIN');
  await pin.fill('482795');
  await expect(pin).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show staff PIN' }).click();
  await expect(pin).toHaveAttribute('type', 'text');
  await expect(pin).toHaveValue('482795');
  await page.getByRole('button', { name: 'Hide staff PIN' }).click();
  await expect(pin).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Start shift' }).click();
  await expect(
    page.getByRole('heading', { name: 'Set up your authenticator', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: /Scan to add/ })).toBeVisible();
  await expect(page.getByLabel('Badge code')).toHaveCount(0);
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveCount(0);
  await layout(page, 'Badge authenticator setup');
  await page.getByLabel('Six-digit authenticator code').fill('123456');
  await page.getByRole('button', { name: 'Confirm authenticator' }).click();
  expect(confirmation).toBe(true);
  await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  await expect(page.getByRole('button', { name: /I have stored these safely/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I have saved these recovery codes/ }).check();
  await expect(page.getByRole('button', { name: /I have stored these safely/ })).toBeEnabled();
  await layout(page, 'Badge recovery codes');
});
