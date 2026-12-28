import { test, expect } from '@playwright/test';
import { hotelManagerTasks } from '../packages/contracts/src/staff-tasks.js';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
test('General Manager logs a private guest complaint and filters follow-up work', async ({
  page,
}) => {
  await fixture(page, 'hotel_manager');
  await page.route('**/api/v1/staff/my-page-access', (r) =>
    r.fulfill({ json: { grants: [{ propertyId, tasks: hotelManagerTasks }], properties: [] } }),
  );
  const rows = [
    {
      id: '1',
      kind: 'handover',
      title: 'Collect linen',
      status: 'open',
      at: new Date().toISOString(),
      detail: 'Service desk',
      outletId,
    },
  ];
  let saved;
  await page.route('**/api/v1/staff/desks/*/shift-handover', (r) => {
    if (r.request().method() === 'POST') {
      const body = r.request().postDataJSON();
      saved = body;
      rows.push({
        ...rows[0],
        id: '2',
        kind: 'guest_complaint',
        title: body.title,
        detail: body.note,
      });
      return r.fulfill({ json: { id: '2' } });
    }
    return r.fulfill({
      json: {
        property: 'Test',
        zone: 'Africa/Lagos',
        today: '2026-12-28',
        outlets: [{ id: outletId, name: 'Palm Court' }],
        rows,
        mine: 'fixture-owner',
        people: { [outletId]: [] },
      },
    });
  });
  await page.goto('/shift-handover?propertyId=' + propertyId);
  await page.getByRole('button', { name: 'New handover or complaint' }).click();
  const modal = page.locator('dialog[open]');
  await modal.getByLabel('Guest complaint', { exact: true }).check();
  await modal.getByLabel('Subject').fill('Late breakfast');
  await modal.locator('[name=note]').fill('Review the meal delivery delay.');
  await modal.getByRole('button', { name: 'Share handover' }).click();
  await expect(page.getByText('Late breakfast', { exact: true })).toBeVisible();
  expect(saved).toMatchObject({ action: 'handover', complaint: true, outlet: outletId });
  await page.getByLabel('Type', { exact: true }).selectOption('guest_complaint');
  await expect(page.getByText('Collect linen')).toHaveCount(0);
  await expect(page.getByText('Late breakfast', { exact: true })).toBeVisible();
});
