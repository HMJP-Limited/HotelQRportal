import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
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
  const menuUrl = process.env.E2E_MENU_URL;
  if (!menuUrl) throw new Error('E2E_MENU_URL is required');
  await gotoNamedPage(page, menuUrl, page.getByRole('heading', { level: 1, name: 'Menu' }));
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
    page.getByRole('heading', { name: 'Staff Portal' }),
  );
  await expect(page.getByRole('heading', { name: 'Staff Portal' })).toBeVisible();
  await expectNoWcagViolations(page);
});

test('authenticated manager and privacy workspaces have no automated WCAG A/AA violations', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInStaff(page);
  for (const workspace of [
    { link: 'Outlet Management', heading: 'Outlet Management' },
    { link: 'Restaurant setup', heading: 'Menu structure & floor plan' },
    { link: 'Finance', heading: 'Finance & closeout' },
    { link: 'Kitchen', heading: 'Live tickets' },
    { link: 'Runner', heading: 'Delivery queue' },
    { link: 'Manager', heading: 'Service command' },
    { link: 'Privacy', heading: 'Privacy register' },
    { link: 'Staff team', heading: 'Staff team' },
    { link: 'Security', heading: 'Security' },
  ]) {
    await openStaffWorkspace(page, workspace.link);
    await expect(page.getByRole('heading', { name: workspace.heading })).toBeVisible();
    await expectNoWcagViolations(page);
  }
});
