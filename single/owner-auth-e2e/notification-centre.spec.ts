import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { NOTIFICATION_EVENTS } from '../packages/contracts/src/schemas/notification-centre.js';
import { adminFixture, propertyId } from './administration-fixture.js';
const recipientId = '44444444-4444-4444-8444-444444444444';
async function fixture(page: Page) {
  await adminFixture(page);
  const writes: any[] = [];
  let templates: any[] = NOTIFICATION_EVENTS.flatMap((e) =>
    e.channels.flatMap((channel) =>
      ['en', 'pcm', 'fr'].map((locale) => ({
        event: e.id,
        channel,
        locale,
        subject: channel === 'sms' ? '' : 'Order update',
        body: 'Order {{order_number}} is ready.',
        revision: 0,
        custom: false,
        updatedAt: null,
      })),
    ),
  );
  let rules: any[] = NOTIFICATION_EVENTS.map((e) => ({
    event: e.id,
    enabled: true,
    channels: [...e.defaults],
    emailRecipientIds: [],
    revision: 0,
    custom: false,
    updatedAt: null,
  }));
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/notifications\/(catalogue|templates|rules|history)(?:.*)?$/,
    async (r) => {
      const u = new URL(r.request().url()),
        p = u.pathname;
      const body = r.request().method() === 'GET' ? null : r.request().postDataJSON();
      if (body) writes.push({ path: p, body });
      if (p.endsWith('/catalogue'))
        return r.fulfill({
          json: {
            events: NOTIFICATION_EVENTS,
            recipients: [
              {
                id: recipientId,
                user: { name: 'Operations manager', email: 'manager@example.test' },
                outletIds: [],
              },
            ],
            push: { configured: true, subscriptions: 2 },
            retention: { contentDays: 7, historyDays: 90 },
          },
        });
      if (p.endsWith('/templates/preview'))
        return r.fulfill({
          json: {
            subject: body.subject,
            body: body.body.replace('{{order_number}}', 'HQ-1042'),
            sample: true,
          },
        });
      if (p.includes('/templates')) {
        if (body) {
          templates = templates.map((t) =>
            t.event === body.event && t.channel === body.channel && t.locale === body.locale
              ? { ...t, ...body, revision: t.revision + 1, custom: !p.endsWith('/reset') }
              : t,
          );
          return r.fulfill({ json: { saved: true } });
        }
        return r.fulfill({ json: templates });
      }
      if (p.endsWith('/rules')) {
        if (body) {
          rules = rules.map((t) =>
            t.event === body.event ? { ...t, ...body, revision: t.revision + 1, custom: true } : t,
          );
          return r.fulfill({ json: { saved: true } });
        }
        return r.fulfill({ json: rules });
      }
      if (p.endsWith('/retry')) return r.fulfill({ json: { queued: true } });
      if (/\/history\/[^/]+$/.test(p))
        return r.fulfill({
          json: {
            delivery: { status: 'unknown', provider: 'termii', templateRevision: 1 },
            attempts: [
              {
                id: 'attempt',
                number: 1,
                status: 'unknown',
                createdAt: '2026-11-16T09:00:00Z',
                error: 'Acknowledgement lost',
              },
            ],
            payload: { subject: 'Order update', body: 'Order HQ-1042 is ready.' },
          },
        });
      return r.fulfill({
        json: {
          items: [
            {
              id: 'n:55555555-5555-4555-8555-555555555555',
              event: 'order.ready',
              channel: u.searchParams.get('channel') || 'sms',
              status: 'unknown',
              recipient: '••••5678',
              provider: 'termii',
              attempts: 1,
              createdAt: '2026-11-16T09:00:00Z',
              updatedAt: '2026-11-16T09:00:00Z',
              lastError: 'Acknowledgement lost',
              source: 'notification',
              canRetry: true,
            },
          ],
          nextCursor: u.searchParams.has('cursor') ? null : 'page-two',
        },
      });
    },
  );
  return writes;
}
test('templates, routing and history fit all viewports and use accessible portal surfaces', async ({
  page,
}) => {
  test.setTimeout(180000);
  await fixture(page);
  for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 1000 });
    for (const path of ['templates', 'rules', 'history']) {
      await page.goto('/notifications/' + path);
      await expect(page.locator('.ntf-workspace h1')).toBeVisible();
      await expect(page.locator('.ntf-loading')).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        path + ' ' + width,
      ).toBe(true);
      if ([390, 1440].includes(width)) {
        const a = await new AxeBuilder({ page })
          .include('.ntf-workspace')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze();
        expect(a.violations).toEqual([]);
        await page.screenshot({ path: `/tmp/hotelqr-centre-${path}-${width}.png`, fullPage: true });
      }
    }
  }
});
test('template editor previews sample data, publishes and resets without a real send', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/templates');
  await page.getByLabel('Template channel').selectOption('sms');
  await page
    .getByRole('button', { name: /Edit template/ })
    .first()
    .click();
  let d = page.getByRole('dialog');
  await d.getByLabel('Message body').fill('Ready now: {{order_number}}');
  await d.getByRole('button', { name: 'Preview with sample data' }).click();
  await expect(d.getByRole('region', { name: 'Template preview' })).toContainText('HQ-1042');
  await d.getByRole('button', { name: 'Publish template', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(
    writes.some((w) => w.body.body === 'Ready now: {{order_number}}' && w.body.revision === 0),
  ).toBe(true);
  await page
    .getByRole('button', { name: /Edit template/ })
    .first()
    .click();
  d = page.getByRole('dialog');
  page.once('dialog', (v) => v.accept());
  await d.getByRole('button', { name: 'Restore default' }).click();
  await expect(d).toHaveCount(0);
  expect(writes.some((w) => w.path.endsWith('/reset') && w.body.revision === 1)).toBe(true);
});
test('operational email rules require selected verified staff and preserve guest channels', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/rules');
  await page.getByRole('button', { name: 'Edit rule · Order ready', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Email', { exact: false }).first().check();
  await expect(d.getByRole('button', { name: 'Save event rule' })).toBeDisabled();
  await d.getByLabel('Operations manager').check();
  await d.getByRole('button', { name: 'Save event rule' }).click();
  await expect(d).toHaveCount(0);
  expect(writes.find((w) => w.path.endsWith('/rules')).body).toMatchObject({
    event: 'order.ready',
    channels: ['sms', 'push', 'email'],
    emailRecipientIds: [recipientId],
  });
});
test('delivery detail, keyset pagination and uncertain retry require explicit acknowledgement', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/history');
  await page.getByLabel('Delivery channel').selectOption('email');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(
    page.getByText('Page 2 · Up to 25 deliveries · Refreshes every 15 seconds'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await page.getByRole('button', { name: 'View delivery', exact: true }).click();
  let d = page.getByRole('dialog');
  await expect(d).toContainText('Order HQ-1042 is ready.');
  await expect(d).toContainText('Acknowledgement lost');
  await d.getByRole('button', { name: 'Close panel' }).click();
  await page.getByRole('button', { name: 'Review retry', exact: true }).click();
  d = page.getByRole('dialog');
  await expect(d.getByRole('button', { name: 'Queue retry', exact: true })).toBeDisabled();
  await d.getByRole('checkbox').check();
  await d.getByRole('button', { name: 'Queue retry', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(writes.find((w) => w.path.endsWith('/retry')).body).toEqual({
    acknowledgeDuplicateRisk: true,
  });
});
test('new notification pages inherit dark portal tokens', async ({ page }) => {
  await fixture(page);
  for (const path of ['templates', 'rules', 'history']) {
    await page.goto('/notifications/' + path);
    await page.evaluate(() => {
      for (const [k, v] of Object.entries({
        paper: '#172333',
        wash: '#101b2b',
        ink: '#edf4fa',
        muted: '#b1c1d2',
        line: '#465970',
        green: '#83dec0',
      }))
        document.documentElement.style.setProperty('--' + k, v);
    });
    expect(
      await page.locator('.ntf-hero').evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe('rgb(23, 35, 51)');
    expect(
      (
        await new AxeBuilder({ page })
          .include('.ntf-workspace')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
});
