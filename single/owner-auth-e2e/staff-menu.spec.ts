import { test, expect } from '@playwright/test';
import { adminFixture } from './administration-fixture.js';
test('Staff Management is pinned in Quick Access and remains searchable', async ({ page }) => {
  await adminFixture(page);
  await page.goto('/access/security');
  const mobile = test.info().project.name === 'mobile';
  if (mobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const sidebar = mobile
    ? page.getByRole('dialog', { name: 'QR Admin menu', exact: true })
    : page.getByRole('complementary', { name: 'QR Admin sidebar', exact: true });
  const navigation = sidebar.getByRole('navigation', {
    name: 'Hotel Super Admin navigation',
    exact: true,
  });
  const pinned = navigation
    .getByRole('region', { name: 'Quick Access' })
    .getByRole('link', { name: 'Staff Management', exact: true });
  await expect(pinned).toHaveAttribute('href', '/access/staff');
  const access = navigation.getByRole('region', { name: 'Access & Audit' });
  await expect(access).toBeVisible();
  await expect(access.getByRole('link', { name: 'Staff Management', exact: true })).toHaveCount(0);
  await pinned.click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Staff team', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/access\/staff$/);
  if (mobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(pinned).toHaveAttribute('aria-current', 'page');
  await sidebar.getByRole('searchbox').fill('Staff Management');
  await expect(
    navigation.getByRole('link', { name: 'Staff Management', exact: true }),
  ).toBeVisible();
  await page.goto('/configuration');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Manage staff/ }).first()).toBeVisible();
});
