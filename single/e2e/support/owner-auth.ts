import { expect, type Page } from '@playwright/test';
import { fixtureStaffMfaCode } from './staff-auth.js';

/** Sign in through the owner UI after enrolling the disposable staff fixture. */
export async function signInOwner(page: Page) {
  const origin = process.env.E2E_OWNER_BASE_URL;
  if (
    !origin ||
    !['hotelqr-ci-owner', 'hotelqr-docs-owner', 'hotelqrportal-owner'].includes(
      new URL(origin).hostname,
    )
  )
    throw new Error('Owner sign-in requires a local test fixture origin');
  await page.goto(`${origin}/login`);
  await page.locator('input[name="email"]').fill(process.env.BOOTSTRAP_ADMIN_EMAIL!);
  await page.locator('input[name="password"]').fill(process.env.BOOTSTRAP_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Continue securely', exact: true }).click();
  await expect(page.locator('input[name="mfaCode"]')).toBeVisible();
  await page
    .locator('input[name="mfaCode"]')
    .fill(
      await fixtureStaffMfaCode(
        process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!,
        process.env.BOOTSTRAP_ADMIN_EMAIL!,
      ),
    );
  await page.getByRole('button', { name: /^(Continue securely|Verify and sign in)$/ }).click();
  await page.waitForURL((url) => !url.pathname.includes('login'));
}
