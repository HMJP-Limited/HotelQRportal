import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
async function fixture(page: Page) {
  await adminFixture(page);
  const writes: any[] = [];
  await page.route('**/notifications/catalogue', (r) =>
    r.fulfill({ json: { push: { configured: true, subscriptions: 0 } } }),
  );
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
  let email: any = {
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
    apiKeyConfigured: false,
    configuredApiProviders: ['resend', 'brevo'],
    nativeWebhookConfigured: false,
  };
  await page.route('**/api/v1/reports/**', (r) => {
    if (r.request().url().includes('/email-template')) return r.fallback();
    const p = new URL(r.request().url()).pathname,
      method = r.request().method();
    if (method !== 'GET') {
      const body = r.request().postDataJSON();
      writes.push({ path: p, body, method });
      if (method === 'PUT' && p.endsWith('/channel')) {
        const verified = email.testedRevision === email.revision;
        email = {
          ...email,
          ...body,
          revision: email.revision + 1,
          apiKeyConfigured: body.provider !== 'smtp',
          testedRevision: verified ? email.revision + 1 : null,
        };
      }
      if (p.endsWith('/verify'))
        email = { ...email, testedAt: '2026-11-16T10:00:00Z', testedRevision: email.revision };
      return r.fulfill({ json: { message: 'Test accepted. Confirm receipt.' } });
    }
    if (p.endsWith('/channel')) return r.fulfill({ json: email });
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
        if (path.endsWith('/verify')) {
          sms.verified = true;
          sms.testedAt = '2026-11-16T10:00:00Z';
        }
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
        if (method === 'POST' && p.endsWith('/webhooks'))
          subscriptions = [{ id: 'subscription', ...body, updatedAt: '2026-11-16T07:00:00Z' }];
        if (method === 'PATCH') subscriptions = [{ ...subscriptions[0], ...body }];
        if (method === 'DELETE') subscriptions = [];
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
              // The sandboxed, script-free email preview has an opaque origin.
              // Scan the workspace and its frame title without injecting into the email.
              .setLegacyMode(true)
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
  await page.getByLabel('Auth token', { exact: true }).fill('new-twilio-test-secret');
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

test('email setup gates activation and test requests while drafts can be discarded safely', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/email');
  await expect(page.getByLabel('Enable email notifications')).toBeDisabled();
  await page.getByLabel('SMTP host', { exact: true }).fill('smtp.changed.example.test');
  await expect(page.getByRole('button', { name: 'Send test email', exact: true })).toBeDisabled();
  page.once('dialog', (d) => d.dismiss());
  await page
    .getByRole('navigation', { name: 'Notification settings' })
    .getByRole('link', { name: 'Overview', exact: true })
    .click();
  await expect(page).toHaveURL(/notifications\/email$/);
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByLabel('SMTP host', { exact: true })).toHaveValue('smtp.example.test');
  await expect(page.getByRole('button', { name: 'Send test email', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Send test email', exact: true }).click();
  await page.getByLabel('Connection test code').fill('12345678');
  await page.getByRole('button', { name: 'Confirm connection test', exact: true }).click();
  await expect(page.getByLabel('Enable email notifications')).toBeEnabled();
  await page.getByLabel('Enable email notifications').check();
  await page.getByRole('button', { name: 'Save email provider', exact: true }).click();
  await expect.poll(() => writes.some((w) => w.body?.enabled === true)).toBe(true);
  await expect(page.locator('.ntf-summary').getByText('Enabled', { exact: true })).toBeVisible();
  await page.getByLabel('SMTP host', { exact: true }).fill('smtp.next.example.test');
  await expect(page.getByLabel('Enable email notifications')).toBeDisabled();
  await expect(page.getByLabel('Enable email notifications')).not.toBeChecked();
});

test('SMS receipt confirmation enables the saved provider and its summary', async ({ page }) => {
  const writes = await fixture(page);
  await page.goto('/notifications/sms');
  await page.getByLabel('Recipient number').fill('+2348012345678');
  await page.getByRole('button', { name: 'Send test SMS', exact: true }).click();
  await page.getByLabel('SMS verification code').fill('12345678');
  await page.getByRole('button', { name: 'Confirm SMS receipt', exact: true }).click();
  await expect(page.getByLabel('Enable SMS notifications')).toBeEnabled();
  await page.getByLabel('Enable SMS notifications').check();
  await page.getByRole('button', { name: 'Save SMS settings', exact: true }).click();
  await expect.poll(() => writes.some((w) => w.body?.enabled === true)).toBe(true);
  await expect(page.locator('.ntf-summary').getByText('Enabled', { exact: true })).toBeVisible();
});

test('webhook endpoints filter, edit, replay, rotate and delete across screen sizes', async ({
  page,
}) => {
  const writes = await fixture(page);
  await page.goto('/notifications/webhooks');
  await page.getByRole('button', { name: 'Add webhook endpoint', exact: true }).click();
  let drawer = page.getByRole('dialog', { name: 'Add webhook endpoint', exact: true });
  await drawer.getByLabel('Endpoint name').fill('Operations integration');
  await drawer
    .getByLabel('HTTPS URL')
    .fill('https://events.example.test/' + 'long-path/'.repeat(10));
  await drawer.getByRole('button', { name: 'Save webhook settings', exact: true }).click();
  await page.getByRole('button', { name: 'I have saved the secret' }).click();
  await page.getByLabel('Search endpoints', { exact: true }).fill('missing-endpoint');
  await expect(page.getByRole('heading', { name: 'No matching endpoints' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  drawer = page.getByRole('dialog', { name: 'Edit webhook endpoint', exact: true });
  await drawer.getByRole('combobox', { name: 'Status', exact: true }).selectOption('active');
  await drawer.getByRole('button', { name: 'Save webhook settings', exact: true }).click();
  await page.getByLabel('Endpoint status').selectOption('disabled');
  await expect(page.getByRole('heading', { name: 'No matching endpoints' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Delivery logs', exact: true }).click();
  drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('button', { name: 'Replay event', exact: true })).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include('.admin-dialog')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  page.once('dialog', (d) => d.accept());
  await drawer.getByRole('button', { name: 'Replay event', exact: true }).click();
  await expect.poll(() => writes.some((w) => w.path.endsWith('/replay'))).toBe(true);
  await drawer.getByRole('button', { name: 'Close panel' }).click();
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  await page.locator('.ntf-row-more summary').click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Rotate secret', exact: true }).click();
  await page.getByRole('button', { name: 'I have saved the secret' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Connect your first endpoint' })).toBeVisible();
  expect(writes.some((w) => w.method === 'DELETE')).toBe(true);
});

for (const palette of [
  {
    paper: '#ffffff',
    wash: '#f2f5f1',
    ink: '#10201a',
    muted: '#65736c',
    line: '#dce3de',
    green: '#14664a',
  },
  {
    paper: '#172333',
    wash: '#101b2b',
    ink: '#edf4fa',
    muted: '#b1c1d2',
    line: '#465970',
    green: '#83dec0',
  },
]) {
  for (const path of ['channels', 'email', 'sms', 'webhooks']) {
    test(`notification surfaces inherit portal colours and preserve readable controls · ${path} ${palette.paper}`, async ({
      page,
    }) => {
      await fixture(page);
      await page.goto('/notifications/' + path);
      await page.evaluate((values) => {
        for (const [key, value] of Object.entries(values))
          document.documentElement.style.setProperty('--' + key, value);
      }, palette);
      if (path === 'email') {
        const preview = page.getByTitle('Email design preview', { exact: true });
        await expect(preview).toHaveAttribute('sandbox', '');
        await expect(preview.contentFrame().getByText('Welcome', { exact: true })).toBeVisible();
      }
      const colours = await page.locator('.ntf-hero').evaluate((el) => ({
        paper: getComputedStyle(el).backgroundColor,
        ink: getComputedStyle(el.querySelector('h1')!).color,
      }));
      const expected = await page.evaluate((values) => {
        const el = document.createElement('span');
        document.body.appendChild(el);
        el.style.color = values.paper;
        const paper = getComputedStyle(el).color;
        el.style.color = values.ink;
        const ink = getComputedStyle(el).color;
        el.remove();
        return { paper, ink };
      }, palette);
      expect(colours).toEqual(expected);
      for (const panel of await page.locator('.ntf-panel').all())
        expect(await panel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
          expected.paper,
        );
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
    });
  }
}

test('loading failures remain visible and retry instead of presenting empty webhook history', async ({
  page,
}) => {
  await fixture(page);
  let fail = true;
  await page.route(/\/api\/v1\/admin\/properties\/[^/]+\/webhooks$/, (r) =>
    r.fulfill(
      fail
        ? { status: 503, json: { message: 'Webhook service temporarily unavailable' } }
        : { json: [] },
    ),
  );
  await page.goto('/notifications/channels');
  await expect(page.getByText('Status unavailable', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page
    .getByRole('navigation', { name: 'Notification settings' })
    .getByRole('link', { name: 'Webhooks', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Retry loading webhooks' })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole('heading', { name: 'Connect your first endpoint' })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Retry loading webhooks' }).click();
  await expect(page.getByRole('heading', { name: 'Connect your first endpoint' })).toBeVisible();
});

test('provider credentials stay scoped and native callback options remain usable', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/notifications/email');
  await page.getByRole('combobox', { name: 'Email provider', exact: true }).selectOption('brevo');
  await page.locator('.ntf-disclosure > summary').click();
  await page.getByRole('button', { name: 'Generate Bearer token' }).click();
  const token = page.getByLabel('Brevo webhook Bearer token', { exact: true });
  await expect(token).toHaveValue(/[a-f0-9]{64}/);
  await page.getByRole('button', { name: 'Show brevo webhook bearer token', exact: true }).click();
  await expect(token).toHaveAttribute('type', 'text');
  await page.getByRole('combobox', { name: 'Email provider', exact: true }).selectOption('resend');
  await expect(page.getByLabel('Resend webhook signing secret', { exact: true })).toHaveValue('');
  await page.getByRole('combobox', { name: 'Email provider', exact: true }).selectOption('smtp');
  await expect(page.getByLabel('SMTP password', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Notification settings' })
    .getByRole('link', { name: 'SMS', exact: true })
    .click();
  await page
    .getByRole('combobox', { name: 'SMS provider', exact: true })
    .selectOption('africastalking');
  await page.getByLabel('Username', { exact: true }).fill('hotel-sender');
  await page.getByLabel('API key', { exact: true }).fill('africas-talking-test-key');
  await page.getByRole('combobox', { name: 'SMS provider', exact: true }).selectOption('termii');
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Account base URL')).toHaveValue('https://v3.api.termii.com');
});

test('a rejected save preserves the draft and supports discard without exposing saved credentials', async ({
  page,
}) => {
  await fixture(page);
  await page.route('**/api/v1/reports/properties/*/channel', (r) =>
    r.request().method() === 'PUT'
      ? r.fulfill({
          status: 409,
          json: { message: 'Email settings changed. Reload before saving.' },
        })
      : r.fallback(),
  );
  await page.goto('/notifications/email');
  await page.getByLabel('SMTP host', { exact: true }).fill('smtp.unsaved.example.test');
  await page.getByRole('button', { name: 'Save email provider', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Email settings changed');
  await expect(page.getByLabel('SMTP host', { exact: true })).toHaveValue(
    'smtp.unsaved.example.test',
  );
  await expect(page.getByRole('button', { name: 'Send test email', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByLabel('SMTP host', { exact: true })).toHaveValue('smtp.example.test');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Brevo delivery tracking verifies a private key without replacing SMTP', async ({ page }) => {
  const writes = await fixture(page);
  await page.route('**/api/v1/reports/properties/*/channel', (r) =>
    r.fulfill({
      json: {
        propertyId,
        provider: 'smtp',
        enabled: true,
        host: 'smtp-relay.brevo.com',
        username: 'hotel@smtp-brevo.com',
        fromName: 'Hotel',
        fromEmail: 'hotel@example.test',
        port: 587,
        secure: false,
        passwordConfigured: true,
        revision: 2,
        testedRevision: 2,
        testedAt: '2026-12-20T10:10:00Z',
        configuredApiProviders: [],
      },
    }),
  );
  let configured = false,
    syncs = 0;
  await page.route('**/channel/tracking', (r) => {
    const req = r.request();
    if (req.method() === 'PUT') {
      expect(req.postDataJSON()).toEqual({ revision: 0, apiKey: 'local-test-tracking-key' });
      configured = true;
    }
    if (req.method() === 'DELETE') configured = false;
    return r.fulfill({
      json: {
        configured,
        connected: configured,
        revision: configured ? 1 : 0,
        lastSync: configured ? '2026-12-20T10:10:00Z' : null,
      },
    });
  });
  await page.route('**/channel/tracking/sync', (r) => {
    syncs++;
    return r.fulfill({ json: { error: null, more: false } });
  });
  await page.goto('/notifications/email');
  const panel = page.locator('#brevo-tracking');
  const key = panel.getByLabel('Brevo tracking API key', { exact: true });
  await expect(key).toHaveAttribute('type', 'password');
  await key.fill('local-test-tracking-key');
  await panel.getByRole('button', { name: 'Verify and connect' }).click();
  await expect(panel.getByText('Connected', { exact: true })).toBeVisible();
  await expect(key).toHaveValue('');
  await page.reload();
  await expect(panel.getByText('Connected', { exact: true })).toBeVisible();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await panel.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(() => syncs).toBe(2);
  page.once('dialog', (d) => d.accept());
  await panel.getByRole('button', { name: 'Remove tracking key' }).click();
  await expect(panel.getByText('Not connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Email provider', exact: true })).toHaveValue(
    'smtp',
  );
  expect(writes).toEqual([]);
});
