import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { securityFixture, securityId } from './security-fixture.js';
test.setTimeout(60000);
const path = '/security';
async function ready(page: Page) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Account Security' })).toBeVisible();
  await expect(page.locator('#security-sessions .staff-security-records')).toBeVisible();
}
async function password(page: Page, current = 'Old-password-123!', next = 'New-private-456!') {
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Current password', { exact: true }).fill(current);
  await d.getByLabel('New password', { exact: true }).fill(next);
  await d.getByLabel('Confirm new password', { exact: true }).fill(next);
  return d;
}
async function close(page: Page) {
  await page.keyboard.press('Escape');
  const discard = page.getByRole('button', { name: 'Discard changes', exact: true });
  if (await discard.isVisible()) await discard.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function fits(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
async function axe(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
}

test('security overview shows personal records and only active cards can change PIN', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await ready(page);
  await expect(page.locator('.staff-security-profile')).toContainText('Jamie Staff');
  await expect(page.locator('.ops-summary article').nth(1).locator('strong')).toHaveText('2');
  await expect(page.locator('.ops-summary article').nth(2).locator('strong')).toHaveText('2');
  await expect(page.locator('.ops-summary article').nth(3).locator('strong')).toHaveText('2');
  await expect(page.locator('#security-cards .staff-security-records > li')).toHaveCount(4);
  await expect(
    page.getByRole('button', { name: 'Change PIN for Expired card', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Change PIN for Replaced card', exact: true }),
  ).toBeDisabled();
  await page.getByLabel('Filter staff cards').selectOption('active');
  await expect(page.locator('#security-cards .staff-security-records > li')).toHaveCount(2);
  await page.getByLabel('Filter staff cards').selectOption('revoked');
  await expect(page.locator('#security-cards .staff-security-records > li')).toHaveCount(1);
  expect(f.writes).toHaveLength(0);
});
test('password validation, visibility and discard protect in-progress entries', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await ready(page);
  let d = await password(page, 'Old-password-123!', 'short');
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('12–256');
  await expect(d.getByRole('alert')).toBeFocused();
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('New password', { exact: true }).fill('New-private-456!');
  await d.getByRole('button', { name: 'Show new password', exact: true }).click();
  await expect(d.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
  await d.getByRole('button', { name: 'Hide new password', exact: true }).click();
  await expect(d.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'password');
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('must match');
  await page.keyboard.press('Escape');
  await expect(d.getByText('Discard your unsaved security changes?')).toBeVisible();
  await d.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(d.getByLabel('New password', { exact: true })).toHaveValue('New-private-456!');
  await close(page);
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  d = page.getByRole('dialog');
  await expect(d.getByLabel('Current password', { exact: true })).toHaveValue('');
  await expect(d.getByLabel('New password', { exact: true })).toHaveValue('');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('New-private-456!');
});
test('wrong current password stays in the form without refreshing or discarding the session', async ({
  page,
}) => {
  const f = await securityFixture(page);
  f.state.passwordFailure = 'wrong';
  await ready(page);
  const d = await password(page);
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('Current password is incorrect');
  await expect(page).toHaveURL(/\/security$/);
  await expect(d.getByLabel('New password', { exact: true })).toHaveValue('New-private-456!');
  expect(f.writes.filter((w) => w.path.endsWith('/refresh'))).toHaveLength(0);
  expect(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.access'))).toBe(
    'security-test-token',
  );
  expect(await page.evaluate(() => localStorage.getItem('hotelqr.staff.session'))).toBe('1');
});
test('a refreshed token still treats wrong password as validation rather than logout', async ({
  page,
}) => {
  const f = await securityFixture(page);
  f.state.passwordFailure = 'expired-then-wrong';
  f.state.refreshSuccess = true;
  await ready(page);
  const d = await password(page);
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('Current password is incorrect');
  await expect(page).toHaveURL(/\/security$/);
  expect(f.writes.filter((w) => w.path.endsWith('/refresh'))).toHaveLength(1);
  expect(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.access'))).toBe(
    'refreshed-security-token',
  );
});
test('genuine expired credentials still clear access and return to sign-in', async ({ page }) => {
  const f = await securityFixture(page);
  f.state.passwordFailure = 'expired';
  await ready(page);
  const d = await password(page);
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.access'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('hotelqr.staff.user'))).toBeNull();
});
test('successful password change prevents duplicate writes and signs out without a discard prompt', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await ready(page);
  const prompts: string[] = [];
  page.on('dialog', async (d) => {
    prompts.push(d.message());
    await d.dismiss();
  });
  const d = await password(page);
  f.state.hold = true;
  await d.getByRole('button', { name: 'Change password and sign out' }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(d.getByRole('button', { name: 'Close panel' })).toBeDisabled();
  await expect(d.getByRole('button', { name: 'Updating security…', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  f.release();
  await expect(page).toHaveURL(/\/login$/);
  expect(f.writes[0].body).toEqual({
    currentPassword: 'Old-password-123!',
    newPassword: 'New-private-456!',
  });
  expect(prompts).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('hotelqr.staff.session'))).toBeNull();
});
test('card PIN validation preserves leading zeros and signs out on success', async ({ page }) => {
  const f = await securityFixture(page);
  await ready(page);
  await page.getByRole('button', { name: 'Change PIN for Daily staff card', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Current PIN', { exact: true }).fill('001234');
  await d.getByLabel('New PIN', { exact: true }).fill('000456');
  await d.getByLabel('Confirm new PIN', { exact: true }).fill('000457');
  await d.getByRole('button', { name: 'Change PIN and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('must match');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Confirm new PIN', { exact: true }).fill('000456');
  await d.getByRole('button', { name: 'Change PIN and sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(f.writes[0]).toMatchObject({
    path: `/api/v1/auth/badges/${securityId(10)}/pin`,
    body: { currentPin: '001234', newPin: '000456' },
  });
});
test('a card that expires while editing cannot submit a PIN change', async ({ page }) => {
  const f = await securityFixture(page);
  await page.clock.install();
  f.cards[0].expiresAt = new Date(Date.now() + 10000).toISOString();
  await ready(page);
  await page.getByRole('button', { name: 'Change PIN for Daily staff card', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Current PIN', { exact: true }).fill('001234');
  await d.getByLabel('New PIN', { exact: true }).fill('000456');
  await d.getByLabel('Confirm new PIN', { exact: true }).fill('000456');
  await page.clock.fastForward(11000);
  await d.getByRole('button', { name: 'Change PIN and sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('no longer active');
  expect(f.writes).toHaveLength(0);
});
test('passkey removal requires confirmation and failed deletion retains the record', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await ready(page);
  await page.getByRole('button', { name: 'Remove passkey My phone', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await page.getByRole('button', { name: 'Remove passkey My phone', exact: true }).click();
  f.state.failNext = true;
  const d = page.getByRole('dialog');
  await d.getByRole('button', { name: 'Confirm remove passkey' }).click();
  await expect(d.getByRole('alert')).toContainText('rejected');
  expect(f.passkeys).toHaveLength(2);
  await d.getByRole('button', { name: 'Confirm remove passkey' }).click();
  await expect(d).toHaveCount(0);
  await expect(
    page
      .getByRole('list', { name: 'Registered passkeys' })
      .getByRole('heading', { name: 'My phone', exact: true }),
  ).toHaveCount(0);
  expect(f.passkeys).toHaveLength(1);
});
test('cancelled passkey registration preserves the name and never verifies a credential', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await page.addInitScript(() => {
    navigator.credentials.create = () =>
      Promise.reject(new DOMException('User cancelled', 'NotAllowedError'));
  });
  await ready(page);
  await page.getByRole('button', { name: 'Add passkey', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Passkey name', { exact: true }).fill('Personal laptop');
  await d.getByRole('button', { name: 'Continue with this device' }).click();
  await expect(d.getByRole('alert')).toContainText('cancelled or timed out');
  await expect(d.getByLabel('Passkey name', { exact: true })).toHaveValue('Personal laptop');
  expect(f.writes.filter((w) => w.path.endsWith('/registration/options'))).toHaveLength(1);
  expect(f.writes.filter((w) => w.path.endsWith('/registration/verify'))).toHaveLength(0);
});
test('real browser registration with a virtual authenticator registers and displays a passkey', async ({
  page,
}) => {
  const f = await securityFixture(page),
    cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  try {
    await page.goto('http://localhost:3408/security');
    await page.getByRole('button', { name: 'Add passkey', exact: true }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Passkey name', { exact: true }).fill('New virtual device');
    await d.getByRole('button', { name: 'Continue with this device' }).click();
    await expect(d).toHaveCount(0, { timeout: 30000 });
    await expect(
      page
        .getByRole('list', { name: 'Registered passkeys' })
        .getByRole('heading', { name: 'New virtual device', exact: true }),
    ).toBeVisible();
    const verify = f.writes.find((w) => w.path.endsWith('/registration/verify'));
    expect(verify?.body.name).toBe('New virtual device');
    expect(verify?.body.response.type).toBe('public-key');
    expect(verify?.body.response.response.clientDataJSON).toBeTruthy();
  } finally {
    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    await cdp.detach();
  }
});
test('sign out all devices requires confirmation and a failed attempt can be retried', async ({
  page,
}) => {
  const f = await securityFixture(page);
  await ready(page);
  await page.getByRole('button', { name: 'Sign out all devices', exact: true }).click();
  let d = page.getByRole('dialog');
  await d.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await page.getByRole('button', { name: 'Sign out all devices', exact: true }).click();
  d = page.getByRole('dialog');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Confirm sign out' }).click();
  await expect(d.getByRole('alert')).toContainText('rejected');
  await expect(page).toHaveURL(/\/security$/);
  await d.getByRole('button', { name: 'Confirm sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(f.writes.every((w) => w.path === '/api/v1/auth/sessions' && w.method === 'DELETE')).toBe(
    true,
  );
});
test('disabled sign-in features preserve personal credential inventory', async ({ page }) => {
  const f = await securityFixture(page);
  f.state.passkeyEnabled = false;
  f.state.badgeEnabled = false;
  await ready(page);
  await expect(page.getByRole('button', { name: 'Add passkey', exact: true })).toBeDisabled();
  await expect(
    page.getByText('Passkey sign-in is currently unavailable', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Registered passkeys' }).locator('li')).toHaveCount(
    2,
  );
  await expect(
    page.getByRole('button', { name: 'Remove passkey My phone', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Change PIN for Daily staff card', exact: true }),
  ).toBeEnabled();
});
test('query errors are distinct from empty records and recover independently', async ({ page }) => {
  const f = await securityFixture(page);
  f.state.failRead = '/auth/sessions';
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Retry sessions' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator('.ops-summary article').nth(3).locator('strong')).toHaveText(
    'Unavailable',
  );
  await expect(page.getByText('No active refresh sessions were returned.')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Registered passkeys' }).locator('li')).toHaveCount(
    2,
  );
  f.state.failRead = '';
  await page.getByRole('button', { name: 'Retry sessions' }).click();
  await expect(
    page.getByRole('list', { name: 'Active sign-in sessions' }).locator('li'),
  ).toHaveCount(2);
  expect(f.writes).toHaveLength(0);
});
test('offline entries are retained without queued security mutations', async ({ page }) => {
  const f = await securityFixture(page);
  await ready(page);
  const d = await password(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    dispatchEvent(new Event('offline'));
  });
  await expect(d.getByRole('button', { name: 'Change password and sign out' })).toBeDisabled();
  await expect(d.getByLabel('New password', { exact: true })).toHaveValue('New-private-456!');
  await expect(d.getByText('Your entries are kept', { exact: false })).toBeVisible();
  expect(f.writes).toHaveLength(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    dispatchEvent(new Event('online'));
  });
  await expect(d.getByRole('button', { name: 'Change password and sign out' })).toBeEnabled();
  await close(page);
  expect(f.writes).toHaveLength(0);
});
test('session and credential lists paginate and unauthenticated visitors return to sign-in', async ({
  page,
}) => {
  const f = await securityFixture(page);
  f.sessions.push(
    ...Array.from({ length: 13 }, (_, i) => ({
      ...f.sessions[0],
      id: securityId(100 + i),
      familyId: `extra-session-${i}`,
    })),
  );
  await ready(page);
  const nav = page.getByRole('navigation', { name: 'Session list pages' });
  await expect(page.locator('#security-sessions li')).toHaveCount(12);
  await nav.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('#security-sessions li')).toHaveCount(3);
  await page.evaluate(() => {
    sessionStorage.removeItem('hotelqr.staff.access');
    localStorage.removeItem('hotelqr.staff.session');
    localStorage.removeItem('hotelqr.staff.user');
  });
  await page.goto(path);
  await expect(page).toHaveURL(/\/login$/);
});

test('unsupported passkey browsers keep existing credentials manageable', async ({ page }) => {
  const f = await securityFixture(page);
  await page.addInitScript(() =>
    Object.defineProperty(window, 'PublicKeyCredential', { configurable: true, value: undefined }),
  );
  await ready(page);
  await expect(page.getByRole('button', { name: 'Add passkey', exact: true })).toBeDisabled();
  await expect(
    page.getByText('This browser does not support passkeys.', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Remove passkey My phone', exact: true }),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});
test('malformed responses and narrow error states do not show false empty lists', async ({
  page,
}) => {
  const f = await securityFixture(page);
  f.state.malformedRead = '/auth/passkeys';
  await page.setViewportSize({ width: 320, height: 568 });
  await ready(page);
  await expect(page.getByRole('button', { name: 'Retry passkeys' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator('.ops-summary article').nth(1).locator('strong')).toHaveText(
    'Unavailable',
  );
  await expect(page.getByText('No passkeys registered yet.')).toHaveCount(0);
  await fits(page);
  f.state.malformedRead = '';
  await page.getByRole('button', { name: 'Retry passkeys' }).click();
  await expect(page.getByRole('list', { name: 'Registered passkeys' }).locator('li')).toHaveCount(
    2,
  );
  expect(f.writes).toHaveLength(0);
});

for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: account security sections and dialogs fit all supported sizes`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    const f = await securityFixture(page, theme.id),
      errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await fits(page);
      if ([1440, 320].includes(width)) await axe(page);
      if (process.env.SECURITY_SCREENSHOTS && [1440, 390].includes(width)) {
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        await page.screenshot({
          path: `${process.env.SECURITY_SCREENSHOTS}/${theme.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-${width}.png`,
          fullPage: width === 1440,
        });
      }
      for (const label of [
        'Change password',
        'Add passkey',
        'Change PIN for Daily staff card',
        'Remove passkey My phone',
        'Sign out all devices',
      ]) {
        const trigger = page.getByRole('button', { name: label, exact: true });
        if (await trigger.isDisabled()) {
          expect(label).toBe('Add passkey');
          await expect(
            page.getByText('This browser does not support passkeys.', { exact: false }),
          ).toBeVisible();
          continue;
        }
        await trigger.click();
        const d = page.getByRole('dialog');
        await expect(d).toBeVisible();
        expect(
          await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          `${theme.id} ${label} ${width}px overflow`,
        ).toBe(true);
        const fields = await d.locator('input,button').all();
        for (const field of [fields[0], fields.at(-1)!]) {
          await field.focus();
          await expect(field).toBeInViewport();
          await expect
            .poll(() =>
              field.evaluate((el) => {
                const r = el.getBoundingClientRect(),
                  hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return hit === el || el.contains(hit);
              }),
            )
            .toBe(true);
        }
        if (width === 320) await axe(page);
        await close(page);
      }
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
