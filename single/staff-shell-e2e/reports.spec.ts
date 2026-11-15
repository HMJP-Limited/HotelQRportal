import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const STAFF_PORTAL_THEMES = [
  'slate_operations',
  'graphite_night',
  'command_desk',
  'service_workspace',
  'minimal_ledger',
  'courtyard',
  'concierge',
  'heritage_desk',
  'night_shift',
  'dispatch',
  'focus_console',
].map((id) => ({ id }));
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
const id = '55555555-5555-4555-8555-555555555555';
test('shared reports and notification inbox respect each staff theme', async ({ page }) => {
  test.setTimeout(180000);
  await fixture(page, 'manager');
  let theme = 'slate_operations';
  const run = {
    id,
    propertyId,
    title: 'Daily service report',
    pack: 'operations',
    frequency: 'daily',
    localFrom: '2026-11-14',
    localTo: '2026-11-14',
    timeZone: 'Africa/Lagos',
    status: 'ready',
    quality: 'final',
    revision: 1,
    formats: ['pdf', 'xlsx', 'csv'],
    createdAt: '2026-11-15T06:00Z',
    generatedAt: '2026-11-15T06:00Z',
    expiresAt: '2030-01-01T00:00Z',
    warnings: [],
    outletIds: [outletId],
    artifacts: [],
    hold: false,
    preview: {
      scope: { outletIds: [outletId], outletNames: ['Palm Court'] },
      summary: [{ label: 'Completed orders', value: '24' }],
      tables: [],
      definitions: ['Demand uses order placement time.'],
    },
  };
  await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme } }));
  await page.route('**/api/v1/reports/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (r.request().method() !== 'GET') return r.fulfill({ json: { read: true } });
    if (path.endsWith('/inbox'))
      return r.fulfill({
        json: {
          items: [
            {
              id: 'notification',
              runId: id,
              title: run.title,
              body: 'Your daily service report is ready.',
              createdAt: run.createdAt,
              readAt: null,
            },
          ],
          unread: 1,
          capped: false,
          recipients: [],
        },
      });
    if (path.endsWith('/my')) return r.fulfill({ json: { items: [run], nextCursor: null } });
    if (path.endsWith(id)) return r.fulfill({ json: run });
    if (path.includes('/download/'))
      return r.fulfill({ contentType: 'application/octet-stream', body: 'test-export' });
    return r.fulfill({ json: {} });
  });
  for (const option of STAFF_PORTAL_THEMES) {
    theme = option.id;
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'My reports', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Open Daily service report/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Daily service report', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      theme,
    ).toBe(true);
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    await page.getByRole('button', { name: /Report notifications, 1 unread/ }).click();
    const inbox = page.getByRole('dialog', { name: 'Report notifications', exact: true });
    await expect(inbox.getByRole('link', { name: /Daily service report/ })).toBeVisible();
    expect(await inbox.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(inbox).not.toBeVisible();
    if (['slate_operations', 'graphite_night'].includes(theme)) {
      expect(
        (
          await new AxeBuilder({ page })
            .include('.rpt-page')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.screenshot({
        path: `/tmp/hotelqr-my-reports-${theme}-${page.viewportSize()!.width}.png`,
      });
    }
  }
});

test('email report link survives staff password sign-in', async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      json: {
        setupAvailable: false,
        enabled: false,
        issuer: null,
        theme: 'aura',
        hotelName: 'Test Hotel',
        passkeyEnabled: false,
        badgeEnabled: false,
      },
    }),
  );
  await page.goto(`/reports?report=${id}`);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await fixture(page, 'manager');
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      json: {
        accessToken: 'fixture-token',
        user: {
          id: 'fixture-owner',
          name: 'Fixture Owner',
          email: 'fixture@example.test',
          roles: [{ role: 'manager', propertyId }],
        },
      },
    }),
  );
  const report = {
    id,
    propertyId,
    title: 'Linked service report',
    pack: 'operations',
    frequency: 'daily',
    localFrom: '2026-11-14',
    localTo: '2026-11-14',
    timeZone: 'Africa/Lagos',
    status: 'ready',
    quality: 'final',
    revision: 1,
    formats: ['pdf'],
    createdAt: '2026-11-15T06:00Z',
    generatedAt: '2026-11-15T06:00Z',
    expiresAt: '2030-01-01T00:00Z',
    warnings: [],
    outletIds: [],
    artifacts: [],
    hold: false,
    preview: {
      scope: { outletIds: [], outletNames: [] },
      summary: [],
      tables: [],
      definitions: [],
    },
  };
  await page.route('**/api/v1/reports/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith(id)
        ? report
        : path.endsWith('/inbox')
          ? { items: [], unread: 0, recipients: [] }
          : { items: [report], nextCursor: null },
    });
  });
  await page.getByLabel('Email', { exact: true }).fill('fixture@example.test');
  await page.locator('input[name=password]').fill('Fixture-only-password1!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/reports\\?report=${id}$`));
  await expect(page.getByRole('heading', { name: report.title, exact: true })).toBeVisible();
});
