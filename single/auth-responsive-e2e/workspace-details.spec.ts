import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layout, staffFixture } from './helpers.js';

test('Workspace supports keyboard sign-in and clears credentials after MFA Back', async ({
  page,
}, info) => {
  await staffFixture(page, 'workspace');
  await page.goto('/login');
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'workspace');
  await page.locator('input[name=email]').fill('owner@example.test');
  const password = page.locator('input[name=password]');
  await password.fill('A-fixture-password1!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await password.press('Enter');
  const code = page.locator('input[name=mfaCode]');
  await expect(code).toBeFocused();
  await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
  await page.getByText('Can’t scan? Enter the setup key manually').click();
  await expect(page.locator('.staff-auth-enrollment code')).toHaveText('JBSWY3DPEHPK3PXP');
  await layout(page, 'Workspace enrollment with manual key');
  if (info.project.name === 'desktop')
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  await code.fill('000000');
  await code.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('input[name=password]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(password).toHaveValue('');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('A-fixture-password');
  await layout(page, 'Workspace credential return');
  if (info.project.name === 'desktop')
    await page.screenshot({ path: '/tmp/workspace-auth-desktop.png', fullPage: true });
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/workspace-auth-phone.png', fullPage: true });
});

test('Workspace account and error pages retain readable controls', async ({ page }, info) => {
  await staffFixture(page, 'workspace');
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'workspace');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Workspace ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});
