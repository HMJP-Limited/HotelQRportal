import { test, expect } from '@playwright/test';
import { fixture, outletId, propertyId } from './fixtures.js';

for (const client of ['terminal', 'portal']) {
  test(
    'Shift reports keep staff, corrected receipts and the breakfast day • ' + client,
    async ({ page }, info) => {
      test.skip(client === 'terminal' && info.project.name === 'mobile');
      const { writes } = await fixture(page, 'waiter');
      if (client === 'terminal')
        await page.addInitScript(
          ({ propertyId }) => {
            Object.assign(window, {
              hotelPOS: {
                version: '1.0.0-rc.48.366',
                practice: false,
                read: (key: string) => sessionStorage.getItem(key),
                write: () => true,
                keys: () => [],
                printers: async () => [],
                jobs: async () => [],
                checkPrint: async () => [],
                onHeaderLayout: () => () => {},
                headerLayout: () => null,
                attention: async () => {},
                lock: () => {},
                onLock: () => () => {},
                print: async (bytes: ArrayBuffer) => 'Printed ' + bytes.byteLength + ' bytes',
              },
            });
            sessionStorage.setItem(
              'hotelqr.staff.user',
              JSON.stringify({
                id: 'fixture-owner',
                name: 'Fixture Owner',
                roles: [{ propertyId, role: 'waiter' }],
              }),
            );
          },
          { propertyId },
        );
      const day = '2026-12-30',
        zone = 'Africa/Lagos',
        from = day + 'T07:00:00Z',
        to = '2026-12-31T10:00:00Z';
      let detail = '';
      await page.route('**/shift-duty', (r) =>
        r.fulfill({
          json: {
            now: from,
            today: day,
            zone,
            state: 'active',
            outlets: [{ id: outletId, name: 'Pool' }],
            shift: { id: 'qa', startsAt: from, endsAt: to },
            extension: null,
          },
        }),
      );
      await page.route(/\/api\/v1\/staff\/pos-summary(?:[/?]|$)/, async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname.endsWith('options'))
          return route.fulfill({
            json: [
              {
                id: outletId,
                propertyId,
                name: 'Pool',
                zone,
                today: '2026-12-31',
                reportingDay: day,
                archive: [],
              },
            ],
          });
        if (u.searchParams.get('issue') === 'print')
          detail = u.searchParams.get('movementDetail') ?? '';
        return route.fulfill({
          json: {
            from,
            to,
            zone,
            timed: true,
            kind: 'X',
            scope: 'mine',
            property: 'Demo',
            operator: 'Sam',
            outlet: 'Pool',
            outletId,
            currency: 'NGN',
            paper: '76mm',
            issued: to,
            bills: [],
            receipts: [],
            splitFlows: [],
            unsoldItems: [],
            totals: {
              orders: 2,
              cancelled: 0,
              sales: 1400000,
              vat: 0,
              service: 0,
              credits: 0,
              outstanding: 0,
              cash: 0,
              transfer: 0,
              terminal: 1400000,
              online: 0,
              room: 0,
              payout: 0,
              refunded: 0,
              net: 1400000,
            },
            daily: {
              incoming: 0,
              incomingVat: 0,
              service: 0,
              breakfast: 1100000,
              breakfastDate: day,
              showBreakfast: true,
            },
            items: [
              {
                name: 'Flying Fish',
                qty: 2,
                amount: 300000,
                stock: {
                  before: 3,
                  added: 20,
                  after: 21,
                  sku: 'AA',
                  stockOutlet: 'Pool',
                  entries: [
                    { action: 'Received', staff: 'Lee', quantity: 24, at: from },
                    { action: 'Sold', staff: 'Sam', quantity: -2, at: from },
                    { action: 'Receipt correction', staff: 'System', quantity: -4, at: from },
                  ],
                },
              },
            ],
          },
        });
      });
      await page.goto('/summary?propertyId=' + propertyId + '&outletId=' + outletId);
      await expect(page.getByText('Breakfast · 30 Dec 2026', { exact: true }).first()).toBeVisible({
        timeout: 15000,
      });
      await page
        .locator('.report-view')
        .getByRole('button', { name: 'Items sold', exact: true })
        .click();
      const table = page.getByRole('table', { name: 'Items sold' });
      await expect(table).toContainText('Net received 20');
      await expect(table).toContainText('Sold -2 · Sam');
      await expect(table).toContainText('Original receipt +24 · Lee');
      await expect(table).toContainText('Receipt correction -4 · System');
      await table.getByText('View 3 movements').click();
      await expect(table.locator('time')).toHaveCount(3);
      const input = table.getByLabel('Physical count for Flying Fish');
      for (const [value, label] of [
        ['20', '1 short'],
        ['22', '1 over'],
        ['21', 'Matches expected stock'],
        ['-1', 'Enter whole units'],
      ] as const) {
        await input.fill(value);
        await expect(table.locator('output')).toHaveText(label);
      }
      await input.fill('21');
      if (client === 'terminal') {
        await page.locator('button[data-action="items"]').click();
        await expect(page.getByText(/Printed [0-9]+ bytes/)).toBeVisible();
        expect(detail).toBe('1');
      }
      expect(writes.filter((a) => a.path.includes('stock') || a.path.includes('summary'))).toEqual(
        [],
      );
    },
  );
}
