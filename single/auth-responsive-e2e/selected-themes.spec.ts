import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_AUTH_THEMES } from '../packages/contracts/src/schemas/staff-auth-theme.js';
import { layout, staffFixture } from './helpers.js';

for (const { id: theme } of [
  { id: 'aura' },
  { id: 'scan' },
  { id: 'prompt' },
  { id: 'workspace' },
  ...STAFF_AUTH_THEMES,
]) {
  test(`${theme}: production enrollment, recovery and alternate methods`, async ({
    page,
  }, info) => {
    await staffFixture(page, theme);
    await page.goto('/login'); // Use the server's active setting, not a preview override.
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    await layout(page, `${theme} initial`);
    if (info.project.name === 'desktop') {
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await page.screenshot({ path: `/tmp/new-auth-${theme}.png`, fullPage: true });
    }
    await page.evaluate(() => {
      document.documentElement.dataset.staffTheme = 'graphite_night';
    });
    expect(await page.locator('main').evaluate((n) => getComputedStyle(n).colorScheme)).toBe(
      theme === 'graphite_security' ? 'dark' : 'light',
    );
    if (theme === 'access_hub') await page.getByRole('button', { name: /^Email or phone/ }).click();
    if (theme === 'scan')
      await page.getByRole('button', { name: 'Email & password', exact: true }).click();
    if (theme === 'shift_desk')
      await page.getByRole('button', { name: 'Use email and password' }).click();
    await page.locator('input[name=email]').fill('owner@example.test');
    if (theme === 'quiet_focus' || theme === 'prompt') {
      await expect(page.locator('input[name=password]')).toHaveCount(0);
      await page.locator('input[name=email]').press('Enter');
    }
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(page.locator('input[name=password]')).toHaveAttribute('type', 'password');
    const challenge = page.waitForResponse(
      (res) => res.request().method() === 'POST' && new URL(res.url()).pathname.endsWith('/login'),
    );
    await page.locator('button[type=submit]').click();
    expect((await challenge).status()).toBe(401);
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
    await expect(page.getByRole('img', { name: /Scan to add/ })).toBeVisible();
    await layout(page, `${theme} enrollment`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await layout(page, `${theme} retry`);
    await page.locator('input[name=mfaCode]').fill('123456');
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
    await layout(page, `${theme} recovery`);
    if (
      [
        'graphite_security',
        'quiet_focus',
        'shift_desk',
        'sage_courtyard',
        'ivory_identity',
        'access_hub',
      ].includes(theme) &&
      info.project.name === 'desktop'
    ) {
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await page.screenshot({ path: `/tmp/${theme}-auth-recovery.png`, fullPage: true });
    }
    await expect(page.getByRole('button', { name: /I have stored/ })).toBeDisabled();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download/ }).click();
    expect((await download).suggestedFilename()).toContain('recovery');
    await page.getByRole('checkbox').check();
    await expect(page.getByRole('button', { name: /I have stored/ })).toBeEnabled();
    expect(
      await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
    ).not.toContain('Fixture-only-password');
  });

  test(`${theme}: activation, setup and callback share the saved theme`, async ({ page }) => {
    await staffFixture(page, theme);
    for (const path of [
      '/activate#token=fixture-token',
      '/setup',
      '/sso/callback?error=access_denied',
    ]) {
      await page.goto(path);
      await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
      await expect(page.locator('h1')).toBeVisible();
      await layout(page, `${theme} ${path}`);
      if (path.startsWith('/activate')) {
        await page.getByLabel('New password', { exact: true }).fill('A-fixture-password1!');
        await page.getByLabel('Confirm password').fill('Other-fixture-password2!');
        await page.getByRole('button', { name: 'Set password' }).click();
        await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');
        await page.getByLabel('Confirm password').fill('A-fixture-password1!');
        await page.getByRole('button', { name: 'Set password' }).click();
        await expect(page.getByRole('heading', { name: 'Welcome to the team.' })).toBeVisible();
        await layout(page, `${theme} activation complete`);
      }
    }
  });

  test(`${theme}: badge uses a separate second-factor form and clears it on Back`, async ({
    page,
  }) => {
    await staffFixture(page, theme);
    await page.goto('/login');
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    if (theme === 'access_hub') await page.getByRole('button', { name: /Staff badge/ }).click();
    else if (theme === 'sage_courtyard')
      await page.getByRole('button', { name: /Staff badge/ }).click();
    else if (theme !== 'shift_desk' && theme !== 'scan')
      await page.getByRole('button', { name: /Use staff badge and PIN/ }).click();
    await page.getByLabel('Badge code').fill('fixture-badge');
    await page.getByLabel('Six-digit staff PIN').fill('123456');
    await page.getByRole('button', { name: 'Start shift' }).click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await expect(page.locator('input[name=pin]')).toHaveCount(0);
    await expect(page.locator('main')).toHaveAttribute('data-screen', 'verify');
    await layout(page, `${theme} badge MFA`);
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    await expect(page.getByLabel('Badge code')).toHaveValue('');
  });
}
