import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
async function fixture(page: Page) {
  await adminFixture(page);
  const writes: any[] = [];
  let sms: any = {
    propertyId,
    provider: 'termii',
    enabled: false,
    revision: 1,
    config: {
      senderId: 'HotelQR',
      baseUrl: 'https://v3.api.termii.com',
      channel: 'dnd',
      username: '',
      accountSid: '',
    },
    configs: {},
    configuredProviders: ['termii'],
    testedAt: null,
    verified: false,
    source: 'saved',
  };
  sms.configs.termii = sms.config;
  let subscriptions: any[] = [];
  await page.route('**/api/v1/reports/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (r.request().method() !== 'GET') {
      writes.push({ path: p, body: r.request().postDataJSON() });
      return r.fulfill({ json: { message: 'Test accepted. Confirm receipt.' } });
    }
    if (p.endsWith('/channel'))
      return r.fulfill({
        json: {
          propertyId,
          provider: 'smtp',
          enabled: false,
          host: 'smtp.example.test',
          port: 587,
          secure: false,
          fromName: 'Hotel',
          fromEmail: 'reports@example.test',
          username: 'smtp-user',
          passwordConfigured: true,
          revision: 2,
          testedAt: null,
          testedRevision: null,
          configuredApiProviders: ['resend', 'brevo'],
          nativeWebhookConfigured: false,
        },
      });
    return r.fulfill({ json: { items: [], unread: 0 } });
  });
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/notifications\/sms(?:\/.*)?$/,
    async (r) => {
      const path = new URL(r.request().url()).pathname;
      if (r.request().method() !== 'GET') {
        const body = r.request().postDataJSON();
        writes.push({ path, body });
        if (r.request().method() === 'PUT') {
          sms = { ...sms, ...body, revision: sms.revision + 1 };
        }
        if (path.endsWith('/verify')) sms.verified = true;
        return r.fulfill({ json: { message: 'SMS test accepted' } });
      }
      return r.fulfill({ json: sms });
    },
  );
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/webhooks(?:\/.*)?(?:\?.*)?$/,
    async (r) => {
      const p = new URL(r.request().url()).pathname,
        method = r.request().method();
      if (method !== 'GET') {
        const body = r.request().postData() ? r.request().postDataJSON() : undefined;
        writes.push({ path: p, body, method });
        if (method === 'POST' && !p.endsWith('rotate-secret'))
          subscriptions = [{ id: 'subscription', ...body, updatedAt: '2026-11-16T07:00:00Z' }];
        if (method === 'PATCH') subscriptions = [{ ...subscriptions[0], ...body }];
        return r.fulfill({
          json: { secret: method === 'POST' ? 'once-only-generated-secret' : undefined },
        });
      }
      if (p.endsWith('/deliveries'))
        return r.fulfill({
          json: [
            {
              id: 'delivery',
              status: 'dead_letter',
              attempts: 6,
              lastStatusCode: 503,
              lastError: 'Subscriber unavailable',
              createdAt: '2026-11-16T07:00:00Z',
              event: { type: 'order.placed' },
            },
          ],
        });
      return r.fulfill({ json: subscriptions });
    },
  );
  return writes;
}
test('notification settings summary, forms and navigation fit phone through desktop', async ({
  page,
}) => {
  await fixture(page);
  test.setTimeout(180000);
  for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 1000 });
    for (const path of ['channels', 'email', 'sms', 'webhooks']) {
      await page.goto('/notifications/' + path);
      await expect(page.locator('.ntf-workspace h1')).toBeVisible();
      expect(
        await page.locator('.ntf-hero').evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toBe('rgb(255, 255, 255)');
      for (const panel of await page.locator('.ntf-panel').all())
        expect(await panel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
          'rgb(255, 255, 255)',
        );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        path + ' ' + width,
      ).toBe(true);
      await expect(page.getByRole('navigation', { name: 'Notification settings' })).toBeVisible();
      if ([390, 1440].includes(width)) {
        expect(
          (
            await new AxeBuilder({ page })
              .include('.ntf-workspace')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({
          path: `/tmp/hotelqr-notifications-${path}-${width}.png`,
          fullPage: true,
          scale: 'css',
        });
      }
    }
  }
});
test('email provider switching keeps native integrations, saved credentials and custom test form', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/email');
  await page.getByRole('combobox', { name: 'Email provider', exact: true }).selectOption('resend');
  await expect(page.getByLabel('Resend API key', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Resend API key', { exact: true })).toHaveValue('');
  await page.getByRole('combobox', { name: 'Email provider', exact: true }).selectOption('brevo');
  await expect(page.getByLabel('Brevo API key', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save email provider', exact: true }).click();
  await expect.poll(() => writes.filter((w) => w.path.endsWith('/channel')).length).toBe(1);
  expect(writes[0].body).toMatchObject({ provider: 'brevo', enabled: false, revision: 2 });
  expect(writes[0].body.apiKey).toBeUndefined();
  await page.getByLabel('Subject', { exact: true }).fill('Hotel connection check');
  await page.getByLabel('Message', { exact: true }).fill('Test the connection');
  await page.getByRole('button', { name: 'Send test email', exact: true }).click();
  await expect.poll(() => writes.some((w) => w.path.endsWith('/test'))).toBe(true);
  expect(writes.find((w) => w.path.endsWith('/test')).body).toEqual({
    subject: 'Hotel connection check',
    message: 'Test the connection',
  });
});
test('SMS switches provider-specific credentials and requires verification before activation', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/sms');
  await expect(page.getByLabel('Enable SMS notifications')).toBeDisabled();
  await page.getByRole('combobox', { name: 'SMS provider', exact: true }).selectOption('twilio');
  await page.getByLabel('Account SID').fill('AC' + 'a'.repeat(32));
  await page.getByLabel('Auth token').fill('new-twilio-test-secret');
  await page.getByRole('button', { name: 'Save SMS settings' }).click();
  await expect.poll(() => writes.some((w) => w.body?.provider === 'twilio')).toBe(true);
  expect(writes.find((w) => w.body?.provider === 'twilio').body).toMatchObject({
    provider: 'twilio',
    enabled: false,
    credential: 'new-twilio-test-secret',
  });
});
test('webhook editor starts disabled, supports events, preserves endpoint scope and shows generated secret once', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/webhooks');
  await page.getByRole('button', { name: 'Add webhook endpoint' }).click();
  const drawer = page.getByRole('dialog', { name: 'Add webhook endpoint', exact: true });
  await expect(drawer.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue(
    'disabled',
  );
  await drawer.getByLabel('Endpoint name').fill('Hotel integration');
  await drawer.getByLabel('HTTPS URL').fill('https://events.example.test/hotelqr');
  await drawer.getByLabel('payment.captured', { exact: true }).check();
  await drawer.getByRole('button', { name: 'Save webhook settings' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Webhook signing secret · shown once' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'I have saved the secret' }).click();
  await expect(page.getByText('once-only-generated-secret')).toHaveCount(0);
  expect(writes[0].body).toMatchObject({
    status: 'disabled',
    events: ['order.placed', 'payment.captured'],
  });
  await page.getByRole('button', { name: 'Delivery logs' }).click();
  await expect(page.getByRole('dialog').getByText('Subscriber unavailable')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Replay event' })).toHaveCount(0);
});
