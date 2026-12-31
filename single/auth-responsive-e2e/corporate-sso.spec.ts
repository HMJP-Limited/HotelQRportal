import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { staffFixture, layout } from './helpers.js';
const user = {
  id: 'sso-test',
  name: 'Alex Morgan',
  email: 'alex@example.test',
  roles: [{ role: 'manager', propertyId: 'hotel' }],
};
for (const theme of [
  'aura',
  'scan',
  'prompt',
  'workspace',
  'slate_access',
  'hospitality_sand',
  'graphite_security',
  'quiet_focus',
  'shift_desk',
  'sage_courtyard',
  'ivory_identity',
  'access_hub',
]) {
  test(`${theme}: company sign-in uses a separate HotelQR MFA form and retries without credentials`, async ({
    page,
  }) => {
    await staffFixture(page, theme);
    await page.routeWebSocket('**/socket.io/**', (socket) => socket.close());
    await page.route('**/api/v1/staff/appearance', (r) =>
      r.fulfill({ json: { theme: 'slate_operations' } }),
    );
    await page.route('**/api/v1/staff/outlets', (r) => r.fulfill({ json: [] }));
    let calls = 0;
    await page.route('**/api/v1/auth/sso/exchange', (route) => {
      calls++;
      const input = route.request().postDataJSON();
      expect(input.code).toBe('a'.repeat(64));
      expect(input).not.toHaveProperty('password');
      if (input.mfaCode === 'ABCD-EFGH-JK22')
        return route.fulfill({ json: { accessToken: 'fixture-token', user } });
      return route.fulfill({
        status: 401,
        json: {
          error: {
            code: 'MFA_REQUIRED',
            message: input.mfaCode ? 'Code not accepted. Try again.' : 'Authenticator required',
          },
        },
      });
    });
    await page.goto('/sso/callback?code=' + 'a'.repeat(64));
    await expect(
      page.getByRole('heading', { name: 'Verify your identity', exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    expect(calls).toBe(1);
    await expect(page.locator('input[name=email],input[name=password]')).toHaveCount(0);
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Code not accepted');
    await layout(page, `${theme} corporate MFA`);
    await page.locator('input[name=mfaCode]').fill('ABCD-EFGH-JK22');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    // Managers land on the dashboard for their assigned hotel after MFA.
    await expect(page).toHaveURL(/\/hotel-operations\?propertyId=hotel$/);
    await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
    expect(calls).toBe(3);
  });
}
test('SSO-only manager enrollment shows a QR and recovery codes before opening the workspace', async ({
  page,
}, info) => {
  await staffFixture(page, 'slate_access');
  let enrolled = false;
  await page.route('**/api/v1/auth/sso/exchange', (route) => {
    const input = route.request().postDataJSON();
    if (!input.mfaCode)
      return route.fulfill({
        json: {
          account: user.email,
          enrollment: {
            secret: 'JBSWY3DPEHPK3PXP',
            provisioningUri: 'otpauth://totp/HotelQR?secret=JBSWY3DPEHPK3PXP',
          },
        },
      });
    enrolled = true;
    return route.fulfill({
      json: {
        accessToken: 'fixture-token',
        user,
        recoveryCodes: Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JK${i}2`),
      },
    });
  });
  await page.goto('/sso/callback?code=' + 'b'.repeat(64));
  await expect(
    page.getByRole('heading', { name: 'Set up your authenticator', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: /Scan to add/ })).toBeVisible();
  await layout(page, 'Corporate SSO enrollment');
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  await page.locator('input[name=mfaCode]').fill('123456');
  await page.getByRole('button', { name: 'Confirm authenticator' }).click();
  expect(enrolled).toBe(true);
  await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  await expect(page.getByRole('button', { name: /I have stored these safely/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I have saved these recovery codes/ }).check();
  await expect(page.getByRole('button', { name: /I have stored these safely/ })).toBeEnabled();
  await layout(page, 'Corporate SSO recovery codes');
});
