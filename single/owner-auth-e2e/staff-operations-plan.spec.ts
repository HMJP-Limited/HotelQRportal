import { expect, test } from '@playwright/test';
import { adminFixture } from './administration-fixture.js';

test('owners can review staff timeouts and MCP feature coverage', async ({ page }) => {
  const fixture = await adminFixture(page);
  await page.route('**/superadmin/staff-mcp/*', (route) =>
    route.fulfill({
      json: {
        enabled: false,
        endpoint: 'https://mcp.example.test/mcp',
        outlets: [],
        groups: ['orders'],
        roles: ['waiter'],
        clients: [],
        grants: [],
        history: [],
      },
    }),
  );
  let saved = {
    policy: { idleMinutes: 15, loginHours: 12, inviteHours: 48, resetHours: 2 },
    revision: 0,
  };
  await page.route('**/staff-access/properties/*/timeouts', async (route) => {
    if (route.request().method() === 'PUT') {
      const input = route.request().postDataJSON();
      expect(input.revision).toBe(saved.revision);
      saved = { policy: input.policy, revision: saved.revision + 1 };
    }
    await route.fulfill({ json: saved });
  });
  await page.goto('/access/timeouts');
  await expect(
    page.getByRole('heading', { name: 'Session & Link Timeouts', exact: true }),
  ).toBeVisible();
  const idle = page.getByRole('spinbutton', { name: /Idle lock/ });
  await expect(idle).toHaveValue('15');
  await expect(page.getByRole('spinbutton', { name: /Maximum login/ })).toHaveValue('12');
  await expect(page.getByRole('spinbutton', { name: /Invitation expiry/ })).toHaveValue('48');
  await expect(page.getByRole('spinbutton', { name: /reset expiry/i })).toHaveValue('2');
  await idle.fill('20');
  await page.getByRole('button', { name: 'Save timeout settings' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Timeout settings saved' }),
  ).toBeVisible();
  await page.reload();
  await expect(idle).toHaveValue('20');
  const mobile = page.getByRole('combobox', { name: 'Access & Audit page' });
  if (await mobile.isVisible()) await mobile.selectOption('access/staff-mcp');
  else
    await page
      .getByRole('navigation', { name: 'Access and audit pages' })
      .getByRole('link', { name: 'Staff Operations MCP' })
      .click();
  await expect(page.getByRole('button', { name: 'Enable connector' })).toBeVisible();
  const instructions = page.getByRole('complementary', { name: 'ChatGPT registration guide' });
  await expect(
    instructions.getByText('Dynamic Client Registration (DCR)', { exact: true }),
  ).toBeVisible();
  await expect(instructions.getByText('Allow connection', { exact: true })).toBeVisible();
  await page.getByText('Register client', { exact: true }).first().click();
  await expect(page.getByLabel('Exact HTTPS callback URL')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expect(page.getByRole('heading', { name: 'Capability catalogue' })).toBeVisible();
  const catalogue = page.getByRole('region', { name: 'Capability catalogue' });
  await expect(catalogue.locator('table')).toHaveCount(11);
  await catalogue.getByText('Staff operations and assisted ordering', { exact: true }).click();
  const ordering = catalogue.getByRole('table', { name: 'Staff operations and assisted ordering' });
  await expect(ordering.getByRole('rowheader', { name: 'Place an order' })).toBeVisible();
  await catalogue.getByText('QR Admin payment settings', { exact: true }).click();
  const payments = catalogue.getByRole('table', { name: 'QR Admin payment settings' });
  await expect(payments.getByRole('row', { name: /FIRS eInvoicing/ })).toContainText('Portal only');
  await expect(page.getByRole('heading', { name: 'Pilot and rollout choices' })).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
        message: 'Catalogue width at ' + width,
      })
      .toBeLessThanOrEqual(width + 1);
  }
  const guide = page.getByRole('complementary', { name: 'ChatGPT registration guide' });
  await expect(guide.getByText('https://mcp.example.test/mcp', { exact: true })).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const panel = await guide.boundingBox();
    const form = await page.locator('.mcp-registration-layout form').boundingBox();
    expect(panel).toBeTruthy();
    expect(form).toBeTruthy();
    if (width === 1440) expect(panel!.x).toBeGreaterThanOrEqual(form!.x + form!.width);
    else expect(panel!.y).toBeGreaterThanOrEqual(form!.y + form!.height);
  }
  await guide.getByText('Verify access for each role', { exact: true }).click();
  await expect(guide.getByText(/Use get_my_scope/)).toBeVisible();
  expect(fixture.writes).toHaveLength(0);
  const issuedId = '55555555-5555-4555-8555-555555555555';
  await page.route('**/superadmin/staff-mcp/*/clients', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON().redirects).toEqual([
      'https://chatgpt.com/connector/oauth/fixture',
    ]);
    await route.fulfill({ json: { id: issuedId } });
  });
  await page.getByLabel('Client name', { exact: true }).fill('ChatGPT');
  await page
    .getByLabel('Exact HTTPS callback URL')
    .fill('https://chatgpt.com/connector/oauth/fixture');
  await page.getByRole('checkbox', { name: 'Bar team', exact: true }).check();
  await page.getByRole('button', { name: 'Register client', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /OAuth client ID/ })).toHaveValue(issuedId);
});

