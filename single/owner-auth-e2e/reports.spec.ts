import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
const runId = '55555555-5555-4555-8555-555555555555';
const run = {
  id: runId,
  propertyId,
  title: 'October hotel finance',
  pack: 'finance',
  frequency: 'monthly',
  timeZone: 'Africa/Lagos',
  localFrom: '2026-10-01',
  localTo: '2026-10-31',
  status: 'ready',
  quality: 'preliminary',
  revision: 1,
  supersedesId: null,
  createdAt: '2026-11-02T07:00Z',
  generatedAt: '2026-11-02T07:01Z',
  expiresAt: '2030-01-01T00:00Z',
  formats: ['pdf', 'xlsx', 'csv'],
  warnings: ['One business day remains open.'],
  error: null,
  outletIds: [],
  hold: false,
  artifacts: [],
  preview: {
    scope: { outletIds: [], outletNames: ['Restaurant'] },
    summary: [{ label: 'Captured', value: '1234500', currency: 'NGN' }],
    definitions: ['Captures use capturedAt.'],
    tables: [
      {
        id: 'captures',
        title: 'Payment captures',
        columns: [
          { key: 'currency', label: 'Currency', type: 'text' },
          { key: 'amountMinor', label: 'Amount', type: 'minor', currencyKey: 'currency' },
        ],
        rows: [{ currency: 'NGN', amountMinor: '1234500' }],
      },
    ],
  },
};
async function setup(page: Page) {
  await adminFixture(page);
  const writes: Array<{ path: string; body: any }> = [];
  await page.route('**/api/v1/reports/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    const body = r.request().postDataJSON();
    if (r.request().method() !== 'GET') {
      writes.push({ path, body });
      if (path.endsWith('/preview'))
        return r.fulfill({
          json: {
            occurrences: [{ from: '2026-11-14', to: '2026-11-14', runAt: '2026-11-15T06:00:00Z' }],
          },
        });
      return r.fulfill({ json: { id: runId } });
    }
    if (path.endsWith('/meta'))
      return r.fulfill({
        json: {
          storageConfigured: true,
          properties: [
            {
              id: propertyId,
              name: 'Ternopil Test Hotel',
              timeZone: 'Africa/Lagos',
              outlets: [
                { id: '22222222-2222-4222-8222-222222222222', nameI18n: { en: 'Restaurant' } },
              ],
            },
          ],
        },
      });
    if (path.endsWith('/inbox'))
      return r.fulfill({
        json: {
          items: [
            {
              id: 'note',
              runId,
              title: run.title,
              body: 'October report is ready',
              createdAt: run.generatedAt,
              readAt: null,
            },
          ],
          unread: 1,
          recipients: [],
        },
      });
    if (path.includes('/download/'))
      return r.fulfill({ contentType: 'application/octet-stream', body: 'fixture-report' });
    if (path.endsWith('/recipients')) return r.fulfill({ json: { recipients: [], users: [] } });
    if (path.endsWith('/channel'))
      return r.fulfill({
        json: {
          propertyId,
          enabled: false,
          host: 'smtp.example.test',
          port: 587,
          secure: false,
          fromName: 'Hotel reports',
          fromEmail: 'reports@example.test',
          username: 'smtp-user',
          passwordConfigured: true,
          revision: 0,
          testedAt: null,
          testedRevision: null,
          webhookConfigured: false,
          storageConfigured: true,
        },
      });
    if (path.endsWith('/schedules'))
      return r.fulfill({
        json: [
          {
            ...run,
            id: 'schedule',
            ownerId: 'owner',
            status: 'active',
            nextRunAt: '2026-11-16T06:00Z',
            lastRunAt: null,
            lastError: null,
            frequency: 'daily',
            localTime: '07:00',
            weekStart: 1,
            fiscalStartMonth: 1,
            deliveryDay: 1,
            graceHours: 0,
            retentionDays: 90,
            channels: ['in_app'],
            recipientIds: ['owner'],
            revision: 0,
          },
        ],
      });
    if (path.endsWith('/deliveries'))
      return r.fulfill({
        json: {
          items: [
            {
              id: 'delivery',
              propertyId,
              channel: 'email',
              status: 'unknown',
              attempts: 1,
              lastError: 'Connection interrupted',
              createdAt: run.generatedAt,
              deliveredAt: null,
              run,
              recipient: { id: 'recipient', user: { name: 'Owner', email: 'owner@example.test' } },
            },
          ],
          nextCursor: null,
        },
      });
    if (path.endsWith('/runs')) return r.fulfill({ json: { items: [run], nextCursor: null } });
    if (path.endsWith(runId)) return r.fulfill({ json: run });
    return r.fulfill({ json: {} });
  });
  return { writes };
}
test('library exports and report generation retain validated scope', async ({ page }) => {
  const f = await setup(page);
  await page.goto('/reports/library');
  await expect(
    page.getByRole('heading', { name: 'Report library', exact: true, level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: /Open October hotel finance/ }).click();
  await expect(
    page.getByRole('heading', { name: 'October hotel finance', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('NGN 12,345.00').first()).toBeVisible();
  for (const name of ['PDF', 'XLSX', 'CSV']) {
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    expect((await waiting).suggestedFilename()).toContain(name.toLowerCase());
  }
  await page.getByRole('combobox', { name: 'Report pack', exact: true }).selectOption('finance');
  await page.getByRole('textbox', { name: 'New view name', exact: true }).fill('Monthly finance');
  await page.getByRole('button', { name: 'Save current view', exact: true }).click();
  await page.getByRole('combobox', { name: 'Report pack', exact: true }).selectOption('operations');
  await page
    .getByRole('combobox', { name: 'Saved view on this browser', exact: true })
    .selectOption('Monthly finance');
  await expect(page.getByRole('combobox', { name: 'Report pack', exact: true })).toHaveValue(
    'finance',
  );
  await page.getByRole('button', { name: 'Generate a report', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate report', exact: true });
  await dialog.getByRole('button', { name: 'Generate report', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(f.writes.at(-1)?.body.formats).toEqual(['pdf', 'xlsx', 'csv']);
  expect(f.writes.at(-1)?.body.propertyId).toBe(propertyId);
});
test('schedules preview all six frequencies and show separate SMTP acceptance history', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/reports/schedules');
  await page.getByRole('button', { name: 'Create schedule', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create report schedule', exact: true });
  for (const value of ['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual']) {
    await dialog.getByRole('combobox', { name: 'Frequency', exact: true }).selectOption(value);
    await dialog.getByRole('button', { name: 'Preview next three deliveries' }).click();
    await expect(dialog.getByText('Report period: 2026-11-14 – 2026-11-14')).toBeVisible();
    expect(f.writes.at(-1)?.body.frequency).toBe(value);
  }
  await dialog.getByRole('button', { name: 'Save schedule', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(f.writes.at(-1)?.body.status).toBe('paused');
  await page.goto('/reports/deliveries');
  await expect(page.getByText('Connection interrupted')).toBeVisible();
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect(f.writes.at(-1)?.path).not.toContain('/retry');
});
test('report pages and editor fit phones, tablets and desktop with accessible controls', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setup(page);
  for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
    for (const route of ['library', 'schedules', 'deliveries', 'channels']) {
      await page.goto(`/reports/${route}`);
      await expect(page.locator('.rpt-page>header h1')).toBeVisible();
      await page.waitForTimeout(100);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${route} width ${width}`,
      ).toBe(true);
    }
    await page.goto('/reports/schedules');
    await page.getByRole('button', { name: 'Create schedule', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create report schedule', exact: true });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if ([390, 1440].includes(width)) {
      expect(
        (
          await new AxeBuilder({ page })
            .include('.rpt-page')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.screenshot({ path: `/tmp/hotelqr-reports-schedule-${width}.png` });
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  }
});
