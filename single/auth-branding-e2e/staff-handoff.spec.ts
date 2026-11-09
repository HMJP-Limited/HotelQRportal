import { test, expect } from '@playwright/test';
import { fixture } from '../staff-workspaces-e2e/fixtures.js';
test('brand management is absent from staff navigation and old links hand off to QR Admin', async ({
  page,
}) => {
  await fixture(page, 'group_admin');
  await page.route('**/api/v1/auth/sso/status', (route) =>
    route.fulfill({
      json: {
        enabled: false,
        issuer: null,
        label: 'Company sign-in',
        theme: 'hospitality_sand',
        hotelName: 'Ternopil Test Hotel',
        adminOrigin: 'https://qr-admin.example.test',
        badgeEnabled: true,
        passkeyEnabled: true,
      },
    }),
  );
  await page.goto('/management/brand');
  await expect(
    page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open QR Admin', exact: true })).toHaveAttribute(
    'href',
    'https://qr-admin.example.test/settings/brand',
  );
  await expect(page.getByRole('link', { name: 'Brand Settings', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit brand identity & colours' })).toHaveCount(0);
});
