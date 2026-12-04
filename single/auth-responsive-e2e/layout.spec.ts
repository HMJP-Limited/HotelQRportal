import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectHotelIdentity, layout, staffFixture } from './helpers.js';

const hotelName = 'The Grand Riverside Hotel and Conference Centre';
const secret = 'JBSWY3DPEHPK3PXP';
const recoveryCodes = Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JK${i}2`);
const user = {
  id: 'responsive-fixture',
  name: 'Alex Morgan',
  email: 'owner@example.test',
  roles: [{ role: 'group_admin', propertyId: 'hotel' }],
};
const ownerOrigin = process.env.AUTH_OWNER_ORIGIN ?? 'http://127.0.0.1:3303';

for (const theme of ['aura', 'scan', 'prompt', 'workspace']) {
  test(`${theme}: credentials, enrollment, error and recovery fit`, async ({ page }, info) => {
    await staffFixture(page, theme);
    await page.goto(`/login?theme=${theme}`);
    await expect(page.locator('[data-auth-theme]')).toHaveAttribute('data-auth-theme', theme);
    await expectHotelIdentity(page.locator('main header'));
    if (theme === 'scan')
      await page.getByRole('button', { name: 'Email & password', exact: true }).click();
    await layout(page, `${theme} initial`);
    if (info.project.name === 'desktop') {
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    }
    // A retained dashboard palette must not recolor the independent auth surface.
    await page.evaluate(() => {
      document.documentElement.dataset.staffTheme = 'graphite_night';
    });
    await layout(page, `${theme} with cached dark dashboard`);
    expect(await page.locator('main').evaluate((node) => getComputedStyle(node).colorScheme)).toBe(
      'light',
    );
    await page.getByRole('button', { name: /Continue with passkey/ }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await layout(page, `${theme} passkey failure`);
    await page.locator('input[name=email]').fill('owner@example.test');
    if (theme === 'prompt')
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
    await expect(
      page.getByRole('img', { name: /Scan to add your HotelQR staff account/ }),
    ).toBeVisible();
    await layout(page, `${theme} enrollment`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    if (process.env.AUTH_SCREENSHOTS)
      await page.screenshot({
        path: `/tmp/auth-${theme}-${info.project.name}.png`,
        fullPage: true,
      });
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await layout(page, `${theme} validation error`);
    await page.locator('input[name=mfaCode]').fill('123456');
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
    await layout(page, `${theme} recovery`);
    await page.getByRole('button', { name: /I have stored/ }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: /I have stored/ })).toBeInViewport();
  });
}

test('badge sign-in and second factor fit', async ({ page }) => {
  await staffFixture(page, 'scan');
  await page.goto('/login?theme=scan');
  await page.getByLabel('Badge code').fill('fixture-badge');
  await page.getByLabel('Six-digit staff PIN').fill('123456');
  await page.getByRole('button', { name: 'Start shift' }).click();
  await expect(page.locator('input[name=mfaCode]')).toBeVisible();
  await expect(page.getByLabel('Badge code')).toHaveCount(0);
  await expect(page.locator('input[name=pin]')).toHaveCount(0);
  await layout(page, 'badge MFA');
  await page.locator('input[name=mfaCode]').fill('000000');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('input[name=pin]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByLabel('Badge code')).toHaveValue('');
});

for (const theme of ['aura', 'scan', 'prompt', 'workspace']) {
  test(`${theme}: separate MFA form preserves retries, accepts recovery codes and clears credentials on Back`, async ({
    page,
  }) => {
    await staffFixture(page, theme);
    await page.route('**/api/v1/staff/appearance', (route) =>
      route.fulfill({ json: { theme: 'slate_operations' } }),
    );
    await page.route('**/api/v1/staff/outlets', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/v1/admin/properties', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/v1/auth/login', (route) => {
      const payload = route.request().postDataJSON();
      expect(payload.email).toBe('owner@example.test');
      expect(payload.password).toBe('Fixture-only-password1!');
      expect(payload.code).toBeUndefined();
      if (payload.mfaCode === 'ABCD-EFGH-JK22')
        return route.fulfill({ json: { accessToken: 'fixture-only', user } });
      return route.fulfill({
        status: 401,
        json: {
          error: {
            code: 'MFA_REQUIRED',
            message: payload.mfaCode ? 'Code not accepted. Try again.' : 'Authenticator required.',
          },
        },
      });
    });
    await page.goto(`/login?theme=${theme}`);
    if (theme === 'scan')
      await page.getByRole('button', { name: 'Email & password', exact: true }).click();
    const signIn = async () => {
      await page.locator('input[name=email]').fill('OWNER@example.test');
      if (!(await page.locator('input[name=password]').count()))
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.locator('input[name=password]').fill('Fixture-only-password1!');
      await page.locator('button[type=submit]').click();
      await expect(page.getByRole('heading', { name: 'Verify your identity' })).toBeVisible();
      await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Continue with passkey/ })).toHaveCount(0);
    };
    await signIn();
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Code not accepted. Try again.');
    await layout(page, `${theme} existing MFA rejected`);
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    if (theme === 'prompt') {
      await expect(page.locator('input[name=password]')).toHaveCount(0);
      await expect(page.locator('input[name=email]')).toHaveValue('');
    } else await expect(page.locator('input[name=password]')).toHaveValue('');
    await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
    expect(
      await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
    ).not.toContain('Fixture-only-password1!');
    await signIn();
    await page.locator('input[name=mfaCode]').fill('abcd-efgh-jk22');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(
      await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
    ).not.toContain('Fixture-only-password1!');
  });
}

test('lockout responses clear retained credentials in both portals', async ({ page }) => {
  await staffFixture(page);
  let challenge = false;
  await page.route('**/api/v1/auth/login', (route) => {
    const code = challenge ? 'INVALID_CREDENTIALS' : 'MFA_REQUIRED';
    challenge = true;
    return route.fulfill({
      status: 401,
      json: { error: { code, message: 'Sign-in could not continue.' } },
    });
  });
  for (const portal of ['staff', 'owner']) {
    challenge = false;
    await page.goto(portal === 'staff' ? '/login?theme=aura' : `${ownerOrigin}/login`);
    await page.locator('input[name=email]').fill('owner@example.test');
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('wait 15 minutes');
    await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
    await expect(page.locator('input[name=password]')).toHaveValue('');
    expect(
      await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
    ).not.toContain('Fixture-only-password1!');
    await layout(page, `${portal} lockout`);
  }
});

test('staff invitation, reset, invalid link, setup and SSO states fit', async ({ page }) => {
  await staffFixture(page);
  await page.route('**/api/v1/auth/credentials/inspect', (route) =>
    route.fulfill({
      json: {
        purpose: 'invite',
        hotelName,
        name: 'Fixture staff',
        email: 'fixture@example.invalid',
        profile: {
          employeeNumber: null,
          department: null,
          jobTitle: null,
          departments: [],
          jobTitles: [],
        },
      },
    }),
  );
  let submittedPhone: string | undefined;
  await page.route('**/api/v1/auth/credentials/complete', (route) => {
    submittedPhone = route.request().postDataJSON().profile.phoneNumber;
    return route.fulfill({ json: { completed: true } });
  });
  await page.goto('/activate#token=fixture');
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
  await layout(page, 'invitation');
  await page.getByLabel('New password', { exact: true }).fill('Fixture-password-123!');
  await page.getByLabel('Confirm password').fill('Fixture-password-123!');
  const first = page.getByLabel('New password', { exact: true });
  const confirmation = page.getByLabel('Confirm password', { exact: true });
  await expect(first).toHaveAttribute('type', 'password');
  await expect(confirmation).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show new password' }).click();
  await expect(first).toHaveAttribute('type', 'text');
  await expect(confirmation).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password confirmation' }).press('Enter');
  await expect(confirmation).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide new password' }).click();
  await expect(first).toHaveAttribute('type', 'password');
  await expect(confirmation).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password confirmation' }).click();
  await expect(confirmation).toHaveAttribute('type', 'password');
  await expect(first).toHaveValue('Fixture-password-123!');
  await expect(confirmation).toHaveValue('Fixture-password-123!');
  const phone = page.getByLabel('Phone number (optional)');
  await phone.fill('invalid');
  await page.getByRole('button', { name: /Set password/ }).click();
  await expect(page.getByRole('alert')).toContainText('country code');
  expect(submittedPhone).toBeUndefined();
  await phone.fill('0801 234 5678');
  await page.getByRole('button', { name: /Set password/ }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to the team.' })).toBeVisible();
  expect(submittedPhone).toBe('+2348012345678');
  await layout(page, 'activation complete');
  await page.route('**/api/v1/auth/credentials/inspect', (route) =>
    route.fulfill({
      json: {
        hotelName,
        name: 'Alexandra Morgan',
        email: 'alexandra.morgan@riverside-hotel.example.test',
        purpose: 'reset',
      },
    }),
  );
  await page.goto('/activate#token=reset-fixture');
  await expect(page.getByRole('heading', { name: 'Choose a new password.' })).toBeVisible();
  await expect(first).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password confirmation' }).click();
  await expect(confirmation).toHaveAttribute('type', 'text');
  await expect(first).toHaveAttribute('type', 'password');
  await expect(phone).toHaveCount(0);
  await layout(page, 'password reset');
  await page.goto('/activate');
  await expect(page.getByRole('heading', { name: 'Ask for a new secure link.' })).toBeVisible();
  await layout(page, 'invalid link');
  await page.goto('/setup');
  await expect(page.locator('.staff-setup-closed')).toBeVisible();
  await layout(page, 'setup handoff');
  await page.goto('/sso/callback?code=fixture');
  await expect(page.getByRole('alert')).toBeVisible();
  await layout(page, 'SSO failure');
});

for (const enroll of [true, false]) {
  test(`owner ${enroll ? 'enrollment and recovery' : 'MFA challenge'} fits`, async ({
    page,
  }, info) => {
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/setup/status'))
        return route.fulfill({ json: { setupAvailable: false, setupConfigured: true, hotelName } });
      if (path.endsWith('/mfa/enroll'))
        return route.fulfill({
          json: { secret, provisioningUri: `otpauth://totp/HotelQR?secret=${secret}` },
        });
      if (path.endsWith('/mfa/confirm'))
        return route.fulfill({ json: { accessToken: 'fixture-only', user, recoveryCodes } });
      return route.fulfill({
        status: 401,
        json: { error: { code: enroll ? 'MFA_ENROLLMENT_REQUIRED' : 'MFA_REQUIRED' } },
      });
    });
    await page.goto(`${ownerOrigin}/login`);
    await page.getByLabel('Owner email').fill(user.email);
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await layout(page, 'owner credentials');
    await page.getByRole('button', { name: 'Continue securely' }).click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await layout(page, 'owner MFA');
    if (enroll) {
      await expect(page.locator('.owner-enrollment__qr')).toBeVisible();
      await page.getByText('Can’t scan? Enter the setup key manually').click();
      await layout(page, 'owner QR and manual key');
      if (process.env.AUTH_SCREENSHOTS)
        await page.screenshot({ path: `/tmp/auth-owner-${info.project.name}.png`, fullPage: true });
      await page.locator('input[name=mfaCode]').fill('123456');
      await page.getByRole('button', { name: 'Confirm authenticator' }).click();
      await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
      await layout(page, 'owner recovery codes');
    }
  });
}

