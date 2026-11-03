import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layout, staffFixture } from './helpers.js';

const user = {
  id: 'sage-fixture',
  name: 'Alex Morgan',
  email: 'owner@example.test',
  roles: [{ role: 'group_admin', propertyId: 'hotel' }],
};

test('Sage Courtyard preview survives company callback URL cleanup', async ({ page }) => {
  await staffFixture(page, 'aura');
  await page.goto('/sso/callback?error=access_denied&theme=sage_courtyard');
  await expect(page.locator('.sage-brand strong')).toHaveText(
    'The Grand Riverside Hotel and Conference Centre',
  );
  await expect(page).toHaveURL(/\/sso\/callback$/);
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'sage_courtyard');
  await expect(page.getByRole('alert')).toContainText('Company sign-in could not be completed.');
  await layout(page, 'Sage Courtyard company preview');
});

test('Sage Courtyard clears failed method messages, badge values and password visibility', async ({
  page,
}) => {
  await staffFixture(page, 'sage_courtyard');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with passkey' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Staff badge', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Badge code').fill('fixture-badge');
  await page.getByLabel('Six-digit staff PIN').fill('123456');
  await page.getByRole('button', { name: 'Show staff PIN' }).click();
  await page.getByRole('button', { name: 'Email & password', exact: true }).click();
  await expect(page.locator('input[name=pin]')).toHaveCount(0);
  await page.locator('input[name=password]').fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await page.getByRole('button', { name: 'Staff badge', exact: true }).click();
  await expect(page.getByLabel('Badge code')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Email & password', exact: true }).click();
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await layout(page, 'Sage Courtyard method return');
});

test('Sage Courtyard keeps MFA separate, retries safely and accepts a recovery code', async ({
  page,
}, info) => {
  await staffFixture(page, 'sage_courtyard');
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
  await page.goto('/login?theme=sage_courtyard');
  await expect(
    page.getByText('The Grand Riverside Hotel and Conference Centre', { exact: true }),
  ).toBeVisible();
  const signIn = async () => {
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
  await layout(page, 'Sage Courtyard verification error');
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
  await expect(page.locator('.sage-brand')).toHaveCount(1);
  await expect(page.locator('.sage-story')).toBeVisible({
    visible: page.viewportSize()!.width > 900,
  });
  await layout(page, 'Sage Courtyard credential return');
  if (info.project.name === 'desktop')
    await page.screenshot({ path: '/tmp/sage-auth-desktop.png', fullPage: true });
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/sage-auth-phone.png', fullPage: true });
  await signIn();
  await page.locator('input[name=mfaCode]').fill('abcd-efgh-jk22');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('A-fixture-password');
});

test('Sage Courtyard account pages remain readable and show the same identity', async ({
  page,
}, info) => {
  await staffFixture(page, 'sage_courtyard');
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'sage_courtyard');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Sage Courtyard ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});
