import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, navigate, propertyId, outletId, dishId } from './fixtures.js';

test('focused pages, grouped navigation and legacy catalog redirect', async ({
  page,
}, testInfo) => {
  const f = await fixture(page);
  await page.goto('/catalog');
  await expect(page).toHaveURL(/\/management\/outlets$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Outlet Management' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
  await expect(page.getByText('Palm Court', { exact: true })).toBeVisible();
  if (process.env.STAFF_WORKSPACE_SCREENSHOTS)
    await page.screenshot({
      path: `/tmp/hotelqr-workspace-${testInfo.project.name}.png`,
      fullPage: true,
    });
  await expect(
    page.locator('nav summary').filter({ hasText: /^(Settings|Payment Settings|Access & audit)$/ }),
  ).toHaveCount(0);
  await navigate(page, 'Management', 'Print QR Cards');
  await expect(page.getByRole('heading', { level: 1, name: 'Print QR Cards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create dish' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('drawer preserves values on failure, traps focus and closes after successful retry', async ({
  page,
}, testInfo) => {
  const f = await fixture(page);
  await page.goto('/management/outlets');
  const trigger = page.getByRole('button', { name: 'Add outlet', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Add outlet' });
  if (process.env.STAFF_WORKSPACE_SCREENSHOTS)
    await page.screenshot({
      path: `/tmp/hotelqr-drawer-${testInfo.project.name}.png`,
      fullPage: true,
    });
  await dialog.getByLabel('Outlet name', { exact: true }).fill('Garden bar');
  await dialog.getByRole('button', { name: 'Save outlet' }).click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  await expect(dialog.getByLabel('Outlet name', { exact: true })).toHaveValue('Garden bar');
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Discard your unsaved changes?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog.getByLabel('Outlet name', { exact: true })).toHaveValue('Garden bar');
  await dialog.getByRole('button', { name: 'Save outlet' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Garden bar', { exact: true })).toBeVisible();
  await expect(trigger).toBeFocused();
  expect(f.writes).toHaveLength(2);
});

test('destinations require confirmation and dish edits use the existing record', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/management/destinations');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(f.writes).toHaveLength(0);
  await page.keyboard.press('Escape');
  await navigate(page, 'Product Catalogue', 'All Products');
  await page.getByRole('button', { name: 'Open Product Studio' }).click();
  await page.getByRole('button', { name: 'Product details', exact: true }).click();
  const editor = page.locator('.dish-editor');
  await expect(editor.getByLabel('Product name')).toHaveValue('Jollof rice');
  await editor.getByLabel('Product name').fill('Smoky jollof');
  await editor.getByRole('button', { name: 'Save product' }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    method: 'PUT',
    path: `/api/v1/admin/menu-items/${dishId}`,
    body: { baseNameI18n: { en: 'Smoky jollof' }, sku: 'RICE' },
  });
});

test('payment settings moved to QR Admin without loading or mutating integrations', async ({
  page,
}) => {
  const f = await fixture(page);
  for (const path of ['/payments/providers', '/payments/firs', '/payments/room-charges']) {
    await page.goto(path);
    await expect(
      page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open QR Admin', exact: true }).last(),
    ).toHaveAttribute('href', `https://qr-admin.example.test${path}`);
  }
  expect(f.writes).toEqual([]);
  expect(f.reads.some((p) => p.includes('/integrations'))).toBe(false);
});

test('property changes clear old outlet actions and QR results', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/management/qr-cards');
  await page.getByRole('button', { name: 'Prepare print batch' }).click();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await expect(
    page.getByText('Create an outlet in Outlet Management to use this page.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download print-ready PDF' })).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({ outletId, type: 'table' });
});

test('non-admin roles cannot open settings or make admin registry requests', async ({ page }) => {
  const f = await fixture(page, 'waiter');
  await page.goto('/settings/general');
  await expect(
    page.getByRole('heading', { name: 'This page has moved to QR Admin' }),
  ).toBeVisible();
  expect(f.reads).not.toContain('/api/v1/admin/properties');
});

test('critical lists and editors meet automated accessibility checks', async ({ page }) => {
  await fixture(page);
  await page.goto('/management/outlets');
  await expect(page.getByText('Palm Court', { exact: true })).toBeVisible();
  let result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations).toEqual([]);
  await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
  result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations).toEqual([]);
});
