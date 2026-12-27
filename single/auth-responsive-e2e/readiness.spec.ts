import { test, expect } from '@playwright/test';
import { staffFixture, layout } from './helpers.js';

for (const theme of ['workspace', 'scan', 'prompt', 'access_hub']) {
  test(`${theme}: delayed sign-in options cannot erase an entered identity`, async ({ page }) => {
    await staffFixture(page, theme);
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/auth/sso/status', async (route) => {
      await ready;
      await route.fallback();
    });
    await page.goto(`/login?theme=${theme}`);
    await expect(page.getByRole('status')).toHaveText('Loading secure sign-in options…');
    await expect(page.locator('.hq-skeleton--form')).toBeVisible();
    await expect(page.locator('input')).toHaveCount(0);
    release();
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    if (theme === 'scan')
      await page.getByRole('button', { name: 'Email & password', exact: true }).click();
    if (theme === 'access_hub') await page.getByRole('button', { name: /^Email or phone/ }).click();
    const email = page.locator('input[name=email]');
    await email.fill('OWNER@example.test');
    if (theme === 'prompt') await email.press('Enter');
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await expect(page.locator('input[name=email]')).toHaveValue('OWNER@example.test');
    await page.locator('input[name=password]').press('Enter');
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await layout(page, `${theme} delayed preview enrollment`);
  });
}

test('unavailable sign-in options still offer the password fallback', async ({ page }) => {
  await staffFixture(page, 'access_hub');
  await page.route('**/api/v1/auth/sso/status', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } }),
  );
  await page.goto('/login?theme=access_hub');
  await expect(page.locator('input[name=email]')).toBeVisible();
  await expect(page.locator('input[name=password]')).toBeVisible();
  await expect(page.getByRole('button', { name: /Passkey|badge/i })).toHaveCount(0);
  await layout(page, 'Sign-in options failure fallback');
});
