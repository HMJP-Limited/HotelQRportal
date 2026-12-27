import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, approve, staffId, propertyId, cardId } from './administration-fixture.js';
const fits = async (page: import('@playwright/test').Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
test('QR Admin owns settings, payments, staff management and audit workspaces', async ({
  page,
}) => {
  const f = await adminFixture(page);
  f.proof(false);
  for (const [path, title] of [
    ['/settings/general', 'General Settings'],
    ['/settings/currencies', 'Currency Settings'],
    ['/settings/allergens', 'Allergen Policy'],
    ['/settings/retention', 'Data Retention'],
    ['/settings/printers', 'Kitchen Printing'],
    ['/payments/providers', 'Payment Providers'],
    ['/payments/firs', 'FIRS eInvoicing'],
    ['/payments/room-charges', 'Room Charges & PMS'],
    ['/access/audit', 'Audit history'],
    ['/access/privacy', 'Privacy register'],
    ['/access/security', 'Account Security'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await fits(page);
  }
  await page.goto('/settings/general');
  await page.getByLabel('Property name', { exact: true }).fill('Updated Test Hotel');
  await page.getByRole('button', { name: 'Save general settings' }).click();
  await expect(page.locator('.form-success[role=status]')).toContainText('Changes saved');
  expect(f.writes.at(-1)?.body.name).toBe('Updated Test Hotel');
  await page.goto('/payments/providers');
  await page.getByRole('radio', { name: /Flutterwave/ }).check();
  await page.getByRole('button', { name: 'Save payment provider' }).click();
  await expect(page.locator('.policy-save-status[role=status]')).toContainText('Changes saved');
  expect(f.writes.at(-1)?.body).toMatchObject({
    pspProvider: 'flutterwave',
    pmsProvider: 'local_ledger',
    pmsCredentialsRef: 'vault://test/pms',
  });
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
});
test('staff invitation uses a focused drawer and confirms provider acceptance', async ({
  page,
}) => {
  const f = await adminFixture(page);
  await page.goto('/access/staff');
  await expect(page.getByRole('heading', { name: 'Staff team' })).toBeVisible();
  await page.getByRole('button', { name: 'Invite staff member', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite staff member' });
  await expect(dialog).toBeVisible();
  const originalViewport = page.viewportSize()!;
  for (const width of [320, 390, 768, 1920]) {
    await page.setViewportSize({ width, height: 720 });
    const dimensions = await dialog.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      const controls = Array.from(el.querySelectorAll('input, select, button[type=submit]'));
      return {
        fits:
          el.scrollWidth <= el.clientWidth &&
          controls.every((control) => {
            const box = control.getBoundingClientRect();
            return box.left >= bounds.left + 12 && box.right <= bounds.right - 12;
          }),
        nameTop: controls[0]!.getBoundingClientRect().top,
        emailTop: controls[1]!.getBoundingClientRect().top,
      };
    });
    expect(dimensions.fits, 'Drawer field gutters at ' + width).toBe(true);
    expect(dimensions.nameTop === dimensions.emailTop).toBe(width >= 768);
  }
  await page.setViewportSize(originalViewport);
  await dialog.getByLabel('Full name').fill('Sam Jordan');
  await dialog.getByLabel('Work email').fill('sam@example.test');
  await dialog.getByRole('button', { name: 'Create secure invitation' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.form-success[role=status]')).toContainText(
    'Invitation email accepted by the provider for sam@example.test.',
  );
  await expect(page.locator('.secure-link-notice')).toHaveCount(0);
  expect(f.writes.find((w) => w.path.endsWith('/invitations'))?.body).toMatchObject({
    name: 'Sam Jordan',
    email: 'sam@example.test',
    propertyId,
  });
  await fits(page);
});
test('a direct invitation link opens an editable draft and sends once when submitted', async ({
  page,
}) => {
  const fixture = await adminFixture(page);
  await page.goto(
    '/access/staff?property=' +
      propertyId +
      '#invite=Example+Manager&email=manager%40example.invalid&role=manager',
  );
  const dialog = page.getByRole('dialog', { name: 'Invite staff member' });
  await expect(dialog.getByLabel('Full name')).toHaveValue('Example Manager');
  await expect(dialog.getByLabel('Work email')).toHaveValue('manager@example.invalid');
  await expect(dialog.getByLabel('Initial role')).toHaveValue('manager');
  await expect(dialog.getByLabel('Outlet scope')).toHaveValue('');
  await expect(dialog.locator('select[name=propertyId]')).toHaveValue(propertyId);
  expect(fixture.writes).toHaveLength(0);
  expect(new URL(page.url()).hash).toBe('');
  await dialog.getByRole('button', { name: 'Create secure invitation' }).click();
  await expect(page.locator('.form-success')).toContainText('manager@example.invalid');
  expect(fixture.writes.filter((w) => w.path.endsWith('/invitations'))).toHaveLength(1);
});
test('unconfirmed invitation email provides a private fallback link', async ({ page }) => {
  await adminFixture(page);
  await page.route('**/api/v1/admin/staff/invitations', (route) =>
    route.fulfill({
      status: 201,
      json: {
        activationUrl: 'https://staff.example.test/activate#token=fallback',
        expiresAt: '2026-12-06T09:10:00Z',
        delivery: 'email_unconfirmed',
      },
    }),
  );
  await page.goto('/access/staff');
  await page.getByRole('button', { name: 'Invite staff member', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite staff member' });
  await dialog.getByLabel('Full name').fill('Invited tester');
  await dialog.getByLabel('Work email').fill('invitee@example.test');
  await dialog.getByRole('button', { name: 'Create secure invitation' }).click();
  await expect(page.getByRole('alert')).toContainText('did not confirm acceptance');
  await expect(page.locator('.secure-link-notice')).toContainText('#token=fallback');
});
test('staff ID issuance, protected download, PIN retry and revocation work in dialogs', async ({
  page,
}) => {
  const f = await adminFixture(page);
  await page.goto('/access/staff');
  await page.getByRole('button', { name: 'ID cards', exact: true }).click();
  await page.getByRole('button', { name: 'Issue ID card', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: /Issue ID card/ });
  await expect(drawer).toBeVisible();
  await drawer
    .getByRole('combobox', { name: 'Design', exact: true })
    .selectOption('midnight_brass');
  await expect(
    drawer.getByRole('combobox', { name: 'Design', exact: true }).locator('option'),
  ).toHaveCount(15);
  await drawer
    .getByRole('combobox', { name: 'Card orientation', exact: true })
    .selectOption('landscape');
  await drawer.getByLabel('Six-digit PIN', { exact: true }).fill('482795');
  await drawer.getByLabel('Confirm PIN', { exact: true }).fill('482795');
  await drawer.getByRole('button', { name: 'Issue card', exact: true }).click();
  await approve(page);
  await expect(drawer).not.toBeVisible();
  await expect(
    page.getByText('Card issued. Download both sides and deliver the PIN separately.'),
  ).toBeVisible();
  expect(f.writes.find((w) => w.path.endsWith(`/staff/${staffId}/cards`))?.body).toMatchObject({
    design: 'midnight_brass',
    orientation: 'landscape',
    pin: '482795',
  });
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download ID', exact: true }).click();
  await approve(page);
  expect((await waiting).suggestedFilename()).toBe('hotelqr-staff-cards.pdf');
  await page.getByRole('button', { name: 'Reset PIN', exact: true }).click();
  const pin = page.getByRole('dialog', { name: 'Reset badge PIN' });
  await pin.getByLabel('Reason').fill('Identity checked by hotel owner.');
  await pin.getByLabel('Six-digit PIN', { exact: true }).fill('582936');
  await pin.getByLabel('Confirm PIN', { exact: true }).fill('582936');
  await pin.getByRole('button', { name: 'Reset PIN and sign out sessions' }).click();
  await approve(page);
  await expect(pin.getByRole('alert')).toContainText('Please retry');
  await expect(pin.getByLabel('Six-digit PIN', { exact: true })).toHaveValue('582936');
  await pin.getByRole('button', { name: 'Reset PIN and sign out sessions' }).click();
  await approve(page);
  await expect(pin).not.toBeVisible();
  await page.getByRole('button', { name: 'Revoke', exact: true }).click();
  const revoke = page.getByRole('dialog', { name: 'Revoke staff card' });
  await revoke.getByLabel('Reason').fill('Lost card reported during shift.');
  await revoke.getByRole('button', { name: 'Revoke and sign out sessions' }).click();
  await approve(page);
  await expect(revoke).not.toBeVisible();
  await expect(page.locator('.staff-card-list')).toContainText('Revoked');
  await expect(page.getByRole('button', { name: 'Download ID', exact: true })).toHaveCount(0);
  expect(
    f.writes.find((w) => w.method === 'DELETE' && w.path.endsWith(`/cards/${cardId}`)),
  ).toBeTruthy();
  await fits(page);
});
for (const [provider, label, issuer] of [
  [
    'entra',
    'Microsoft Entra ID',
    'https://login.microsoftonline.com/11111111-1111-4111-8111-111111111111/v2.0',
  ],
  ['google', 'Google Workspace', 'https://accounts.google.com'],
  ['okta', 'Okta', 'https://hotel.okta.com/oauth2/default'],
] as const) {
  test(`${label} can be configured, saved and tested without exposing its client secret`, async ({
    page,
  }) => {
    const f = await adminFixture(page);
    await page.goto('/access/sso');
    await page.getByRole('radio', { name: label, exact: true }).check();
    if (provider === 'entra')
      await page.getByLabel('Directory tenant ID').fill('11111111-1111-4111-8111-111111111111');
    if (provider === 'okta') await page.getByLabel('Issuer URL').fill(issuer);
    await page.getByLabel('Application / client ID').fill('hotel-client-id');
    await page.getByLabel('Client secret', { exact: false }).fill('provider-secret-value');
    await page.getByLabel('Allowed company email domains').fill('hotel.com');
    await page.getByRole('button', { name: 'Save corporate SSO' }).click();
    await approve(page);
    await expect(page.locator('.form-success[role=status]')).toContainText(
      'Corporate SSO settings saved',
    );
    expect(f.writes.find((w) => w.path.endsWith('/sso'))?.body).toMatchObject({
      provider,
      issuer,
      clientId: 'hotel-client-id',
      autoProvision: false,
      defaultRole: 'front_desk',
    });
    await expect(page.getByLabel('Client secret', { exact: false })).toHaveValue('');
    await page.reload();
    await expect(page.getByRole('radio', { name: label, exact: true })).toBeChecked();
    await expect(page.getByLabel('Client secret', { exact: false })).toHaveValue('');
    f.proof(false);
    await page.getByRole('button', { name: 'Test saved connection' }).click();
    await expect(page.locator('.form-success[role=status]')).toContainText(
      'Discovery and signing keys',
    );
    await fits(page);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  });
}
test('card design library offers all formats and batch exports only selected issued cards', async ({
  page,
}) => {
  const f = await adminFixture(page);
  f.cards.push({
    id: cardId,
    userId: staffId,
    label: 'Staff ID',
    design: 'signature_evergreen',
    orientation: 'portrait',
    expiresAt: '2030-12-31T00:00:00Z',
    revokedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    user: { id: staffId, name: 'Alex Morgan', employeeNumber: 'HQ-0024', status: 'active' },
  });
  await page.goto('/access/cards');
  await expect(page.getByRole('heading', { name: 'Badge & PIN · Staff ID cards' })).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Design', exact: true }).locator('option'),
  ).toHaveCount(15);
  await expect(
    page.getByRole('combobox', { name: 'Export format', exact: true }).locator('option'),
  ).toHaveCount(6);
  await page.getByRole('checkbox', { name: 'Select Staff ID for Alex Morgan' }).check();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export selected (1/30)' }).click();
  await approve(page);
  await waiting;
  expect(f.writes.at(-1)?.body).toMatchObject({ badgeIds: [cardId], format: 'pdf', side: 'both' });
  await fits(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: `/tmp/hotelqr-access-cards-${test.info().project.name}.png`,
    fullPage: true,
  });
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
});

test('navigation exposes all administration groups at every screen size', async ({ page }) => {
  await adminFixture(page);
  await page.goto('/settings/general');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const mobile = await menu.isVisible();
  if (mobile) await menu.click();
  const scope = mobile
    ? page.getByRole('dialog', { name: 'QR Admin menu' })
    : page.locator('.owner-sidebar');
  await expect(scope.getByRole('link', { name: 'General Settings', exact: true })).toBeVisible();
  await scope.getByRole('button', { name: 'Access & Audit', exact: true }).click();
  await expect(scope.getByRole('link', { name: 'Staff Management', exact: true })).toBeVisible();
  await scope.getByRole('link', { name: 'Corporate SSO', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Corporate SSO', exact: true })).toBeVisible();
  if (mobile) {
    await expect(page.getByRole('dialog', { name: 'QR Admin menu' })).not.toBeVisible();
    await menu.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'QR Admin menu' })).not.toBeVisible();
    await expect(menu).toBeFocused();
  }
  await fits(page);
});

test('owner can choose no outlet without falling back to the property', async ({ page }) => {
  const fixture = await adminFixture(page);
  await page.goto('/access/staff');
  await page.getByRole('button', { name: 'Invite staff member', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite staff member' });
  await dialog.getByLabel('Full name').fill('Unassigned test');
  await dialog.getByLabel('Work email').fill('no-access@example.test');
  await dialog.getByLabel('Initial role').selectOption('cashier');
  await dialog.getByLabel('Outlet scope').selectOption('unassigned');
  await expect(dialog.getByText(/intended role grants no permissions/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Create secure invitation' }).click();
  await expect(dialog).not.toBeVisible();
  expect(fixture.writes.find((w) => w.path.endsWith('/invitations'))?.body).toMatchObject({
    outletId: 'unassigned',
    role: 'cashier',
    propertyId,
  });
});
test('owner submits a mixed batch exactly once with 96 hour invitations', async ({ page }) => {
  await adminFixture(page);
  const rows = [
    'manager',
    'manager',
    'accountant',
    'front_desk',
    'cashier',
    'cashier',
    'bar',
    'bar',
    'bar',
    'bar',
    'waiter',
    'waiter',
    'waiter',
  ].map((role, i) => ({
    role,
    propertyId,
    expiresInHours: 96,
    outletId: i < 4 ? null : 'unassigned',
    email: 'staff' + i + '@example.test',
    name: 'Staff ' + i,
  }));
  const posted: unknown[] = [];
  await page.route('**/staff-invitation-queue', (r) => r.fulfill({ json: rows }));
  await page.route('**/staff/invitations?createOnly=true', (r) => {
    posted.push(r.request().postDataJSON());
    return r.fulfill({ json: { delivery: 'email_accepted' } });
  });
  await page.goto('/access/staff');
  const send = page.getByRole('button', { name: 'Send 13 invitations' });
  await expect(send).toBeVisible();
  expect(posted).toHaveLength(0);
  await fits(page);
  await send.click();
  await expect(page.getByText('13 accepted by email provider · 0 need review')).toBeVisible();
  expect(posted).toEqual(rows);
  await expect(send).toHaveCount(0);
});
