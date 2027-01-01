import { test, expect } from '@playwright/test';
import { fixture, propertyId } from './fixtures.js';

const base = {
  pilotOnly: true,
  today: '2027-01-01',
  balances: [],
  personal: [],
  records: [],
  forms: [],
  sheets: [],
};
const field = (key: string) => ({ key, type: 'text', optional: false });
const account = 'staff-account';
const area = 'People';
const file = 'approved-file';
test('HR can prepare but cannot silently publish numbers or change roles', async ({ page }) => {
  await fixture(page, 'accountant');
  const writes: string[] = [];
  const state = {
    ...base,
    sheets: [
      {
        area,
        title: 'Staff migration register',
        rows: [
          {
            login: account,
            name: 'Sample Team',
            position: 'Server',
            department: 'Cafe',
            role: 'waiter',
            windows: '2',
            status: 'Unlinked',
            directoryNumber: 'N101',
          },
          {
            login: 'other-account',
            name: 'Sample File',
            number: 'N102',
            status: 'Linked',
            fileId: file,
            role: 'runner',
            windows: '0',
          },
        ],
      },
    ],
    forms: [
      {
        area,
        kind: 'Employee',
        title: 'Employee files',
        description: 'Prepare a file',
        fields: [
          { ...field('login'), choices: [[account, 'Sample Team']] },
          ...['legalName', 'number', 'position', 'department'].map(field),
        ],
      },
      {
        area,
        kind: 'DirectoryNumber',
        title: 'Confirm directory number',
        description: 'Review link',
        fields: [
          { ...field('employee'), choices: [[file, 'Sample File']] },
          field('number'),
          field('reference'),
        ],
      },
    ],
  };
  await page.route('**/hotel-controls/*/people', (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().method());
    return route.fulfill({ json: state });
  });
  await page.goto('/people?propertyId=' + propertyId);
  await expect(page.getByText('Parallel payroll only.')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'People and payroll' })
    .getByRole('button', { name: 'People', exact: true })
    .click();
  const desk = page
    .locator('details')
    .filter({ has: page.getByText(/Staff migration centre/) })
    .first();
  await desk.locator('summary').first().click();
  const search = page.getByLabel('Filter staff migration');
  await search.fill('N101');
  await desk.getByRole('button', { name: 'Prepare file', exact: true }).click();
  const draft = page.locator('form[data-workforce-task="Employee"]');
  for (const [key, value] of Object.entries({
    number: 'N101',
    legalName: 'Sample Team',
    login: account,
    department: 'Cafe',
    position: 'Server',
  }))
    await expect(draft.locator('[name="' + key + '"]')).toHaveValue(value);
  await expect(search).toHaveCount(1);
  await search.fill('N102');
  await desk.getByRole('button', { name: 'Confirm directory number' }).click();
  const approval = page.locator('form[data-workforce-task="DirectoryNumber"]');
  await expect(approval.locator('[name="employee"]')).toHaveValue(file);
  await expect(approval.locator('[name="number"]')).toHaveValue('N102');
  await expect(approval.locator('[name="reference"]')).toHaveValue('');
  expect(writes).toEqual([]);
});

test('a payslip query opens the correct month for review without submitting', async ({ page }) => {
  await fixture(page, 'waiter');
  const state = {
    ...base,
    personal: [{ number: 'N105', period: '2026-04', net: '100.00' }],
    forms: [
      {
        kind: 'Request',
        area: 'Self service',
        title: 'Request',
        description: 'Contact HR',
        fields: [
          { ...field('requestType'), options: ['Payslip correction'] },
          { ...field('start'), type: 'date' },
          { ...field('end'), type: 'date' },
          field('reference'),
        ],
      },
    ],
  };
  const writes: string[] = [];
  await page.route('**/hotel-controls/*/people', (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().method());
    return route.fulfill({ json: state });
  });
  await page.goto('/people?propertyId=' + propertyId);
  await page
    .getByRole('navigation', { name: 'People and payroll' })
    .getByRole('button', { name: 'My Employment' })
    .click();
  await page.locator('summary').filter({ hasText: 'Estimated net NGN' }).click();
  await page.getByRole('button', { name: 'Query this payslip' }).click();
  const draft = page.locator('form[data-workforce-task="Request"]');
  await expect(draft.locator('[name="requestType"]')).toHaveValue('Payslip correction');
  await expect(draft.locator('[name="start"]')).toHaveValue('2026-04-01');
  await expect(draft.locator('[name="reference"]')).toHaveValue(/Payslip 2026-04/);
  await expect(page.getByLabel('Filter staff migration')).toHaveCount(0);
  expect(writes).toEqual([]);
});
