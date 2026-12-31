import { test, expect } from '@playwright/test';
import { fixture, propertyId, outletId } from './fixtures.js';
for (const role of ['accountant', 'manager', 'hotel_manager', 'director', 'group_admin'])
  test(role + ' previews and confirms a shift correction', async ({ page }) => {
    await fixture(page, role);
    await page.route('**/oversight/*/directory', (route) =>
      route.fulfill({ json: [{ id: propertyId, name: 'QA Hotel' }] }),
    );
    const day = '2026-12-30',
      now = day + 'T12:00:00Z';
    const transactions = {
      orders: 2,
      net: 14000,
      sales: 15000,
      outstanding: 1000,
      payments: 1,
      stock: 5,
      refunded: 0,
      open: 0,
      paid: 1,
      cancelled: 0,
      pending: 1,
      partial: 0,
      split: 0,
      other: 0,
    };
    const board = {
      day,
      today: day,
      zone: 'Africa/Lagos',
      now,
      currency: 'NGN',
      page: 1,
      pages: 1,
      count: 1,
      stats: { all: 1, active: 0, upcoming: 0, ended: 1, pending: 0 },
      candidates: [
        {
          assignment: 'abc',
          staff: 'Sample staff',
          role: 'cashier',
          outlet: outletId,
          label: 'Restaurant',
        },
      ],
      rows: [
        {
          staff: 'Sample staff',
          outlet: 'Restaurant',
          role: 'cashier',
          startsAt: day + 'T08:00:00Z',
          endsAt: day + 'T11:00:00Z',
          updatedAt: now,
          state: 'ended',
          id: 'shift',
          extension: null,
          transactions,
          canBackdate: true,
        },
      ],
    };
    let commits = 0;
    await page.route(/\/api\/v1\/staff\/oversight\/[^/]+\/staff-shifts/, (route) => {
      if (route.request().method() === 'GET' && route.request().url().includes('/api/'))
        return route.fulfill({ json: board });
      if (route.request().method() !== 'POST') return route.fallback();
      const body = route.request().postDataJSON();
      if (body.confirm) {
        expect(body.confirm.review).toBe('abc');
        commits++;
        return route.fulfill({ json: { saved: true } });
      }
      return route.fulfill({
        json: {
          preview: {
            review: 'abc',
            staff: 'Sample staff',
            before: transactions,
            after: { ...transactions, orders: 3 },
            changed: [],
            issued: 1,
            verified: 1,
          },
        },
      });
    });
    await page.goto('/staff-shifts?propertyId=' + propertyId);
    await page.getByRole('button', { name: 'Create Missing Shift' }).click();
    await page.getByRole('dialog').getByRole('combobox').selectOption('0');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Backdate Shift' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Shift start').fill(day + 'T07:00');
    await dialog.getByLabel('Reason').fill('Correct clock');
    await dialog.getByText('Preview impact').click();
    await expect(dialog.getByText('Impact preview', { exact: false })).toBeVisible();
    expect(commits).toBe(0);
    await dialog.getByRole('button', { name: 'Confirm and save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(commits).toBe(1);
  });
