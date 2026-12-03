import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectHotelIdentity, layout, staffFixture } from './helpers.js';

test('Aura keeps password visibility and security stages clear', async ({ page }, info) => {
  await staffFixture(page);
  await page.goto('/login');
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'aura');
  await expectHotelIdentity(page.locator('.aura-brand'));
  await page.locator('input[name=password]').fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
  await page.locator('input[name=email]').fill('owner@example.test');
  await page.locator('button[type=submit]').click();
  await expect(page.locator('main')).toHaveAttribute('data-screen', 'enroll');
  await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
  await page.getByText('Can’t scan? Enter the setup key manually').click();
  await expect(page.locator('.staff-auth-enrollment code')).toHaveText('JBSWY3DPEHPK3PXP');
  await layout(page, 'Aura manual enrollment key');
  if (info.project.name === 'desktop') {
    await expect(page.locator('.aura-progress [aria-current=step]')).toHaveText('Your security');
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({ path: '/tmp/aura-redesign-enrollment.png', fullPage: true });
  }
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.locator('main')).toHaveAttribute('data-screen', 'signin');
  await expect(page.locator('input[name=password]')).toHaveValue('');
});

test('Aura account pages retain the design and readable validation', async ({ page }, info) => {
  await staffFixture(page);
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'aura');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Aura ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});
