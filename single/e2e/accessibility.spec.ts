import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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

  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://hotelqrportal-staff:3002';
  await page.goto(`${staffBase}/login`);
  await expect(page.getByRole('form', { name: 'Staff sign in' })).toBeVisible();
  await expectNoWcagViolations(page);

  await page.goto(`${staffBase}/setup`);
  await expect(page.getByRole('heading', { name: 'Create hotel super admin' })).toBeVisible();
  await expectNoWcagViolations(page);
});

test('authenticated manager and privacy workspaces have no automated WCAG A/AA violations', async ({
  page,
}) => {
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://hotelqrportal-staff:3002';
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const accessToken = process.env.E2E_STAFF_ACCESS_TOKEN;
  const userJson = process.env.E2E_STAFF_USER;
  test.skip(
    (!email || !password) && (!accessToken || !userJson),
    'Bootstrap credentials or a staff test session are required',
  );

  await page.goto(`${staffBase}/login`);
  if (accessToken && userJson) {
    await page.evaluate(
      ({ token, user }) => {
        sessionStorage.setItem('hotelqr.staff.access', token);
        localStorage.setItem('hotelqr.staff.session', '1');
        localStorage.setItem('hotelqr.staff.user', user);
      },
      { token: accessToken, user: userJson },
    );
    await page.goto(`${staffBase}/`);
  } else {
    await page.getByLabel('Email').fill(email!);
    await page.getByLabel('Password').fill(password!);
    await page.getByRole('button', { name: 'Sign in' }).click();
  }
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();

  for (const workspace of [
    { link: 'Catalog & QR', heading: 'Catalog & QR' },
    { link: 'Restaurant setup', heading: 'Menu structure & floor plan' },
    { link: 'Finance', heading: 'Finance & closeout' },
    { link: 'Kitchen', heading: 'Live tickets' },
    { link: 'Runner', heading: 'Delivery queue' },
    { link: 'Manager', heading: 'Service command' },
    { link: 'Privacy', heading: 'Privacy register' },
    { link: 'Staff team', heading: 'Staff team' },
    { link: 'Security', heading: 'Security' },
  ]) {
    await page.getByRole('link', { name: workspace.link, exact: true }).click();
    await expect(page.getByRole('heading', { name: workspace.heading })).toBeVisible();
    await expectNoWcagViolations(page);
  }
});