test('owner setup and unavailable state fit', async ({ page }) => {
  await page.route('**/api/v1/auth/setup/status', (route) =>
    route.fulfill({ json: { setupAvailable: true, setupConfigured: true, hotelName } }),
  );
  await page.goto(`${ownerOrigin}/setup`);
  await expect(page.getByLabel('Deployment setup code')).toBeVisible();
  await layout(page, 'first owner setup');
  await page.route('**/api/v1/auth/setup/status', (route) =>
    route.fulfill({ json: { setupAvailable: true, setupConfigured: false, hotelName } }),
  );
  await page.goto(`${ownerOrigin}/setup?configuration=unavailable`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.getByRole('heading', { name: 'Owner setup needs configuration' }),
  ).toBeVisible();
  await layout(page, 'owner setup unavailable');
});

test('layouts remain intact on both sides of responsive breakpoints', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'One sweep covers the intermediate widths.');
  // This batch navigates through fifty pages, including the owner portal.
  test.setTimeout(120_000);
  await staffFixture(page);
  for (const width of [360, 480, 620, 704, 900, 901, 1000, 1001, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of ['aura', 'scan', 'prompt', 'workspace']) {
      await page.goto(`/login?theme=${theme}`);
      await expect(page.locator('[data-auth-theme]')).toHaveAttribute('data-auth-theme', theme);
      await expectHotelIdentity(page.locator('main header'));
      await layout(page, `${theme} at ${width}px`);
    }
    await page.goto(`${ownerOrigin}/login`);
    await expect(page.getByLabel('Owner email')).toBeVisible();
    await layout(page, `owner at ${width}px`);
  }
});
