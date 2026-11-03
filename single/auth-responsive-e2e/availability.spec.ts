import { test, expect } from '@playwright/test';
import { STAFF_AUTH_THEMES } from '../packages/contracts/src/schemas/staff-auth-theme.js';
import { layout, staffFixture } from './helpers.js';

for (const { id: theme } of [
  { id: 'aura' },
  { id: 'scan' },
  { id: 'prompt' },
  { id: 'workspace' },
  ...STAFF_AUTH_THEMES,
])
  test(`${theme}: disabled authentication methods fall back to email`, async ({ page }) => {
    await staffFixture(page, theme);
    await page.route('**/api/v1/auth/sso/status', (route) =>
      route.fulfill({
        json: {
          enabled: false,
          issuer: null,
          theme,
          hotelName: 'HotelQR',
          passkeyEnabled: false,
          badgeEnabled: false,
        },
      }),
    );
    await page.goto('/login');
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    await expect(page.locator('input[name=email]')).toBeVisible();
    await expect(page.getByRole('button', { name: /Passkey|badge/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /SSO/ })).toHaveCount(0);
    await layout(page, `${theme} email fallback`);
    await page.locator('input[name=email]').fill('owner@example.test');
    if (theme === 'quiet_focus' || theme === 'prompt')
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
  });
