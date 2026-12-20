import { test, expect } from '@playwright/test';
import { fixture, outletId } from './fixtures.js';
for (const role of ['runner', 'manager'])
  test(
    'department print register permissions and paper confirmation for ' + role,
    async ({ page }) => {
      await fixture(page, role);
      const path = '**/api/v1/staff/outlets/' + outletId + '/departments';
      const job = {
        job: '33333333-3333-4333-8333-333333333333',
        requestId: '11111111-1111-4111-8111-111111111111',
        station: 'Housekeeping',
        team: 'housekeeping',
        created: new Date().toISOString(),
        state: 'submitted',
        original: true,
        ordinal: 1,
        canReview: role === 'manager',
      };
      await page.route(path + '/jobs?*', (r) => r.fulfill({ json: [job] }));
      await page.route(path + '/result', (r) => {
        expect(r.request().postDataJSON()).toEqual({
          job: job.job,
          request: job.requestId,
          team: job.team,
          action: 'confirmed',
        });
        job.state = 'confirmed';
        return r.fulfill({ json: { state: job.state } });
      });
      await page.route(path + '/ledger?*', (r) =>
        r.fulfill({
          json: [
            {
              id: '1',
              number: 'Order 123',
              teams: job.team,
              services: '1000',
              currency: 'NGN',
              total: 2500,
              captured: '1000',
              cash: '1500',
              refunds: '50',
              payouts: '20',
            },
          ],
        }),
      );
      await page.goto('/runner');
      await page.locator('#runner-requests-tab').click();
      const panel = page.locator('.service-register');
      await panel.locator('summary').click();
      await expect(panel.getByText('Original 1 · submitted')).toBeVisible();
      const button = panel.getByText('Paper confirmed');
      const ledger = panel.getByText('View service ledger');
      if (role === 'runner') {
        await expect(button).toHaveCount(0);
        await expect(ledger).toHaveCount(0);
      } else {
        page.once('dialog', (d) => void d.accept());
        await button.click();
        await expect(panel.getByText('Original 1 · confirmed')).toBeVisible();
        await expect(button).toHaveCount(0);
        await ledger.click();
        await expect(panel.getByText(/Difference.*0\.70/)).toBeVisible();
      }
      expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBeTruthy();
    },
  );
