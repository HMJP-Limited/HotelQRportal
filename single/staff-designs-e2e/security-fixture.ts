import type { Page } from '@playwright/test';
import {
  ChangeStaffPasswordSchema,
  ChangeOwnBadgePinSchema,
  PasskeyRegistrationSchema,
} from '../packages/contracts/src/index.js';
export const securityPropertyId = '11111111-1111-4111-8111-111111111111';
export const securityId = (n: number) => `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export async function securityFixture(
  page: Page,
  theme = 'slate_operations',
  role = 'waiter',
  authenticated = true,
) {
  const writes: Array<{ path: string; method: string; body: any }> = [],
    reads: string[] = [];
  const state = {
    theme,
    failRead: '',
    malformedRead: '',
    failNext: false,
    hold: false,
    passkeyEnabled: true,
    badgeEnabled: true,
    passwordFailure: 'none',
    refreshSuccess: false,
  };
  let release: (() => void) | undefined,
    passwordAttempts = 0;
  const now = Date.now(),
    iso = (delta: number) => new Date(now + delta).toISOString();
  const passkeys = [
    {
      id: securityId(1),
      name: 'My phone',
      deviceType: 'multiDevice',
      backedUp: true,
      createdAt: iso(-86400000),
      lastUsedAt: iso(-3600000),
    },
    {
      id: securityId(2),
      name: 'Work security key',
      deviceType: 'singleDevice',
      backedUp: false,
      createdAt: iso(-172800000),
      lastUsedAt: null,
    },
  ];
  const cards = [
    {
      id: securityId(10),
      label: 'Daily staff card',
      expiresAt: iso(86400000),
      revokedAt: null,
      createdAt: iso(-86400000),
      lastUsedAt: iso(-3600000),
    },
    {
      id: securityId(11),
      label: 'Spare card',
      expiresAt: null,
      revokedAt: null,
      createdAt: iso(-86400000),
      lastUsedAt: null,
    },
    {
      id: securityId(12),
      label: 'Expired card',
      expiresAt: iso(-86400000),
      revokedAt: null,
      createdAt: iso(-172800000),
      lastUsedAt: null,
    },
    {
      id: securityId(13),
      label: 'Replaced card',
      expiresAt: null,
      revokedAt: iso(-3600000),
      createdAt: iso(-172800000),
      lastUsedAt: null,
    },
  ];
  const sessions = [
    {
      id: securityId(20),
      familyId: 'family-1-session-reference',
      createdAt: iso(-3600000),
      expiresAt: iso(86400000),
      mfaAt: iso(-3600000),
    },
    {
      id: securityId(21),
      familyId: 'family-2-session-reference',
      createdAt: iso(-7200000),
      expiresAt: iso(86400000),
      mfaAt: null,
    },
  ];
  await page.routeWebSocket('**/socket.io/**', (s) => s.close());
  await page.addInitScript(
    ({ authenticated, role, propertyId, userId }) => {
      if (!authenticated || sessionStorage.getItem('security.fixture.seeded')) return;
      sessionStorage.setItem('security.fixture.seeded', '1');
      sessionStorage.setItem('hotelqr.staff.access', 'security-test-token');
      localStorage.setItem('hotelqr.staff.session', '1');
      localStorage.setItem(
        'hotelqr.staff.user',
        JSON.stringify({
          id: userId,
          name: 'Jamie Staff',
          email: 'jamie@example.test',
          roles: [{ role, propertyId }],
        }),
      );
    },
    { authenticated, role, propertyId: securityPropertyId, userId: securityId(100) },
  );
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (req.method() === 'GET') {
      reads.push(path);
      if (state.failRead && path.endsWith(state.failRead))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Security data could not be loaded' } },
        });
      if (state.malformedRead && path.endsWith(state.malformedRead))
        return route.fulfill({ json: { unexpected: true } });
      if (path.endsWith('/auth/branding'))
        return route.fulfill({
          json: {
            hotelName: 'Hotel Security',
            authLogoWidth: 180,
            revision: 1,
            logoUrl: null,
            logoDarkUrl: null,
            iconUrl: null,
            faviconUrl: null,
          },
        });
      if (path.endsWith('/appearance')) return route.fulfill({ json: { theme: state.theme } });
      if (path.endsWith('/sso/status'))
        return route.fulfill({
          json: {
            enabled: false,
            issuer: null,
            theme: 'aura',
            hotelName: 'Hotel Security',
            passkeyEnabled: state.passkeyEnabled,
            badgeEnabled: state.badgeEnabled,
          },
        });
      if (path.endsWith('/auth/passkeys')) return route.fulfill({ json: passkeys });
      if (path.endsWith('/auth/badges')) return route.fulfill({ json: cards });
      if (path.endsWith('/auth/sessions')) return route.fulfill({ json: sessions });
      if (path.endsWith('/staff/outlets'))
        return route.fulfill({
          json: [
            {
              id: securityId(200),
              propertyId: securityPropertyId,
              nameI18n: { en: 'Palm Court' },
              type: 'restaurant',
            },
          ],
        });
      if (path.endsWith('/live'))
        return route.fulfill({
          json: { propertyId: securityPropertyId, totalInFlight: 0, activeOrders: [] },
        });
      return route.fulfill({ json: [] });
    }
    const body = req.postDataJSON() ?? {};
    writes.push({ path, method: req.method(), body });
    if (state.hold)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (path.endsWith('/auth/refresh'))
      return route.fulfill(
        state.refreshSuccess
          ? { json: { accessToken: 'refreshed-security-token' } }
          : { status: 401, json: { message: 'Unauthorized' } },
      );
    if (path.endsWith('/password/change')) {
      passwordAttempts++;
      if (
        state.passwordFailure === 'wrong' ||
        (state.passwordFailure === 'expired-then-wrong' && passwordAttempts > 1)
      )
        return route.fulfill({
          status: 401,
          json: {
            message: 'Current password is incorrect',
            error: 'Unauthorized',
            statusCode: 401,
          },
        });
      if (state.passwordFailure === 'expired' || state.passwordFailure === 'expired-then-wrong')
        return route.fulfill({ status: 401, json: { message: 'Unauthorized' } });
      ChangeStaffPasswordSchema.parse(body);
    }
    if (state.failNext) {
      state.failNext = false;
      return route.fulfill({
        status: 400,
        json: { error: { message: 'Security change was rejected. Check the current details.' } },
      });
    }
    if (path.endsWith('/registration/options'))
      return route.fulfill({
        json: {
          challengeId: securityId(60),
          options: {
            challenge: Buffer.from('hotelqr-security-passkey-challenge').toString('base64url'),
            rp: { name: 'HotelQR', id: url.hostname },
            user: {
              id: Buffer.from('hotelqr-security-fixture-user').toString('base64url'),
              name: 'jamie@example.test',
              displayName: 'Jamie Staff',
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            timeout: 30000,
            attestation: 'none',
            authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
          },
        },
      });
    if (path.endsWith('/registration/verify')) {
      PasskeyRegistrationSchema.parse(body);
      passkeys.unshift({ ...passkeys[0], id: securityId(3), name: body.name });
      return route.fulfill({ json: { registered: true } });
    }
    if (path.includes('/auth/passkeys/') && req.method() === 'DELETE') {
      const id = decodeURIComponent(path.split('/').at(-1)!);
      const index = passkeys.findIndex((p) => p.id === id);
      if (index < 0)
        return route.fulfill({ status: 404, json: { message: 'Passkey was not found' } });
      passkeys.splice(index, 1);
      return route.fulfill({ json: { removed: true } });
    }
    if (path.endsWith('/pin')) {
      ChangeOwnBadgePinSchema.parse(body);
      return route.fulfill({ json: { updated: true, sessionsRevoked: true } });
    }
    if (path.endsWith('/password/change'))
      return route.fulfill({ json: { changed: true, sessionsRevoked: true } });
    if (path.endsWith('/auth/sessions') && req.method() === 'DELETE')
      return route.fulfill({ json: { revoked: sessions.length } });
    return route.fulfill({ json: {} });
  });
  return { state, writes, reads, passkeys, cards, sessions, release: () => release?.() };
}
