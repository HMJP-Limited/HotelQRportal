import { test, expect } from '@playwright/test';
import { adminFixture } from './administration-fixture.js';
test('Staff Management is a standalone menu item immediately after Finance and remains searchable', async ({
  page,
}) => {
  await adminFixture(page);
  await page.goto('/access/security');
  const mobile = await page.getByRole('button', { name: 'Menu', exact: true }).isVisible();
  if (mobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const sidebar = mobile
    ? page.getByRole('dialog', { name: 'QR Admin menu', exact: true })
    : page.getByRole('complementary', { name: 'QR Admin sidebar', exact: true });
  const navigation = sidebar.getByRole('navigation', {
    name: 'Hotel Super Admin navigation',
    exact: true,
  });
  const labels = await navigation.getByRole('link').allTextContents();
  const finance = labels.findIndex((label) => label.trim() === 'Finance');
  expect(labels[finance + 1].trim()).toBe('Staff Management');
  await expect(navigation.getByRole('link', { name: 'Staff Management', exact: true })).toHaveCount(
    1,
  );
  await navigation.getByRole('button', { name: 'Access & Audit', exact: true }).click();
  await expect(
    navigation.getByRole('link', { name: 'Staff Management', exact: true }),
  ).toBeVisible();
  await navigation.getByRole('link', { name: 'Staff Management', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Staff team', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).not.toContainText(
    'Access & Audit',
  );
  if (mobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(
    navigation.getByRole('button', { name: 'Access & Audit', exact: true }),
  ).toHaveAttribute('aria-expanded', 'false');
  await sidebar.getByRole('searchbox').fill('Staff Management');
  await expect(
    navigation.getByRole('link', { name: 'Staff Management', exact: true }),
  ).toBeVisible();
  await page.goto('/configuration');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Manage staff/ }).first()).toBeVisible();
});