test('an unattended signed-in browser warns and returns to login while background requests continue', async ({
  page,
}) => {
  await adminFixture(page);
  const now = Date.now();
  await page.clock.install({ time: new Date(now) });
  let touches = 0;
  await page.route('**/auth/session/clock', (route) =>
    route.fulfill({
      json: { familyId: 'fixture-family', idleUntil: now + 65000, expiresAt: now + 3600000 },
    }),
  );
  await page.route('**/auth/session/activity', (route) => {
    touches++;
    return route.fulfill({
      json: { familyId: 'fixture-family', idleUntil: now + 180000, expiresAt: now + 3600000 },
    });
  });
  await page.route('**/login', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'Signed out' }),
  );
  await page.goto('/access/staff-mcp');
  await expect(
    page.getByRole('heading', { name: 'Staff Operations MCP', exact: true }),
  ).toBeVisible();
  await page.clock.fastForward(7000);
  await expect(page.getByRole('alert').filter({ hasText: 'workstation will lock' })).toBeVisible();
  expect(touches).toBe(0);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => touches).toBe(1);
  await expect(page.getByRole('alert').filter({ hasText: 'workstation will lock' })).toBeHidden();
  await page.clock.fastForward(70000);
  await expect(
    page.getByRole('heading', { name: 'Staff Operations MCP', exact: true }),
  ).toBeVisible();
  await page.clock.fastForward(120000);
  await expect(page).toHaveURL(/\/login$/);
});

test('owner reviews an MCP invitation and approves the displayed recipient with MFA', async ({
  page,
}) => {
  await adminFixture(page);
  const property = '11111111-1111-4111-8111-111111111111';
  const id = '55555555-5555-4555-8555-555555555555';
  const preview = {
    name: 'Fixture Staff',
    email: 'fixture@example.invalid',
    role: 'Shift Supervisor',
    property: 'Fixture Hotel',
    outlet: 'Entire property',
  };
  let status = 'pending';
  const row = () => ({
    id,
    preview,
    client: 'ChatGPT',
    status,
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    result: status === 'completed' ? { emailDelivery: 'email_accepted' } : null,
  });
  await page.route('**/superadmin/staff-mcp/*', (r) =>
    r.fulfill({
      json: {
        enabled: true,
        endpoint: 'https://mcp.example.test/mcp',
        outlets: [],
        groups: ['staff_invitations'],
        roles: ['group_admin'],
        clients: [],
        grants: [],
        history: [],
      },
    }),
  );
  await page.route('**/superadmin/staff-mcp/*/invitations', (r) =>
    r.fulfill({ json: status === 'pending' ? [row()] : [] }),
  );
  await page.route('**/superadmin/staff-mcp/*/invitations/' + id, async (r) => {
    if (r.request().method() === 'POST') {
      expect(r.request().postDataJSON()).toEqual({ approve: true });
      if (r.request().headers()['x-step-up-token'] !== 'fixture-proof')
        return r.fulfill({ status: 403, json: { error: { code: 'STEP_UP_REQUIRED' } } });
      status = 'completed';
    }
    await r.fulfill({ json: row() });
  });
  await page.route('**/auth/mfa/step-up', async (r) => {
    expect(r.request().postDataJSON()).toEqual({ code: '123456' });
    await r.fulfill({ json: { stepUpToken: 'fixture-proof' } });
  });
  await page.goto('/access/staff-mcp?property=' + property + '&invitation=' + id);
  const panel = page.getByRole('region', { name: 'Staff invitation approvals' });
  await expect(panel.getByText(preview.email)).toBeVisible();
  await panel.getByRole('button', { name: 'Approve with MFA and send invitation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirm your identity' });
  await expect(dialog).toBeVisible();
  expect(status).toBe('pending');
  await dialog.getByLabel('Authenticator or recovery code').fill('123456');
  await dialog.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(panel.getByRole('status')).toContainText('email provider accepted');
});
