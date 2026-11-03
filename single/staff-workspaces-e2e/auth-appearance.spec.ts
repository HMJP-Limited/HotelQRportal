import { test, expect } from '@playwright/test';
import { fixture } from './fixtures.js';
for (const role of ['group_admin', 'runner', 'property_admin'])
  test(`${role}: authentication appearance moved to QR Admin without exposing an editor`, async ({
    page,
  }) => {
    const f = await fixture(page, role);
    await page.goto('/settings/appearance');
    await expect(
      page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open QR Admin', exact: true }).last(),
    ).toHaveAttribute('href', 'https://qr-admin.example.test/settings/appearance');
    await expect(page.locator('.auth-theme-settings')).toHaveCount(0);
    expect(f.writes).toEqual([]);
  });
