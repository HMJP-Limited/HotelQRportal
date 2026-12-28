import { test, expect } from '@playwright/test';
import { fixture, propertyId } from '../staff-workspaces-e2e/fixtures.js';
for (const [role, tasks] of [
  ['security', ['greetings.reports']],
  ['director', ['greetings.view', 'greetings.approve']],
  ['group_admin', ['greetings.view', 'greetings.staff']],
] as const)
  test('scoped greetings for ' + role, async ({ page }) => {
    await fixture(page, role);
    await page.route('**/api/v1/staff/my-page-access', (r) =>
      r.fulfill({ json: { grants: [{ propertyId, tasks }], properties: [] } }),
    );
    await page.route('**/api/v1/greetings/' + propertyId, (r) =>
      r.fulfill({
        json: {
          rights: tasks,
          mode: 'test',
          zone: 'Africa/Lagos',
          today: '2026-12-28',
          calendar: [{ Christmas: '2027-12-25' }],
          staff: [],
          results: [],
          campaigns: [],
          contacts: [],
          personal: [],
          confirm: [],
          other: [],
        },
      }),
    );
    await page.route('**/api/v1/staff/page-access/**', (r) =>
      r.fulfill({
        json: {
          groups: [],
          assignments: [
            {
              id: 'assignment',
              name: 'Hotel clerk',
              role: 'security',
              tasks: [],
              outletId: null,
              expiry: {},
              revision: 0,
            },
          ],
        },
      }),
    );
    await page.goto('/greetings?propertyId=' + propertyId);
    await expect(page.locator('.gd')).toBeVisible();
    await expect(page.locator('.gd-tabs')).not.toContainText('Compose');
    if (role === 'security') {
      await expect(page.locator('.gd-tabs button')).toHaveCount(1);
      await expect(page.locator('.gd')).toContainText('Individual delivery history');
      await expect(page.locator('.gd')).not.toContainText('CSV');
    }
    if (role === 'director') await expect(page.locator('.gd-tabs')).toContainText('Campaigns');
    if (role === 'group_admin') {
      await page.getByRole('button', { name: 'Page access' }).click();
      await page.getByRole('button', { name: 'Individual access' }).click();
      await page.getByRole('button', { name: /Hotel clerk/ }).click();
      await expect(page.locator('.page-access fieldset input[type="checkbox"]')).toHaveCount(17);
      await page.getByLabel('Review masked delivery results').check();
      await expect(page.getByLabel('Schedule approved campaigns')).not.toBeChecked();
    }
  });
