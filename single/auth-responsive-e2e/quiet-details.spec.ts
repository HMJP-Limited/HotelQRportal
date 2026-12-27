import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layout, staffFixture } from './helpers.js';

test('Quiet Focus advances with Enter, validates email locally and clears passwords when going back', async ({
  page,
}, info) => {
  await staffFixture(page, 'quiet_focus');
  let loginRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/auth/login') loginRequests++;
  });
  await page.goto('/login');
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'quiet_focus');
  const email = page.locator('input[name=email]');
  await expect(email).toBeVisible();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  for (const invalid of ['invalid-address', '   ', '01234']) {
    await email.fill(invalid);
    await email.press('Enter');
    await expect(email).toBeFocused();
    await expect(email).toHaveJSProperty(
      'validationMessage',
      'Enter a valid email address or phone number.',
    );
    await expect(page.locator('input[name=password]')).toHaveCount(0);
  }
  expect(loginRequests).toBe(0);
  await email.fill('owner@example.test');
  await email.press('Enter');
  const password = page.locator('input[name=password]');
  await expect(password).toBeFocused();
  await expect(page.locator('.auth-account-summary')).toHaveText('owner@example.test');
  await expect(page.locator('.quiet-progress [aria-current=step]')).toContainText('Password');
  expect(loginRequests).toBe(0);
  await password.fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Change sign-in details' }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue('owner@example.test');
  await expect(password).toHaveCount(0);
  await expect(page.locator('.quiet-progress [aria-current=step]')).toContainText('Email or phone');
  await email.press('Enter');
  await expect(password).toHaveValue('');
  await expect(password).toHaveAttribute('type', 'password');
  await password.fill('A-fixture-password1!');
  await password.press('Enter');
  await expect(page.locator('input[name=mfaCode]')).toBeVisible();
  expect(loginRequests).toBe(1);
  await expect(page.locator('input[name=email],input[name=password]')).toHaveCount(0);
  await expect(page.locator('.quiet-progress [aria-current=step]')).toContainText('Verification');
  await layout(page, 'Quiet Focus enrollment');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue('');
  await expect(password).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('A-fixture-password');
  if (info.project.name === 'desktop') {
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({ path: '/tmp/quiet-redesign-desktop.png', fullPage: true });
  }
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/quiet-redesign-phone.png', fullPage: true });
});

test('Quiet Focus keeps alternate sign-in failures on the email step', async ({ page }) => {
  await staffFixture(page, 'quiet_focus');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('input[name=email]')).toBeVisible();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use staff badge and PIN' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.quiet-card__heading .hq-kicker')).toHaveText(
    'Staff access / Badge & PIN',
  );
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveAttribute('type', 'password');
  await page.getByLabel('Six-digit staff PIN').fill('123456');
  await page.getByRole('button', { name: 'Use email or phone and password' }).click();
  await expect(page.locator('input[name=email]')).toBeVisible();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  await expect(page.locator('input[name=pin]')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.locator('input[name=email]').fill('owner@example.test');
  await page.locator('input[name=email]').press('Enter');
  await page.locator('input[name=password]').fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await page.getByRole('button', { name: 'Use staff badge and PIN' }).click();
  await page.getByRole('button', { name: 'Use email or phone and password' }).click();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  await page.locator('input[name=email]').press('Enter');
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await layout(page, 'Quiet Focus alternate method return');
});

test('Quiet Focus account pages share the same readable palette', async ({ page }, info) => {
  await staffFixture(page, 'quiet_focus');
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'quiet_focus');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Quiet Focus ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});
