import { test, expect } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

test('scanning a slip is read-only and only an unpaid order opens payment review', async ({
  page,
}) => {
  await fixture(page, 'cashier');
  await page.route('**/apps/api/**', (r) => r.continue());
  await page.route('**/api/v1/**/shift-duty*', (r) =>
    r.fulfill({
      json: {
        outlets: [{ id: outletId, name: 'Inner Bar' }],
        state: 'active',
        zone: 'Africa/Lagos',
        now: new Date().toISOString(),
        shift: {
          id: propertyId,
          startsAt: new Date().toISOString(),
          endsAt: new Date(Date.now() + 3600000).toISOString(),
        },
      },
    }),
  );
  await page.route('**/api/v1/staff/assisted-orders/outlets', (r) =>
    r.fulfill({
      json: [{ id: outletId, propertyId, name: 'Inner Bar', property: 'Test Hotel', open: true }],
    }),
  );
  await page.route('**/api/v1/staff/properties/*/my-shifts', (r) =>
    r.fulfill({ json: { outlets: [] } }),
  );
  const base = '**/api/v1/staff/outlets/' + outletId;
  const bill = {
    id: '44444444-4444-4444-8444-444444444444',
    number: 'SCAN-123',
    record: '0001',
    total: 123000,
    due: 123000,
    status: 'placed',
    method: 'manual_pos',
    currency: 'NGN',
    enabled: ['manual_pos'],
    dueMinor: 123000,
    revision: 1,
  };
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && /payment|collections|till/.test(req.url()))
      writes.push(req.url());
  });
  await page.route(base + '/till?*', (r) => r.fulfill({ json: { orders: [], currency: 'NGN' } }));
  await page.route(base + '/collections', (r) =>
    r.fulfill({ json: { methods: [], terminals: [] } }),
  );
  await page.route(base + '/manual-payments?*', (r) =>
    r.fulfill({ json: r.request().url().includes('SCAN-123') ? [bill] : [] }),
  );
  await page.route(base + '/manual-payments/method?number=SCAN-123', (r) =>
    r.fulfill({ json: bill }),
  );
  await page.route(base + '/collections/lookup?code=HQA5199E3C5A6E4F58', (r) =>
    r.fulfill({ json: { ...bill, number: 'PAID', due: 0 } }),
  );
  await page.route(base + '/collections/lookup?code=11896713872728280920', (r) =>
    r.fulfill({ json: bill }),
  );
  await page.goto('/assisted-orders/cashier?outletId=' + outletId);
  await page.getByText('Scan Guest Check or Sales Receipt').click();
  const input = page.getByLabel('Slip barcode or QR code');
  const review = page.getByRole('button', { name: 'Review payment', exact: true });
  await input.fill('HQA5199E3C5A6E4F58');
  await input.press('Enter');
  await expect(page.getByText(/No balance due/)).toBeVisible();
  await expect(review).toHaveCount(0);
  await input.fill('11896713872728280920');
  await input.press('Enter');
  await review.click();
  await expect(page).toHaveURL(/bill=SCAN-123/);
  await expect(page.getByText(/Confirm only after POS approval/)).toBeVisible();
  expect(writes).toEqual([]);
});

test('a cashier cannot dismiss the shift lock or continue past expiry', async ({ page }) => {
  await fixture(page, 'cashier');
  await page.route('**/apps/api/**', (r) => r.continue());
  const start = Date.now(),
    base = {
      today: '2026-12-28',
      zone: 'Africa/Lagos',
      outlets: [{ id: outletId, name: 'Inner Bar' }],
    };
  let state = 'unstarted';
  const shift = {
    id: propertyId,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 3600000).toISOString(),
  };
  await page.route(/\/api\/v1\/staff\/properties\/[^/]+\/shift-duty/, (r) => {
    if (r.request().url().endsWith('/preview'))
      return r.fulfill({ json: { ...shift, name: 'Assigned shift' } });
    if (r.request().url().endsWith('/start')) state = 'active';
    const result = {
      ...base,
      now: new Date(start + 3598000).toISOString(),
      state,
      shift: state === 'unstarted' ? null : shift,
    };
    if (state === 'active') state = 'ended';
    return r.fulfill({ json: result });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Close shift notice' }).click();
  await expect(page.locator('#staff-page-content')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start shift', exact: true }).click();
  await page.getByText('Preview shift hours').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start shift', exact: true }).click();
  await expect(page.locator('#staff-page-content')).toHaveCount(1);
  await expect(page.getByText('Shift ended', { exact: true })).toBeVisible();
  await expect(page.locator('#staff-page-content')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request extension' })).toBeVisible();
});

test('shift lock shows pending and declined decisions until a verified extension', async ({
  page,
}) => {
  await fixture(page, 'cashier');
  await page.route('**/apps/api/**', (r) => r.continue());
  await page.setViewportSize({ width: 360, height: 640 });
  let status = 'pending';
  await page.route('**/api/v1/staff/properties/*/shift-duty', (r) =>
    r.fulfill({
      json: {
        today: '2026-12-28',
        zone: 'Africa/Lagos',
        outlets: [{ id: outletId, name: 'Inner Bar' }],
        now: '2026-12-28T09:10:00Z',
        state: status === 'approved' ? 'active' : 'ended',
        shift: {
          id: propertyId,
          startsAt: '2026-12-27T07:00:00Z',
          endsAt: status === 'approved' ? '2026-12-28T11:00:00Z' : '2026-12-28T09:00:00Z',
        },
        extension: {
          status,
          requestedEnd: '2026-12-28T11:00:00Z',
          decisionReason: status === 'declined' ? 'Handover complete' : undefined,
        },
      },
    }),
  );
  await page.goto('/');
  await expect(page.getByText('Extension awaiting approval')).toBeVisible();
  await expect(page.getByText(/27 Dec 2026, 08:00/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request extension' })).toHaveCount(0);
  await expect(page.locator('#staff-page-content')).toHaveCount(0);
  expect(await page.locator('.shift-gate').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  status = 'declined';
  await page.getByRole('button', { name: 'Check status' }).click();
  await expect(page.getByText(/Handover complete/)).toBeVisible();
  await page.getByRole('button', { name: 'Request extension' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#staff-page-content')).toHaveCount(0);
  status = 'approved';
  await page.getByRole('button', { name: 'Check status' }).click();
  await expect(page.locator('#staff-page-content')).toHaveCount(1);
  await expect(page.locator('.shift-gate')).toHaveCount(0);
});
