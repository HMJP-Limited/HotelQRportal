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
    if (r.request().url().includes('/email-template')) return r.fallback();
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
          provider: 'smtp',
          enabled: false,
          configuredApiProviders: [],
          apiKeyConfigured: false,
          nativeWebhookConfigured: false,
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
  await page.getByRole('button', { name: 'Close details', exact: true }).click();
  await page.getByRole('combobox', { name: 'Report pack', exact: true }).selectOption('finance');
  await page.locator('.rpt-view-manager > summary').click();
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
    for (const route of [
      '/reports/library',
      '/reports/schedules',
      '/reports/deliveries',
      '/reports/recipients',
      '/notifications/email',
    ]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(100);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${route} width ${width}`,
      ).toBe(true);
      if ([390, 1440].includes(width))
        await page.screenshot({
          path: test.info().outputPath(`report-redesign-${route.split('/').at(-1)}-${width}.png`),
        });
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
      await page.screenshot({ path: test.info().outputPath(`reports-schedule-${width}.png`) });
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  }
});

test('SMTP, Resend and Brevo expose the correct setup fields on desktop and phones', async ({
  page,
}) => {
  test.setTimeout(120000);
  await setup(page);
  const state: any = {
    propertyId,
    provider: 'smtp',
    enabled: false,
    host: 'smtp.example.test',
    port: 587,
    secure: false,
    fromName: 'Hotel reports',
    fromEmail: 'reports@example.test',
    username: 'smtp-user',
    passwordConfigured: true,
    apiKeyConfigured: false,
    configuredApiProviders: [],
    nativeWebhookConfigured: false,
    revision: 0,
    testedAt: null,
    testedRevision: null,
    storageConfigured: true,
  };
  const saves: any[] = [];
  await page.route('**/api/v1/reports/properties/*/channel', (r) => {
    if (r.request().method() === 'PUT') {
      const body = r.request().postDataJSON();
      saves.push(body);
      Object.assign(state, body, {
        apiKeyConfigured: body.provider !== 'smtp',
        configuredApiProviders:
          body.provider === 'smtp'
            ? state.configuredApiProviders
            : [...new Set([...state.configuredApiProviders, body.provider])],
        nativeWebhookConfigured: !!body.nativeWebhookSecret,
        revision: state.revision + 1,
      });
      delete state.apiKey;
      delete state.nativeWebhookSecret;
    }
    state.nativeWebhookUrl = `https://admin.example.test/api/v1/reports/provider-events/${propertyId}/${state.provider}`;
    return r.fulfill({ json: state });
  });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const provider of ['resend', 'brevo', 'smtp']) {
      await page.goto('/notifications/email');
      const editor = page
        .locator('.ntf-email form')
        .filter({ has: page.getByRole('combobox', { name: 'Email provider', exact: true }) });
      await expect(editor).toBeVisible();
      await editor
        .getByRole('combobox', { name: 'Email provider', exact: true })
        .selectOption(provider);
      if (provider === 'smtp') {
        await expect(editor.getByRole('textbox', { name: 'SMTP host', exact: true })).toBeVisible();
        await expect(editor.locator('input[name="apiKey"]')).toHaveCount(0);
      } else {
        await expect(editor.locator('input[name="host"]')).toHaveCount(0);
        await editor.locator('input[name="apiKey"]').fill(`${provider}-test-api-key`);
        await editor.getByText('Delivery event options', { exact: false }).click();
        if (provider === 'brevo') {
          await editor.getByRole('button', { name: 'Generate Bearer token', exact: true }).click();
          expect(
            await editor.getByLabel('Brevo webhook Bearer token', { exact: true }).inputValue(),
          ).toHaveLength(64);
        } else
          await editor
            .getByLabel('Resend webhook signing secret', { exact: true })
            .fill('whsec_cHJvdmlkZXItdGVzdC1zaWduaW5nLWtleQ==');
      }
      expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      if (width === 390)
        expect(
          (
            await new AxeBuilder({ page })
              // The sandboxed, script-free email preview has an opaque origin.
              // Scan the workspace and its frame title without injecting into the email.
              .setLegacyMode(true)
              .include('.ntf-workspace')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
      await editor.getByRole('button', { name: 'Save email provider', exact: true }).click();
      await expect(
        page
          .locator('.ntf-workspace')
          .getByRole('status')
          .filter({ hasText: 'Email settings saved.' }),
      ).toContainText('Email settings saved.');
      await expect(editor).toBeVisible();
      await expect(
        editor.getByRole('combobox', { name: 'Email provider', exact: true }),
      ).toHaveValue(provider);
      expect(saves.at(-1).provider).toBe(provider);
      if (provider !== 'smtp') expect(saves.at(-1)).not.toHaveProperty('password');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
    }
  }
});

