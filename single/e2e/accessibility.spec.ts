import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signInStaff } from './support/staff-auth.js';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function expectNoWcagViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(
    results.violations,
    results.violations
      .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`)
      .join('\n'),
  ).toEqual([]);
}

test('guest menu and staff login have no automated WCAG A/AA violations', async ({ page }) => {
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await page.goto(menuUrl);
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expectNoWcagViolations(page);
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://localhost:3002/staff';
  await page.goto(`${staffBase}/login`);
  await expect(page.getByRole('heading', { name: 'HotelQR Staff' })).toBeVisible();
  await expectNoWcagViolations(page);
});

test('authenticated manager and privacy workspaces have no automated WCAG A/AA violations', async ({
  page,
}) => {
  await signInStaff(page);
  for (const workspace of [
    { link: 'Catalog & QR', heading: 'Catalog & QR' },
    { link: 'Kitchen', heading: 'Live tickets' },
    { link: 'Runner', heading: 'Delivery queue' },
    { link: 'Manager', heading: 'Service command' },
    { link: 'Privacy', heading: 'Privacy register' },
  ]) {
    await page.getByRole('link', { name: workspace.link, exact: true }).click();
    await expect(page.getByRole('heading', { name: workspace.heading })).toBeVisible();
    await expectNoWcagViolations(page);
  }
});
