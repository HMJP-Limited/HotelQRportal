import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import {
  STAFF_ACCESS_GROUPS,
  STAFF_ACTION_ACCESS,
  STAFF_PORTAL_PAGES,
} from '../packages/contracts/src/staff-permissions.js';
import { adminFixture } from './administration-fixture.js';

test('compares page and action access, opens group details, and downloads the full matrix', async ({
  page,
}) => {
  const fixture = await adminFixture(page);
  await page.goto('/access/groups');
  await expect(
    page.getByRole('heading', { name: 'Staff Access Groups', exact: true }),
  ).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(1 + STAFF_ACCESS_GROUPS.length);
  const owner = table
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'View Super Admin access details' }) });
  const front = table
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'View Front desk access details' }) });
  // The hotel-wide owner has an explicit order-entry exception.
  expect(await owner.locator('td').allTextContents()).toEqual(Array(15).fill('Allowed'));
  expect(await front.locator('td').allTextContents()).toEqual([
    'Allowed',
    'Allowed',
    'Restricted',
    'Allowed',
    'Restricted',
    'Restricted',
    'Restricted',
    'Allowed',
    ...Array(6).fill('Restricted'),
    'Allowed',
  ]);
  await page.getByRole('button', { name: 'Management & admin', exact: true }).click();
  const rows = table.locator('tbody tr');
  expect((await rows.nth(0).locator('td').allTextContents()).at(-1)).toBe('Allowed');
  expect((await rows.nth(1).locator('td').allTextContents()).at(-1)).toBe('Restricted');
  await page.getByRole('button', { name: 'Key actions', exact: true }).click();
  const bar = table
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'View Bar team access details' }) });
  expect((await bar.locator('td').allTextContents()).slice(1, 3)).toEqual([
    'Restricted',
    'Allowed',
  ]);
  await page.getByRole('button', { name: 'View Bar team access details' }).click();
  const drawer = page.getByRole('dialog', { name: 'Bar team access', exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('whole-order acceptance and progression are restricted');
  await expect(drawer.getByRole('heading', { name: /Staff pages/ })).toContainText('3');
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'View Bar team access details' })).toBeFocused();
  await page.getByRole('searchbox', { name: 'Search access groups' }).fill('front_desk');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search access groups' }).fill('no-such-role');
  await expect(page.getByRole('heading', { name: 'No groups match your search' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download full matrix' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('hotelqr-staff-access-groups.csv');
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('Approve / reject expenses');
  expect(csv).toContain('Front desk');
  expect(csv).toContain('"hotel_manager","Operations","Manage operational staff","Allowed"');
  expect(csv).toContain('"hotel_manager","Reporting defaults","God View","Allowed"');
  expect(csv).toContain('"hotel_manager","Reporting defaults","Tax & Compliance","Restricted"');
  const rowsPerGroup = STAFF_PORTAL_PAGES.length + STAFF_ACTION_ACCESS.length + 17 + 4 + 6 + 1; // Greetings, reports, operating duties and QR Admin
  expect(csv.split('\r\n').filter((row) => row.includes('"Reporting defaults"'))).toHaveLength(
    STAFF_ACCESS_GROUPS.length * 4,
  );
  expect(csv.split('\r\n')).toHaveLength(1 + STAFF_ACCESS_GROUPS.length * rowsPerGroup);
  expect(csv).toContain('"group_admin","Staff page","Place an order","Allowed"');
  expect(csv).toContain('"supervisor","Staff page","Place an order","Restricted"');
  expect(csv).toContain('"front_desk","Staff page","Place an order","Allowed"');
  expect(csv).toContain('"runner","Staff page","Place an order","Restricted"');
  expect(fixture.writes).toEqual([]);
});

test('table, group panel and navigation remain usable across screen sizes', async ({ page }) => {
  test.setTimeout(120_000);
  await adminFixture(page);
  for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
    await page.goto('/access/groups');
    await expect(
      page.getByRole('heading', { name: 'Staff Access Groups', exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const scroller = page.getByRole('region', { name: 'Staff access comparison table' });
    await page
      .getByRole('button', { name: 'View Super Admin access details' })
      .scrollIntoViewIfNeeded();
    await scroller.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect(
      page.getByRole('button', { name: 'View Super Admin access details' }),
    ).toBeInViewport();
    await page.getByRole('button', { name: 'View Front desk access details' }).click();
    const drawer = page.getByRole('dialog', { name: 'Front desk access', exact: true });
    await expect(drawer).toBeVisible();
    expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(drawer).toContainText('no dedicated finance or manager page');
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: 'Daily operations', exact: true })
      .scrollIntoViewIfNeeded();
    if ([390, 1440].includes(width)) {
      expect(
        (
          await new AxeBuilder({ page })
            .include('.access-studio-page')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
      await scroller.evaluate((el) => {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      });
      await page.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        window.scrollTo(0, 0);
      });
      await page.screenshot({ path: `/tmp/hotelqr-access-groups-${width}.png` });
    }
  }
});

test('the admin menu and access navigation link to the reference page', async ({ page }) => {
  await adminFixture(page);
  await page.goto('/access/security');
  if (page.viewportSize()!.width < 700) {
    await page.getByRole('combobox', { name: 'Access & Audit page' }).selectOption('access/groups');
  } else {
    await page
      .getByRole('navigation', { name: 'Access and audit pages' })
      .getByRole('link', { name: 'Staff Access Groups', exact: true })
      .click();
  }
  await expect(page).toHaveURL(/\/access\/groups$/);
  await expect(
    page.getByRole('heading', { name: 'Staff Access Groups', exact: true }),
  ).toBeVisible();
});
test('groups can be inspected and duplicated without copying membership', async ({ page }) => {
  await adminFixture(page);
  await page.route('**/api/v1/admin/properties/*/access-groups', (r) =>
    r.fulfill({
      json: {
        groups: [
          {
            id: 'one',
            name: 'Birthday team',
            category: 'Management Team',
            primaryRoles: ['accountant'],
            members: ['first'],
            permissions: ['greetings.staff'],
            blocked: ['greetings.test'],
            enabled: true,
            parent: null,
            revision: 1,
          },
        ],
        members: [{ id: 'first', role: 'accountant', name: 'Member' }],
      },
    }),
  );
  await page.goto('/access/groups');
  await page.getByText('View access · Birthday team').click();
  await expect(page.locator('.cg-details')).toContainText('Blocked by Birthday team');
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.getByLabel('Group name')).toHaveValue('Birthday team copy');
  await expect(page.getByText('Staff assignments · 0')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toHaveValue(
    'Management Team',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByLabel('Duplicate built-in role').selectOption('supervisor');
  await expect(page.getByLabel('Group name')).toHaveValue('Shift Supervisor copy');
  await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toHaveValue(
    'Supervising Staff',
  );
  await expect(page.getByLabel('Shift Supervisor', { exact: true })).toBeChecked();
});
