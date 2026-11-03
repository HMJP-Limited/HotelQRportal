import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layout, staffFixture } from './helpers.js';

const user = {
  id: 'hub-fixture',
  name: 'Alex Morgan',
  email: 'owner@example.test',
  roles: [{ role: 'group_admin', propertyId: 'hotel' }],
};

test('Access Hub preview survives company callback URL cleanup', async ({ page }) => {
  await staffFixture(page, 'aura');
  await page.goto('/sso/callback?error=access_denied&theme=access_hub');
  await expect(page.locator('.hub-brand strong')).toHaveText(
    'The Grand Riverside Hotel and Conference Centre',
  );
  await expect(page).toHaveURL(/\/sso\/callback$/);
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'access_hub');
  await expect(page.getByRole('alert')).toContainText('Company sign-in could not be completed.');
  await layout(page, 'Access Hub company preview');
});

test('Access Hub keeps MFA separate, retries safely and accepts a recovery code', async ({
  page,
}, info) => {
  await staffFixture(page, 'access_hub');
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: 'slate_operations' } }),
  );
  await page.route('**/api/v1/staff/outlets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/admin/properties', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/auth/login', (r) => {
    const body = r.request().postDataJSON();
    expect(body.email).toBe('owner@example.test');
    expect(body.password).toBe('A-fixture-password1!');
    if (body.mfaCode === 'ABCD-EFGH-JK22')
      return r.fulfill({ json: { accessToken: 'fixture-only', user } });
    return r.fulfill({
      status: 401,
      json: {
        error: {
          code: 'MFA_REQUIRED',
          message: body.mfaCode ? 'Code not accepted. Try again.' : 'Authenticator required.',
        },
      },
    });
  });
  await page.goto('/login?theme=access_hub');
  await expect(
    page.getByText('The Grand Riverside Hotel and Conference Centre', { exact: true }),
  ).toBeVisible();
  const signIn = async () => {
    if (await page.getByRole('button', { name: /^Work email/ }).count())
      await page.getByRole('button', { name: /^Work email/ }).click();
    await page.locator('input[name=email]').fill('OWNER@example.test');
    await page.locator('input[name=password]').fill('A-fixture-password1!');
    await page.locator('input[name=password]').press('Enter');
    await expect(page.locator('input[name=mfaCode]')).toBeFocused();
    await expect(page.locator('input[name=email],input[name=password]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Continue with passkey/ })).toHaveCount(0);
    await expect(page.getByRole('img', { name: /Scan to add/ })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Sign-in method' })).toHaveCount(0);
  };
  await signIn();
  await page.locator('input[name=mfaCode]').fill('000000');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Code not accepted. Try again.');
  await layout(page, 'Access Hub verification error');
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
  await expect(page.locator('.hub-brand')).toHaveCount(1);
  await expect(page.locator('.hub-card')).toBeVisible();
  await layout(page, 'Access Hub credential return');
  if (info.project.name === 'desktop')
    await page.screenshot({ path: '/tmp/hub-auth-desktop.png', fullPage: true });
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/hub-auth-phone.png', fullPage: true });
  await signIn();
  await page.locator('input[name=mfaCode]').fill('abcd-efgh-jk22');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('A-fixture-password');
});

test('Access Hub account pages remain readable and show the same identity', async ({
  page,
}, info) => {
  await staffFixture(page, 'access_hub');
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'access_hub');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Access Hub ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});

test('Access Hub guides keyboard entry and clears values when returning to its chooser', async ({
  page,
}, info) => {
  await staffFixture(page, 'access_hub');
  await page.goto('/login');
  const choice = page.getByRole('group', { name: 'Choose a sign-in method' });
  await expect(choice.getByRole('button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /^Work email/ })).toBeFocused();
  await page.getByRole('button', { name: /^Passkey/ }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: /^Work email/ }).press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('input[name=email]')).toBeFocused();
  await expect(choice).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Continue with passkey/ })).toHaveCount(0);
  await page.locator('input[name=password]').fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await page.getByRole('button', { name: 'Choose another sign-in method' }).click();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Work email/ })).toBeFocused();
  await page.getByRole('button', { name: /^Staff badge/ }).click();
  await expect(page.getByLabel('Badge code')).toBeFocused();
  await page.getByLabel('Badge code').fill('fixture-badge');
  await page.getByLabel('Six-digit staff PIN').fill('123456');
  await page.getByRole('button', { name: 'Show staff PIN' }).click();
  await page.getByRole('button', { name: /Choose another sign-in method/ }).click();
  await page.getByRole('button', { name: /^Work email/ }).click();
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Choose another sign-in method' }).click();
  await page.getByRole('button', { name: /^Staff badge/ }).click();
  await expect(page.getByLabel('Badge code')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveAttribute('type', 'password');
  await layout(page, 'Access Hub badge return');
  await page.getByRole('button', { name: /Choose another sign-in method/ }).click();
  await layout(page, 'Access Hub chooser return');
  if (info.project.name === 'desktop')
    await page.screenshot({ path: '/tmp/hub-chooser-desktop.png', fullPage: true });
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/hub-chooser-phone.png', fullPage: true });
});

test('Access Hub shows only enabled methods and supports email-only fallback', async ({ page }) => {
  await staffFixture(page, 'access_hub');
  let flags = { badgeEnabled: true, passkeyEnabled: false };
  await page.route('**/api/v1/auth/sso/status', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        issuer: 'https://identity.example.test',
        hotelName: 'The Grand Riverside Hotel and Conference Centre',
        theme: 'access_hub',
        ...flags,
      },
    }),
  );
  for (const next of [
    { badgeEnabled: true, passkeyEnabled: false },
    { badgeEnabled: false, passkeyEnabled: true },
    { badgeEnabled: false, passkeyEnabled: false },
  ]) {
    flags = next;
    await page.goto('/login');
    if (next.badgeEnabled || next.passkeyEnabled) {
      await expect(page.locator('.auth-choice')).toHaveCount(2);
      await expect(page.getByRole('button', { name: /^Passkey/ })).toHaveCount(
        next.passkeyEnabled ? 1 : 0,
      );
      await expect(page.getByRole('button', { name: /^Staff badge/ })).toHaveCount(
        next.badgeEnabled ? 1 : 0,
      );
      await page.getByRole('button', { name: /^Work email/ }).click();
    } else {
      await expect(page.locator('.auth-choice')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Choose another/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /company SSO/ })).toBeVisible();
    }
    await expect(page.locator('input[name=email]')).toBeVisible();
    await expect(page.locator('input[name=password]')).toBeVisible();
    await layout(page, 'Access Hub capability fallback');
  }
});
