import { test, expect } from '@playwright/test';
import { accessFixture, secondStaffId } from './access-fixture.js';
import { staffId } from './administration-fixture.js';

test('reviews access flags and compares duties without changing staff records', async ({
  page,
}) => {
  await accessFixture(page);
  const person = {
    status: 'active',
    expiry: [],
    last: null,
    additional: [],
    enrolled: false,
    invitedUntil: null,
  };
  await page.route('**/admin/properties/*/access-health', (r) =>
    r.fulfill({
      json: [
        {
          ...person,
          name: 'Alex Morgan',
          id: staffId,
          required: true,
          roles: ['manager'],
          flags: ['Check MFA enrolment'],
        },
        {
          ...person,
          name: 'Jamie Rivers',
          id: secondStaffId,
          required: false,
          roles: ['runner'],
          flags: [],
        },
      ],
    }),
  );
  await page.route('**/admin/properties/*/access-review/*', (r) =>
    r.fulfill({
      json: {
        access: {
          outlets: [],
          entries: r.request().url().endsWith(staffId)
            ? [{ area: 'Finance', label: 'Journal', additional: false }]
            : [],
        },
      },
    }),
  );
  await page.goto('/access/staff');
  const panel = page.locator('.access-health');
  await panel.getByText(/Access review · MFA/).click();
  await expect(panel.getByText('Check MFA enrolment')).toBeVisible();
  await panel.getByText('Compare effective permissions').click();
  const selectors = panel.locator('select');
  await selectors.first().selectOption(staffId);
  await selectors.last().selectOption(secondStaffId);
  await expect(panel.getByText('Finance · Journal · Property')).toBeVisible();
  await expect(panel.getByText('Role', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
