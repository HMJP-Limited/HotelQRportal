import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signInOwner } from './support/owner-auth.js';
import { signInStaff } from './support/staff-auth.js';
import { gotoNamedPage, openStaffWorkspace } from './support/navigation.js';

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
  test.setTimeout(60_000);
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.locator('.guest-menu-hero h1'));
  await expect(page).toHaveURL(/\/menu(?:\?|$)/);
  await expectNoWcagViolations(page);
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://hotelqrportal-staff:3002';
  await gotoNamedPage(
    page,
    `${staffBase}/login`,
    page.getByRole('form', { name: 'Staff sign in' }),
  );
  await expect(page.getByRole('form', { name: 'Staff sign in' })).toBeVisible();
  await expectNoWcagViolations(page);

  await gotoNamedPage(
    page,
    `${staffBase}/setup`,
    page.getByRole('link', { name: /Continue to staff sign in/ }),
  );
  await expect(page.getByRole('link', { name: /Continue to staff sign in/ })).toBeVisible();
  await expectNoWcagViolations(page);
});

test('authenticated manager and privacy workspaces have no automated WCAG A/AA violations', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInStaff(page);
  for (const workspace of [
    { link: 'Outlet Management', heading: 'Outlet Management' },
    { link: 'Restaurant setup', heading: 'Restaurant Setup' },
    { link: 'Finance', heading: 'Finance & closeout' },
    { link: 'Kitchen', heading: 'Kitchen display' },
    { link: 'Runner', heading: 'Delivery queue' },
    { link: 'Manager', heading: 'Service management' },
    { link: 'My account security', heading: 'Account Security' },
  ]) {
    await openStaffWorkspace(page, workspace.link);
    await expect(
      page.getByRole('heading', { level: 1, name: workspace.heading, exact: true }),
    ).toBeVisible();
    await expectNoWcagViolations(page);
  }
  await signInOwner(page);
  for (const [path, title] of [
    ['/access/privacy', 'Privacy register'],
    ['/access/staff', 'Staff team'],
    ['/access/security', 'Account Security'],
  ]) {
    await page.goto(`${process.env.E2E_OWNER_BASE_URL}${path}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expectNoWcagViolations(page);
  }
});
