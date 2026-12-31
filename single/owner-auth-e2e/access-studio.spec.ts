import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { accessFixture, secondStaffId } from './access-fixture.js';
import { staffId, propertyId } from './administration-fixture.js';
const tab = async (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
test('owner password validation preserves input after an API failure and signs out after success', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/security');
  await page.getByLabel('Current password', { exact: true }).fill('current-owner-pass');
  await page.getByLabel('New password', { exact: true }).fill('replacement-owner-pass');
  await page.getByLabel('Confirm new password', { exact: true }).fill('different-password');
  await tab(page, 'Change password and sign out');
  await expect(page.getByRole('alert')).toContainText('must match');
  expect(f.attempts).toHaveLength(0);
  await page.getByLabel('Confirm new password', { exact: true }).fill('replacement-owner-pass');
  f.failSave(true);
  await tab(page, 'Change password and sign out');
  await expect(page.getByRole('alert')).toContainText('Please retry');
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue(
    'replacement-owner-pass',
  );
  f.failSave(false);
  await tab(page, 'Change password and sign out');
  await expect(page).toHaveURL(/\/login$/);
  expect(f.attempts.at(-1)?.body).toEqual({
    currentPassword: 'current-owner-pass',
    newPassword: 'replacement-owner-pass',
  });
});
test('ending owner sessions uses a cancelable dialog and prevents duplicate writes', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/security');
  await expect(page.locator('.access-session')).toHaveCount(1);
  await tab(page, 'Sign out all devices');
  await tab(page, 'Keep sessions');
  expect(f.attempts).toHaveLength(0);
  await tab(page, 'Sign out all devices');
  f.hold(true);
  await tab(page, 'Confirm sign out');
  await expect.poll(() => f.attempts.length).toBe(1);
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Confirm sign out', exact: true }),
  ).toBeDisabled();
  f.hold(false);
  f.release();
  await expect(page).toHaveURL(/\/login$/);
});
test('staff profile drawer always edits the selected person and retains failed changes', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/staff');
  await tab(page, 'Edit staff profile');
  let drawer = page.getByRole('dialog');
  await expect(drawer.getByLabel('Full name', { exact: true })).toHaveValue('Alex Morgan');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Jamie Rivers.*Front desk/ }).click();
  await tab(page, 'Edit staff profile');
  drawer = page.getByRole('dialog');
  await expect(drawer.getByLabel('Full name', { exact: true })).toHaveValue('Jamie Rivers');
  await drawer.getByLabel('Full name', { exact: true }).fill('Jamie Taylor');
  f.failSave(true);
  await drawer.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('Please retry');
  f.failSave(false);
  await drawer.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(f.attempts.at(-1)?.path).toContain(secondStaffId);
  expect(f.users[0].name).toBe('Alex Morgan');
  expect(f.users[1].name).toBe('Jamie Taylor');
});
test('staff profile drawer protects an unsaved draft and can remove a portrait', async ({
  page,
}) => {
  const f = await accessFixture(page);
  f.users[0].photoDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aU1cAAAAASUVORK5CYII=';
  await page.goto('/access/staff');
  await tab(page, 'Edit staff profile');
  const drawer = page.getByRole('dialog');
  await drawer
    .getByRole('combobox', { name: 'Department', exact: true })
    .selectOption('Front office');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Remove portrait', exact: true }).click();
  await drawer.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(f.attempts.at(-1)?.body).toMatchObject({ department: 'Front office', photoDataUrl: null });
});
test('staff guidance explains role replacement and security without changing access', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/staff');
  const guide = page.locator('.staff-action-guide');
  await guide.locator('summary').click();
  await expect(guide).toContainText('Entire property');
  await expect(guide).toContainText('Complete MFA');
  await expect(guide).toContainText('Security');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await tab(page, 'Roles & scope');
  await expect(page.locator('.staff-role-hint')).toContainText('Edit to replace');
  expect(f.attempts).toHaveLength(0);
});
test('staff roles and credential operations preserve selected identity and explicit reasons', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/staff');
  await tab(page, 'Roles & scope');
  await tab(page, 'Assign role');
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Role', { exact: true }).selectOption('runner');
  await drawer.getByRole('button', { name: 'Add role', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(f.users[0].roleAssignments.some((role) => role.role === 'runner')).toBe(true);
  await tab(page, 'Security');
  await page
    .getByLabel('Required operational reason')
    .fill('Verified identity during the current shift.');
  await tab(page, 'Reset authenticator');
  await expect(page.getByRole('dialog')).toContainText('Alex Morgan');
  await tab(page, 'Confirm action');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.attempts.at(-1)?.path).toContain(`${staffId}/mfa-reset`);
  expect(f.attempts.at(-1)?.body.reason).toBe('Verified identity during the current shift.');
  await tab(page, 'Suspend access');
  await tab(page, 'Confirm action');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.users[0].status).toBe('suspended');
  await tab(page, 'Restore active access');
  await tab(page, 'Confirm action');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.users[0].status).toBe('active');
});
test('password-reset acceptance shows the account and no bearer link', async ({ page }) => {
  await accessFixture(page);
  await page.route('**/admin/staff/*/password-reset', (route) =>
    route.fulfill({
      json: {
        delivery: 'email_accepted',
        sessionsRevoked: true,
        expiresAt: '2026-12-20T23:30:00Z',
      },
    }),
  );
  await page.goto('/access/staff');
  await tab(page, 'Security');
  await page.getByLabel('Required operational reason').fill('Identity verified at reception.');
  await tab(page, 'Email password reset');
  await tab(page, 'Confirm action');
  await expect(
    page.getByRole('status').filter({ hasText: 'Email provider accepted' }),
  ).toContainText('alex@example.test');
  await expect(page.locator('.secure-link-notice')).toHaveCount(0);
});
test('password-reset links remain available after a failed copy and a failed action can retry', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/staff');
  await tab(page, 'Security');
  await page
    .getByLabel('Required operational reason')
    .fill('Verified identity during the current shift.');
  f.failSave(true);
  await tab(page, 'Email password reset');
  await tab(page, 'Confirm action');
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Please retry');
  f.failSave(false);
  await tab(page, 'Confirm action');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.secure-link-notice')).toContainText('one-time-reset');
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('Clipboard unavailable')) },
    }),
  );
  await tab(page, 'Copy link');
  await expect(page.locator('.secure-link-notice').getByRole('alert')).toContainText('manually');
  await tab(page, 'I have transferred it');
  await expect(page.locator('.secure-link-notice')).toHaveCount(0);
});
test('custom OIDC saves with a cleared secret and detects changed saved revisions', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/sso');
  await page.getByRole('radio', { name: 'Custom OIDC', exact: true }).check();
  await page.getByLabel('Issuer URL', { exact: true }).fill('https://identity.example.test');
  await page.getByLabel('Application / client ID', { exact: true }).fill('client-id');
  await page.getByLabel('Client secret', { exact: true }).fill('private-client-secret');
  await page.getByLabel('Allowed company email domains', { exact: true }).fill('hotel.example');
  await tab(page, 'Save corporate SSO');
  await expect(page.locator('.form-success[role=status]')).toContainText(
    'Corporate SSO settings saved',
  );
  await expect(page.getByLabel('Client secret', { exact: true })).toHaveValue('');
  await page.getByLabel('Button label', { exact: true }).fill('Continue with the hotel');
  f.access.sso.revision++;
  await tab(page, 'Save corporate SSO');
  await expect(
    page.getByRole('button', { name: 'Load latest settings', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Button label', { exact: true })).toHaveValue(
    'Continue with the hotel',
  );
  await tab(page, 'Load latest settings');
  await expect(
    page.getByRole('button', { name: 'Save corporate SSO', exact: true }),
  ).toBeDisabled();
});
test('SSO connection changes require a fresh secret and navigation can keep the draft', async ({
  page,
}) => {
  const f = await accessFixture(page);
  Object.assign(f.access.sso, {
    provider: 'google',
    issuer: 'https://accounts.google.com',
    clientId: 'old-client',
    secretConfigured: true,
    allowedEmailDomains: ['hotel.example'],
  });
  await page.goto('/access/sso');
  await page.getByLabel('Application / client ID', { exact: true }).fill('new-client');
  await tab(page, 'Save corporate SSO');
  await expect(page.getByRole('alert')).toContainText('Enter a client secret');
  page.once('dialog', (dialog) => dialog.dismiss());
  if (await page.locator('.access-mobile-nav').isVisible())
    await page.getByLabel('Access & Audit page', { exact: true }).selectOption('access/audit');
  else
    await page
      .getByRole('navigation', { name: 'Access and audit pages' })
      .getByRole('link', { name: 'Audit History', exact: true })
      .click();
  await expect(page).toHaveURL(/\/access\/sso$/);
  await expect(page.getByLabel('Application / client ID', { exact: true })).toHaveValue(
    'new-client',
  );
});
test('badge policy changes require review and batch export retains all formats and sides', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/cards');
  await tab(page, 'Disable badge sign-in');
  await tab(page, 'Keep current policy');
  expect(f.access.badgeEnabled).toBe(true);
  await tab(page, 'Disable badge sign-in');
  await tab(page, 'Confirm badge policy');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.access.badgeEnabled).toBe(false);
  await tab(page, 'Enable badge sign-in');
  await tab(page, 'Confirm badge policy');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.access.badgeEnabled).toBe(true);
  await page
    .getByRole('checkbox', { name: 'Select Staff ID for Alex Morgan', exact: true })
    .check();
  for (const format of ['pdf', 'a4', 'png', 'jpeg', 'svg', 'zip']) {
    await page.getByLabel('Export format', { exact: true }).selectOption(format);
    await page.getByLabel('Sides', { exact: true }).selectOption('back');
    const waiting = page.waitForEvent('download');
    await tab(page, 'Export selected (1/30)');
    await waiting;
    expect(f.writes.at(-1)?.body).toMatchObject({
      format,
      side: 'back',
      badgeIds: [f.cards[0].id],
    });
  }
  await tab(page, 'Clear selection');
  await expect(
    page.getByRole('button', { name: 'Export selected (0/30)', exact: true }),
  ).toBeDisabled();
});
test('audit filters apply explicitly, paginate, validate times and expose full evidence', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/audit');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  await tab(page, 'Next');
  await expect(page.locator('.access-pagination')).toContainText('Page 2');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  await tab(page, 'Previous');
  await page
    .getByRole('button', { name: /View event/ })
    .first()
    .click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText('192.0.2.1');
  await expect(drawer).toContainText('HotelQR fixture browser');
  await expect(drawer).toContainText('invited');
  await expect(drawer).toContainText('active');
  await page.keyboard.press('Escape');
  await page.getByLabel('Exact action', { exact: true }).fill('admin.staff.updated');
  await tab(page, 'Apply filters');
  await expect
    .poll(() => f.reads.some((url) => url.includes('action=admin.staff.updated')))
    .toBe(true);
  await page.getByLabel('From', { exact: true }).fill('2026-11-11T12:00');
  await page.getByLabel('To', { exact: true }).fill('2026-11-10T12:00');
  await tab(page, 'Apply filters');
  await expect(page.getByRole('alert')).toContainText('end time');
  await tab(page, 'Clear filters');
  await expect(page.getByLabel('Exact action', { exact: true })).toHaveValue('');
});
test('privacy distinguishes declined and withdrawn consent and paginates returned decisions', async ({
  page,
}) => {
  await accessFixture(page);
  await page.goto('/access/privacy');
  await expect(page.locator('.access-count')).toContainText('42 matching');
  await tab(page, 'Next');
  await expect(page.locator('.access-pagination')).toContainText('2 / 3');
  await page.getByLabel('Decision', { exact: true }).selectOption('declined');
  await expect(page.locator('.access-table')).toContainText('Declined');
  expect(await page.locator('.access-table tbody .access-tag').allTextContents()).not.toContain(
    'Withdrawn',
  );
  await page.getByLabel('Search consent records', { exact: true }).fill('nothing-matches');
  await expect(
    page.getByText('No consent decisions match these filters.', { exact: true }),
  ).toBeVisible();
});
test('privacy exports the selected subject and erasure retains reason after failure', async ({
  page,
}) => {
  const f = await accessFixture(page);
  await page.goto('/access/privacy');
  await page.getByLabel('Staff subject', { exact: true }).selectOption(secondStaffId);
  const waiting = page.waitForEvent('download');
  await tab(page, 'Export JSON');
  expect((await waiting).suggestedFilename()).toContain(secondStaffId);
  expect(f.attempts.at(-1)?.body.userId).toBe(secondStaffId);
  await tab(page, 'Erase identity');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Jamie Rivers');
  await dialog
    .getByLabel('Verified decision reason', { exact: true })
    .fill('Verified request and authorised erasure.');
  await dialog.getByLabel('Type ERASE to confirm', { exact: true }).fill('ERASE');
  f.failSave(true);
  await tab(page, 'Confirm identity erasure');
  await expect(dialog.getByRole('alert')).toContainText('Please retry');
  f.failSave(false);
  await tab(page, 'Confirm identity erasure');
  await expect(dialog).toHaveCount(0);
  expect(f.attempts.at(-1)?.body).toEqual({
    userId: secondStaffId,
    reason: 'Verified request and authorised erasure.',
  });
  expect(f.users[0].name).toBe('Alex Morgan');
});
const pages = [
  ['security', 'Account Security', '/auth/sessions'],
  ['staff', 'Staff team', '/admin/staff'],
  ['cards', 'Badge & PIN · Staff ID cards', `/staff-access/properties/${propertyId}/cards`],
  ['sso', 'Corporate SSO', '/staff-access/properties'],
  ['audit', 'Audit history', '/admin/audit'],
  ['privacy', 'Privacy register', '/privacy/consents'],
] as const;
for (const [path, title, fail] of pages) {
  test(`${path}: loading failure is recoverable and does not show a false empty state`, async ({
    page,
  }) => {
    const f = await accessFixture(page);
    f.failRead(fail);
    await page.goto(`/access/${path}`);
    await expect(
      page.getByRole('button', { name: 'Retry loading', exact: true }).first(),
    ).toBeVisible({ timeout: 20000 });
    f.failRead('');
    await page.getByRole('button', { name: 'Retry loading', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry loading', exact: true })).toHaveCount(0);
  });
  test(`${path}: responsive layout and keyboard controls remain accessible`, async ({ page }) => {
    test.setTimeout(90000);
    await accessFixture(page);
    await page.goto(`/access/${path}`);
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.getByText('Loading saved records…', { exact: true })).toHaveCount(0);
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1366, 900],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${path} overflow ${width}`,
      ).toBe(true);
      for (const control of await page
        .locator(
          '.access-content input:visible:not(:disabled),.access-content select:visible:not(:disabled)',
        )
        .all()) {
        await control.focus();
        await expect(control).toBeInViewport();
      }
      await page.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        scrollTo(0, 0);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      if ([1440, 390, 320].includes(width))
        await page.screenshot({
          path: test.info().outputPath(`${path}-${test.info().project.name}-${width}.png`),
          fullPage: width === 1440,
        });
    }
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  });
}

test('privacy can load older decisions beyond the first two hundred records', async ({ page }) => {
  const f = await accessFixture(page);
  for (let index = 42; index < 205; index++)
    f.consents.push({ ...f.consents[0], id: `consent-${index}` });
  await page.goto('/access/privacy');
  await expect(page.locator('.access-count')).toContainText('200 matching');
  await tab(page, 'Load older decisions');
  await expect(page.locator('.access-count')).toContainText('205 matching');
  await expect(page.getByRole('button', { name: 'Load older decisions', exact: true })).toHaveCount(
    0,
  );
  expect(f.reads.some((url) => url.includes('cursor=consent-199'))).toBe(true);
});
test('staff card batch selection enforces the thirty-card export limit', async ({ page }) => {
  const f = await accessFixture(page);
  for (let index = 1; index < 35; index++)
    f.cards.push({
      ...f.cards[0],
      id: `44444444-4444-4444-8444-${String(index).padStart(12, '0')}`,
      label: `Staff ID ${index}`,
    });
  await page.goto('/access/cards');
  const choices = page.locator('.access-issued-cards input[type=checkbox]');
  await expect(choices).toHaveCount(35);
  for (let index = 0; index < 30; index++) await choices.nth(index).check();
  await expect(choices.nth(30)).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Export selected (30/30)', exact: true }),
  ).toBeEnabled();
  await tab(page, 'Clear selection');
  await expect(choices.nth(30)).toBeEnabled();
});
test('staff, audit and erasure drawers fit phones, tablets and short landscape screens', async ({
  page,
}) => {
  test.setTimeout(90000);
  const f = await accessFixture(page);
  for (const [path, open] of [
    ['staff', 'Edit staff profile'],
    ['audit', 'event'],
    ['privacy', 'Erase identity'],
  ] as const) {
    await page.goto(`/access/${path}`);
    for (const [width, height] of [
      [320, 568],
      [768, 1024],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      if (open === 'event')
        await page
          .getByRole('button', { name: /View event/ })
          .first()
          .click();
      else await tab(page, open);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      for (const control of await dialog
        .locator(
          'input:not([type=file]):not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)',
        )
        .all()) {
        await control.focus();
        await expect(control).toBeInViewport();
      }
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  }
  expect(f.attempts).toHaveLength(0);
});

for (const [section, title, singular, kind, field] of [
  ['access/departments', 'Departments', 'department', 'departments', 'Department'],
  ['access/job-titles', 'Job Titles', 'job title', 'jobTitles', 'Job title'],
] as const) {
  test(
    'manage ' + title + ' on its own page and use the updated invitation dropdown',
    async ({ page }) => {
      await accessFixture(page);
      const entries = [{ id: 'existing', name: 'Existing entry', _count: { users: 1 } }];
      await page.route(/\/staff-directory-options(?:\/|$)/, async (route) => {
        const req = route.request();
        if (req.method() === 'GET')
          return route.fulfill({ json: { departments: [], jobTitles: [], [kind]: entries } });
        const path = new URL(req.url()).pathname;
        expect(path.endsWith('/' + kind + (req.method() === 'POST' ? '' : '/new-entry'))).toBe(
          true,
        );
        if (req.method() === 'POST')
          entries.push({ id: 'new-entry', name: req.postDataJSON().name, _count: { users: 0 } });
        if (req.method() === 'PATCH') entries[1].name = req.postDataJSON().name;
        if (req.method() === 'DELETE') entries.pop();
        return route.fulfill({ json: { id: 'new-entry' } });
      });
      await page.goto('/access/staff');
      await expect(page.getByRole('heading', { name: 'Staff team', exact: true })).toBeVisible();
      if (await page.locator('.access-mobile-nav').isVisible()) {
        await page.getByLabel('Access & Audit page', { exact: true }).selectOption(section);
      } else {
        await page
          .getByRole('navigation', { name: 'Access and audit pages' })
          .getByRole('link', { name: title, exact: true })
          .click();
      }
      await expect(page).toHaveURL(new RegExp('/' + section + '$'));
      await page.reload();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete Existing entry' })).toBeDisabled();
      await tab(page, 'Add ' + singular);
      await page.getByLabel('New ' + singular).fill('Concierge service');
      await tab(page, 'Save ' + singular);
      await tab(page, 'Rename Concierge service');
      await page.getByLabel('Rename ' + singular).fill('Guest relations');
      await tab(page, 'Save ' + singular);
      await page
        .getByRole('searchbox', { name: 'Search ' + title.toLowerCase(), exact: true })
        .fill('guest');
      await expect(page.getByRole('button', { name: 'Rename Guest relations' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Rename Existing entry' })).toHaveCount(0);
      const panel = page.getByRole('region', { name: title + ' directory' });
      expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.goto('/access/staff');
      await tab(page, 'Invite staff member');
      const drawer = page.getByRole('dialog');
      await drawer
        .getByRole('combobox', { name: field, exact: true })
        .selectOption('Guest relations');
      await expect(drawer.getByRole('combobox', { name: field, exact: true })).toHaveValue(
        'Guest relations',
      );
      page.once('dialog', (d) => d.accept());
      await tab(page, 'Close panel');
      await page.goto('/' + section);
      await tab(page, 'Delete Guest relations');
      await tab(page, 'Confirm deletion');
      await expect(page.getByRole('button', { name: 'Delete Existing entry' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Delete Guest relations' })).toHaveCount(0);
    },
  );
}

test('profile drawer keeps fields inset and its close button reachable on short screens', async ({
  page,
}) => {
  await accessFixture(page);
  await page.goto('/access/staff');
  await tab(page, 'Edit staff profile');
  const dialog = page.getByRole('dialog');
  for (const width of [320, 390, 768, 1920]) {
    await page.setViewportSize({ width, height: 480 });
    const dimensions = await dialog.evaluate((el) => {
      const frame = el.getBoundingClientRect();
      const body = el.querySelector('.admin-drawer-body')!;
      const boxes = Array.from(body.querySelectorAll('input, select, button'), (field) =>
        field.getBoundingClientRect(),
      );
      const close = el.querySelector('header button')!;
      const top = close.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight;
      return {
        aligned: boxes.every((box) => box.left >= frame.left + 12 && box.right <= frame.right - 12),
        fits: body.scrollWidth <= body.clientWidth && frame.right <= window.innerWidth,
        headerStable: close.getBoundingClientRect().top === top,
        saveReachable:
          body.querySelector('button[type=submit]')!.getBoundingClientRect().bottom <= frame.bottom,
      };
    });
    expect(dimensions, String(width)).toEqual({
      aligned: true,
      fits: true,
      headerStable: true,
      saveReachable: true,
    });
  }
});