test('email report link survives owner sign-in and opens the report preview', async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      json: { setupAvailable: false, setupConfigured: true, hotelName: 'Test Hotel' },
    }),
  );
  await page.goto(`/reports/library?report=${runId}`);
  await expect(page.getByLabel('Owner email')).toBeVisible();
  await setup(page);
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      json: {
        accessToken: 'fixture-token',
        user: {
          id: 'owner',
          name: 'Owner',
          email: 'owner@example.test',
          roles: [{ role: 'group_admin', propertyId }],
        },
      },
    }),
  );
  await page.getByLabel('Owner email').fill('owner@example.test');
  await page.locator('input[name=password]').fill('Fixture-only-password1!');
  await page.getByRole('button', { name: 'Continue securely' }).click();
  await expect(page).toHaveURL(new RegExp(`/reports/library\\?report=${runId}$`));
  await expect(page.getByRole('heading', { name: run.title, exact: true })).toBeVisible();
});

test('email settings live under Notification Settings and preserve old bookmarks', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/reports/channels');
  await expect(page).toHaveURL(/\/notifications\/email$/);
  await expect(
    page.getByRole('heading', { name: 'Email settings', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Reporting pages' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Test private storage', exact: true })).toHaveCount(
    0,
  );
  if (page.viewportSize()!.width <= 1000)
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const nav =
    page.viewportSize()!.width <= 1000
      ? page.getByRole('dialog', { name: 'QR Admin menu' })
      : page.getByRole('complementary', { name: 'QR Admin sidebar' });
  await expect(
    nav.getByRole('heading', { name: 'Notification Settings', exact: true }),
  ).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Email Settings', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  if (page.viewportSize()!.width <= 1000) await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Manage recipients', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Recipients', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Test private storage', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Email provider', exact: true })).toHaveCount(0);
});

test('report filters collapse, saved views work and preview drawers restore focus', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/reports/library');
  const more = page.locator('.rpt-advanced > summary');
  await expect(page.getByRole('combobox', { name: 'Frequency', exact: true })).not.toBeVisible();
  await more.click();
  await page.getByRole('combobox', { name: 'Frequency', exact: true }).selectOption('monthly');
  await page.getByRole('textbox', { name: 'Currency', exact: true }).fill('NGN');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Frequency', exact: true })).toHaveValue('');
  const open = page.getByRole('button', { name: /Open October hotel finance/ });
  await open.click();
  const drawer = page.getByRole('dialog', { name: 'Selected report', exact: true });
  await expect(drawer).toBeVisible();
  expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.route('**/api/v1/reports/runs/*/download/pdf', (route) =>
    route.fulfill({ status: 503, json: { message: 'Report download is temporarily unavailable' } }),
  );
  await drawer.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText(
    'Report download is temporarily unavailable',
  );
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(open).toBeFocused();
  await page.goto('/reports/schedules');
  await page
    .getByRole('searchbox', { name: 'Search schedules', exact: true })
    .fill('no matching schedule');
  await expect(
    page.getByText('No schedules match your search. Change the title or status filter.'),
  ).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search schedules', exact: true }).fill('');
  await expect(page.getByRole('button', { name: 'Edit schedule', exact: true })).toBeVisible();
});

test('recipient permissions and private storage checks remain separate from email configuration', async ({
  page,
}) => {
  await setup(page);
  let saved: Record<string, unknown> | undefined,
    attempts = 0;
  const userId = '33333333-3333-4333-8333-333333333333';
  await page.route('**/api/v1/reports/properties/*/recipients', (route) => {
    if (route.request().method() === 'POST') {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { id: 'recipient' } });
    }
    return route.fulfill({
      json: {
        recipients: [],
        users: [
          {
            id: userId,
            name: 'Service Manager',
            email: 'manager@example.test',
            allowedPacks: ['operations'],
          },
        ],
      },
    });
  });
  await page.route('**/api/v1/reports/properties/*/storage/test', (route) =>
    route.fulfill(
      ++attempts === 1
        ? { status: 503, json: { message: 'Private storage is temporarily unavailable' } }
        : { json: { ready: true } },
    ),
  );
  await page.goto('/reports/recipients');
  await page.getByRole('button', { name: 'Add recipient', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add report recipient', exact: true });
  await expect(dialog.getByRole('checkbox', { name: 'Finance and cash', exact: true })).toHaveCount(
    0,
  );
  await dialog.getByRole('checkbox', { name: 'Service operations', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'Restaurant', exact: true }).check();
  await dialog.getByRole('button', { name: 'Save recipient', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(saved).toMatchObject({
    userId,
    packs: ['operations'],
    outletIds: ['22222222-2222-4222-8222-222222222222'],
    emailEnabled: false,
    inAppEnabled: true,
  });
  await page.getByRole('button', { name: 'Test private storage', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Private storage is temporarily unavailable');
  await page.getByRole('button', { name: 'Test private storage', exact: true }).click();
  await expect(page.locator('.rpt-storage').getByRole('status')).toContainText(
    'Private storage connection verified.',
  );
});
