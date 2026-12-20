import { expect, type Locator, type Page } from '@playwright/test';
const hotelName = 'The Grand Riverside Hotel and Conference Centre';
const secret = 'JBSWY3DPEHPK3PXP';
const recoveryCodes = Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JK${i}2`);
const user = {
  id: 'responsive-fixture',
  name: 'Alex Morgan',
  email: 'owner@example.test',
  roles: [{ role: 'group_admin', propertyId: 'hotel' }],
};
const ownerOrigin = process.env.AUTH_OWNER_ORIGIN ?? 'http://127.0.0.1:3303';

export async function expectHotelIdentity(scope: Locator) {
  await expect(
    scope
      .getByRole('img', { name: `${hotelName} logo`, exact: true })
      .or(scope.getByLabel(`${hotelName} identity`, { exact: true })),
  ).toBeVisible();
}

export async function layout(page: Page, state: string) {
  await page.evaluate(() => document.fonts.ready);
  const issues = await page.evaluate(() => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 1)
      problems.push(`Page overflow: ${document.documentElement.scrollWidth} > ${innerWidth}`);
    for (const node of document.querySelectorAll<HTMLElement>(
      'main h1, main h2, main p, main input, main select, main button, main a, main code, .staff-auth__brand',
    )) {
      if (node.closest('[aria-hidden="true"]') || !node.getClientRects().length) continue;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const name = `${node.tagName} ${node.getAttribute('name') ?? node.textContent?.slice(0, 45)}`;
      if (rect.left < -1 || rect.right > innerWidth + 1)
        problems.push(
          `${name}: outside viewport ${Math.round(rect.left)}..${Math.round(rect.right)}`,
        );
      // Firefox reports zero clientWidth for ordinary inline links. Their viewport bounds
      // are checked above; compare scroll extents only when a client box exists.
      if (
        node.clientWidth > 0 &&
        !['INPUT', 'SELECT'].includes(node.tagName) &&
        node.scrollWidth > node.clientWidth + 2
      )
        problems.push(`${name}: text clipped ${node.scrollWidth} > ${node.clientWidth}`);
      if (node.tagName === 'INPUT' && parseFloat(getComputedStyle(node).fontSize) < 16)
        problems.push(`${name}: input text below 16px`);
    }
    return problems;
  });
  expect(issues, state).toEqual([]);
}

export async function staffFixture(page: Page, theme = 'aura') {
  let confirm = false;
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let status = 200;
    let body: unknown = {};
    if (path.endsWith('/setup/status'))
      body = {
        setupAvailable: false,
        setupConfigured: true,
        hotelName,
        superAdminOrigin: ownerOrigin,
      };
    else if (path.endsWith('/sso/status'))
      body = {
        enabled: true,
        issuer: 'https://identity.example.test',
        theme,
        hotelName,
        passkeyEnabled: true,
        badgeEnabled: true,
      };
    else if (path.endsWith('/mfa/enroll'))
      body = { secret, provisioningUri: `otpauth://totp/HotelQR?secret=${secret}` };
    else if (path.endsWith('/login')) {
      status = 401;
      body = {
        error: { code: path.includes('/badge/') ? 'MFA_REQUIRED' : 'MFA_ENROLLMENT_REQUIRED' },
      };
    } else if (path.endsWith('/mfa/confirm')) {
      if (!confirm) {
        confirm = true;
        status = 401;
        body = {
          error: {
            message:
              'The authenticator code could not be verified. Check the time on your device and try again.',
          },
        };
      } else body = { accessToken: 'fixture-only', user, recoveryCodes };
    } else if (path.endsWith('/credentials/inspect'))
      body = {
        hotelName,
        name: 'Alexandra Morgan',
        email: 'alexandra.morgan@riverside-hotel.example.test',
        purpose: 'invite',
      };
    else if (path.endsWith('/credentials/complete'))
      body = { completed: true, mfaEnrollmentRequired: true };
    else if (path.endsWith('/sso/exchange')) {
      status = 401;
      body = {
        error: {
          message: 'Your company sign-in session has expired. Return to sign in and try again.',
        },
      };
    }
    await route.fulfill({ status, json: body });
  });
}
