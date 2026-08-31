import { expect, test } from '@playwright/test';

test('M-1 guest scans, filters, switches language, and opens item detail', async ({ page }) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');

  await page.goto(menuUrl);
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();

  await page.getByText('Filters', { exact: true }).click();
  const veganFilter = page.locator('form').getByLabel('Vegan');
  await page.locator('form').getByText('Vegan', { exact: true }).click();
  await expect(veganFilter).toBeChecked();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/dietary=vegan/);
  await expect(page.getByRole('heading', { name: 'Smoky jollof rice' })).toBeVisible();

  await page.getByLabel('Language').selectOption('pcm');
  await expect(page).toHaveURL(/lang=pcm/);
  await expect(page.getByRole('heading', { level: 1, name: 'Food menu' })).toBeVisible();

  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Smoky jollof rice' }) })
    .getByRole('link', { name: /(?:View|See) details/i })
    .click();
  await expect(page).toHaveURL(/\/menu\/item\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Smoky jollof rice' })).toBeVisible();
});

test('M-1 staff can authenticate and open the catalog workspace', async ({ page }) => {
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://localhost:3002/staff';
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Bootstrap staff credentials are required');

  await page.goto(`${staffBase}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();

  await page.getByRole('link', { name: 'Catalog & QR' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Catalog & QR' })).toBeVisible();
  await expect(page.locator('select').first()).toContainText('Performance Fixture Hotel');
});
