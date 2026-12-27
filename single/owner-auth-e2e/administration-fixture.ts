import { type Page, expect } from '@playwright/test';
export const propertyId = '11111111-1111-4111-8111-111111111111',
  staffId = '33333333-3333-4333-8333-333333333333',
  cardId = '44444444-4444-4444-8444-444444444444';
export async function reconnectProperty(page: Page) {
  const start = await page.evaluate(() => Date.now());
  // Reconnect only after the header observed the disconnect and the property query is stale.
  await page.context().setOffline(true);
  const sync = page.locator('.owner-header__sync');
  await expect(sync).toHaveText('Offline');
  await page.clock.setFixedTime(start + 30_000);
  const refreshed = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/v1/admin/properties/' + propertyId,
  );
  await page.context().setOffline(false);
  await expect(sync).not.toHaveText('Offline');
  return refreshed;
}

export async function adminFixture(page: Page, role = 'group_admin') {
  const writes: Array<{ path: string; method: string; body: any }> = [];
  let requiresProof = true;
  let resetFails = true;
  const property = {
    id: propertyId,
    name: 'Ternopil Test Hotel',
    baseCurrency: 'NGN',
    timeZone: 'Africa/Lagos',
    locale: 'en-NG',
    status: 'active',
    allergenStandard: 'custom',
    allergenTags: ['milk'],
    branding: null,
    currencyDisplay: null,
    retentionPolicy: null,
    mobileCode: null,
    reservationUrl: null,
    outlets: [],
    _count: { rooms: 1, menuItems: 1, users: 1 },
  };
  const person = {
    id: staffId,
    propertyId,
    email: 'alex@example.test',
    name: 'Alex Morgan',
    employeeNumber: 'HQ-0024',
    jobTitle: 'Front desk associate',
    department: 'Guest services',
    employmentType: 'employee',
    status: 'active',
    photoDataUrl: null,
    ssoIssuer: null,
    createdAt: '2026-01-01T00:00:00Z',
    lastAuthenticatedAt: null,
    property: { id: propertyId, name: property.name },
    roleAssignments: [
      {
        id: 'role1',
        role: 'front_desk',
        propertyId,
        outletId: null,
        property: { id: propertyId, name: property.name },
      },
    ],
    _count: { passkeys: 0, badges: 0 },
  };
  const integration = {
    pmsProvider: 'local_ledger',
    pmsCredentialsRef: 'vault://test/pms',
    pspProvider: 'paystack',
    pspCredentialsRef: 'vault://test/psp',
    printerProvider: 'none',
    printerEndpoint: null,
    printerCredentialsRef: null,
  };
  const firs = {
    provider: 'none',
    mode: 'disabled',
    merchantTin: null,
    credentialsRef: null,
    transmissionSchedule: 'immediate',
  };
  const access = {
    badgeEnabled: true,
    sso: {
      enabled: false,
      provider: 'entra',
      label: 'Corporate SSO',
      issuer: '',
      clientId: '',
      secretConfigured: false,
      allowedEmailDomains: [],
      autoProvision: false,
      defaultRole: 'front_desk',
      testedAt: null,
      revision: 0,
      redirectUri: 'https://staff.example.test/api/v1/auth/sso/callback',
    },
  };
  const cards: any[] = [];
  await page.addInitScript(
    ({ propertyId, role }) => {
      sessionStorage.setItem('hotelqr.owner.access', 'fixture-owner-token');
      localStorage.setItem(
        'hotelqr.owner.user',
        JSON.stringify({
          id: 'fixture-owner',
          name: 'Hotel Owner',
          email: 'owner@example.test',
          roles: [{ role, propertyId }],
        }),
      );
    },
    { propertyId, role },
  );
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname,
      method = request.method();
    if (method === 'GET') {
      if (path.startsWith('/api/v1/superadmin/pos-menus/'))
        return route.fulfill({
          json: {
            revision: 1,
            policy: {
              outlets: {},
              hotel: { order: ['food', 'drinks', 'services'], first: 'auto', hideEmpty: true },
            },
          },
        });
      if (path.includes('/owner-orders/'))
        return route.fulfill({ json: { entries: [], people: [], methods: [], outlets: [] } });
      if (path.includes('/breakfast-permissions/'))
        return route.fulfill({
          json: {
            superAdmin: false,
            exceptionsAllowed: [],
            blocked: [],
            constraints: [],
            revision: 0,
            assignments: [],
            defaults: { view: false },
            overrides: {},
          },
        });
      if (path.includes('/permissions/'))
        return route.fulfill({ json: { profile: 'none', grants: [], revision: 0 } });
      if (path.endsWith('/badge-pin')) return route.fulfill({ json: { status: 'ready' } });
      if (path.endsWith('/email-template'))
        return route.fulfill({
          json: {
            design: 'classic',
            revision: 1,
            approvedWelcomeVersion: 1,
            welcomeVersion: 1,
            designs: [
              {
                id: 'classic',
                name: 'Classic',
                description: 'Hotel correspondence',
                accent: '#234234',
                background: '#ffffff',
              },
            ],
          },
        });
      if (path.endsWith('/email-template/preview'))
        return route.fulfill({ json: { subject: 'Welcome', html: '<p>Welcome</p>' } });
    }
    if (path.endsWith('/auth/setup/status'))
      return route.fulfill({
        json: { setupAvailable: false, setupConfigured: true, hotelName: property.name },
      });
    if (path.endsWith('/checkout-methods'))
      return route.fulfill({
        json: {
          checkoutMethods: ['cash_on_delivery'],
          checkoutMethodsRevision: 0,
          posCollection: null,
          transferAccount: null,
        },
      });
    if (path.endsWith('/service-charges'))
      return route.fulfill({
        json: {
          currency: 'NGN',
          defaultPercent: 10,
          vatPercent: 7.5,
          revision: 0,
          outlets: [],
          plan: { outlets: {}, specialRates: [] },
        },
      });
    if (path.endsWith('/mfa/step-up'))
      return route.fulfill({ json: { stepUpToken: 'fresh-proof' } });
    if (method !== 'GET') {
      const body = request.postDataJSON() ?? {};
      if (
        path.includes('/staff-access/') &&
        requiresProof &&
        request.headers()['x-step-up-token'] !== 'fresh-proof'
      )
        return route.fulfill({
          status: 403,
          json: { error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity' } },
        });
      writes.push({ path, method, body });
      if (path.endsWith('/cards/export'))
        return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7\nfixture' });
      if (path.endsWith('/cards') && path.includes(`/staff/${staffId}/`)) {
        cards.push({
          id: cardId,
          userId: staffId,
          ...body,
          createdAt: new Date().toISOString(),
          revokedAt: null,
          revokedReason: null,
          lastUsedAt: null,
          user: {
            id: staffId,
            name: person.name,
            employeeNumber: person.employeeNumber,
            status: 'active',
          },
        });
        return route.fulfill({
          status: 201,
          json: { ...cards.at(-1), delivery: 'email_accepted' },
        });
      }
      if (path.endsWith('/badge-pin')) {
        if (resetFails) {
          resetFails = false;
          return route.fulfill({
            status: 503,
            json: { error: { message: 'Please retry the PIN reset.' } },
          });
        }
        return route.fulfill({ json: { delivery: 'email_accepted' } });
      }
      if (method === 'DELETE' && path.endsWith(`/cards/${cardId}`)) {
        Object.assign(cards[0], {
          revokedAt: new Date().toISOString(),
          revokedReason: body.reason,
        });
        return route.fulfill({ json: { revoked: true } });
      }
      if (path.endsWith('/sso/test'))
        return route.fulfill({
          json: {
            ok: true,
            issuer: access.sso.issuer,
            checkedAt: new Date().toISOString(),
            message:
              'Discovery and signing keys are reachable. Complete a staff sign-in to validate the client credentials.',
          },
        });
      if (path.endsWith('/sso')) {
        Object.assign(access.sso, body, {
          secretConfigured: true,
          revision: access.sso.revision + 1,
        });
        delete (access.sso as any).clientSecret;
        return route.fulfill({ json: access });
      }
      if (path.endsWith('/badges')) {
        access.badgeEnabled = body.enabled;
        return route.fulfill({ json: { enabled: body.enabled } });
      }
      if (path.endsWith('/invitations'))
        return route.fulfill({
          json: {
            delivery: 'email_accepted',
            activationUrl: 'https://staff.example.test/activate?token=hqs_invite_once',
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          },
        });
      if (path.endsWith('/integrations/firs')) Object.assign(firs, body);
      else if (path.endsWith('/integrations')) Object.assign(integration, body);
      else if (path.endsWith(`/properties/${propertyId}`)) Object.assign(property, body);
      return route.fulfill({ json: {} });
    }
    if (path.endsWith('/superadmin/overview'))
      return route.fulfill({
        json: {
          scope: { mode: 'single_hotel', properties: 1 },
          navigation: { staffPortalOrigin: 'https://staff.example.test' },
          metrics: {},
          properties: [property],
          recentOrders: [],
          recentAudit: [],
        },
      });
    if (path.endsWith('/staff-access/cards/preview'))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="856"><rect width="540" height="856" fill="#143b32"/><text x="30" y="80" fill="white">Sample staff ID</text></svg>',
      });
    if (path.endsWith(`/staff-access/properties/${propertyId}/cards`))
      return route.fulfill({ json: { items: cards, nextCursor: null } });
    if (path.includes('/staff-access/') && path.endsWith('/cards'))
      return route.fulfill({ json: cards });
    if (path.endsWith(`/staff-access/properties/${propertyId}`))
      return route.fulfill({ json: access });
    if (path.endsWith('/staff-directory-options'))
      return route.fulfill({
        json: {
          departments: ['Front office', 'Guest services'].map((name) => ({
            id: name,
            name,
            _count: { users: name === 'Guest services' ? 1 : 0 },
          })),
          jobTitles: [{ id: 'associate', name: 'Front desk associate', _count: { users: 1 } }],
        },
      });
    if (path.endsWith('/admin/staff'))
      return route.fulfill({
        json: {
          items: [person],
          nextCursor: null,
          totals: { active: 1, invited: 0, suspended: 0, inactive: 0 },
        },
      });
    if (path.endsWith('/admin/properties')) return route.fulfill({ json: [property] });
    if (path.endsWith(`/admin/properties/${propertyId}`)) return route.fulfill({ json: property });
    if (path.endsWith('/integrations/firs')) return route.fulfill({ json: firs });
    if (path.endsWith('/integrations')) return route.fulfill({ json: integration });
    if (path.endsWith('/users')) return route.fulfill({ json: [person] });
    if (path.endsWith('/appearance')) return route.fulfill({ json: { theme: 'slate_operations' } });
    if (path.endsWith('/auth-appearance'))
      return route.fulfill({ json: { theme: 'slate_access' } });
    if (path.endsWith('/qr-design'))
      return route.fulfill({
        json: { propertyId, activeDesign: 'signature_evergreen', revision: 0 },
      });
    return route.fulfill({ json: [] });
  });
  return {
    writes,
    access,
    cards,
    property,
    integration,
    proof: (required: boolean) => {
      requiresProof = required;
    },
  };
}
export async function approve(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Confirm your identity' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Authenticator or recovery code').fill('123456');
  await dialog.getByRole('button', { name: 'Verify and continue' }).click();
}
