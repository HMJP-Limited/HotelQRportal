import type { Page } from '@playwright/test';
import { adminFixture, propertyId, staffId, cardId } from './administration-fixture.js';
export const secondStaffId = '33333333-3333-4333-8333-333333333334';
export async function accessFixture(page: Page) {
  const base = await adminFixture(page);
  base.proof(false);
  const makeUser = (id: string, name: string, email: string) => ({
    id,
    name,
    email,
    propertyId,
    status: 'active',
    employeeNumber: id === staffId ? 'HQ-0024' : 'HQ-0025',
    jobTitle: 'Front desk associate',
    department: 'Guest services',
    employmentType: 'employee',
    photoDataUrl: null as string | null,
    ssoIssuer: null as string | null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-11-10T11:00:00Z',
    lastAuthenticatedAt: null,
    property: { id: propertyId, name: base.property.name },
    roleAssignments: [
      {
        id: `role-${id}`,
        role: 'front_desk',
        propertyId,
        outletId: null as string | null,
        property: { id: propertyId, name: base.property.name },
      },
    ],
    _count: { passkeys: 1, badges: 0 },
  });
  const users = [
    makeUser(staffId, 'Alex Morgan', 'alex@example.test'),
    makeUser(secondStaffId, 'Jamie Rivers', 'jamie@example.test'),
  ];
  const sessions = [
    {
      id: 'session-1',
      familyId: 'family-12345678',
      createdAt: '2026-11-10T10:00:00Z',
      expiresAt: '2026-12-10T10:00:00Z',
      mfaAt: '2026-11-10T10:00:00Z',
    },
  ];
  const audit = Array.from({ length: 55 }, (_, index) => ({
    id: `event-${index}`,
    actorId: staffId,
    actorType: 'staff',
    propertyId,
    action: index % 2 ? 'admin.staff.updated' : 'auth.signin',
    targetType: 'staff',
    targetId: staffId,
    before: { status: 'invited' },
    after: { status: 'active' },
    reason: 'Verified staff identity',
    ip: '192.0.2.1',
    userAgent: 'HotelQR fixture browser',
    createdAt: new Date(Date.UTC(2026, 10, 10, 11, 0, 55 - index)).toISOString(),
  }));
  const consents = Array.from({ length: 42 }, (_, index) => ({
    id: `consent-${index}`,
    userId: index % 2 ? staffId : null,
    guestSessionId: index % 2 ? null : `guest-${index}`,
    scope: index % 2 ? 'marketing' : 'service',
    granted: index % 3 !== 0,
    version: 'v2',
    createdAt: '2026-11-10T10:00:00Z',
    withdrawnAt: index % 4 === 0 ? '2026-11-10T11:00:00Z' : null,
  }));
  const attempts: Array<{ path: string; method: string; body: any }> = [],
    reads: string[] = [];
  let failSave = false,
    failRead = '',
    hold = false,
    release: (() => void) | undefined;
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname,
      method = request.method();
    if (method === 'GET') {
      reads.push(request.url());
      if (failRead && path.includes(failRead))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Access records unavailable' } },
        });
      if (path.endsWith('/auth/sessions') || /\/admin\/staff\/[^/]+\/sessions$/.test(path))
        return route.fulfill({ json: sessions });
      if (path.endsWith('/admin/staff')) {
        let items = users.filter(
          (user) =>
            !url.searchParams.get('status') || user.status === url.searchParams.get('status'),
        );
        const search = url.searchParams.get('search')?.toLowerCase();
        if (search)
          items = items.filter((user) =>
            `${user.name} ${user.email} ${user.employeeNumber}`.toLowerCase().includes(search),
          );
        return route.fulfill({
          json: {
            items,
            nextCursor: null,
            totals: {
              active: users.filter((u) => u.status === 'active').length,
              invited: 0,
              suspended: users.filter((u) => u.status === 'suspended').length,
              inactive: users.filter((u) => u.status === 'inactive').length,
            },
          },
        });
      }
      if (path.endsWith('/admin/users')) return route.fulfill({ json: users });
      if (path.endsWith('/admin/audit')) {
        let items = audit.filter(
          (entry) =>
            (!url.searchParams.get('action') || entry.action === url.searchParams.get('action')) &&
            (!url.searchParams.get('actorId') ||
              entry.actorId === url.searchParams.get('actorId')) &&
            (!url.searchParams.get('targetType') ||
              entry.targetType === url.searchParams.get('targetType')),
        );
        return route.fulfill({
          json: items.slice(
            Number(url.searchParams.get('offset') ?? 0),
            Number(url.searchParams.get('offset') ?? 0) +
              Number(url.searchParams.get('limit') ?? 50),
          ),
        });
      }
      if (path.endsWith('/privacy/consents')) {
        const cursor = url.searchParams.get('cursor'),
          start = cursor ? consents.findIndex((record) => record.id === cursor) + 1 : 0;
        return route.fulfill({
          json: consents.slice(start, start + Number(url.searchParams.get('limit') ?? 200)),
        });
      }
      return route.fallback();
    }
    const local =
      /\/admin\/staff(?:\/|$)/.test(path) ||
      path.endsWith('/auth/password/change') ||
      path.endsWith('/auth/sessions') ||
      path.includes('/privacy/dsar/') ||
      /\/admin\/users\/[^/]+\/roles/.test(path);
    if (!local) return route.fallback();
    const body = request.postDataJSON() ?? {};
    attempts.push({ path, method, body });
    if (hold) await new Promise<void>((resolve) => (release = resolve));
    if (failSave)
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Please retry the access action' } },
      });
    if (path.endsWith('/dsar/export'))
      return route.fulfill({
        json: { userId: body.userId, profile: users.find((u) => u.id === body.userId) },
      });
    if (path.endsWith('/dsar/erase')) {
      const user = users.find((u) => u.id === body.userId);
      if (user) {
        user.name = 'Erased identity';
        user.status = 'inactive';
      }
      return route.fulfill({ json: { erased: true } });
    }
    if (path.endsWith('/invitations'))
      return route.fulfill({
        json: {
          delivery: 'email_accepted',
          activationUrl: 'https://staff.example.test/activate?token=one-time-only',
          expiresAt: '2026-11-12T11:00:00Z',
        },
      });
    const user = users.find((u) => path.includes(u.id));
    if (user && path.endsWith('/profile')) Object.assign(user, body);
    if (user && path.endsWith('/status')) user.status = body.status;
    if (user && path.endsWith('/roles') && method === 'POST')
      user.roleAssignments.push({
        id: 'added-role',
        role: body.role,
        propertyId: body.propertyId,
        outletId: body.outletId,
        property: { id: propertyId, name: base.property.name },
      });
    if (user && path.includes('/roles/') && method === 'DELETE')
      user.roleAssignments = user.roleAssignments.filter((role) => !path.endsWith(role.id));
    if (path.endsWith('/password-reset'))
      return route.fulfill({
        json: {
          delivery: 'email_failed',
          resetUrl: 'https://staff.example.test/reset?token=one-time-reset',
          expiresAt: '2026-11-10T13:00:00Z',
        },
      });
    return route.fulfill({ json: { updated: true } });
  });
  base.cards.push({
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
  return {
    ...base,
    users,
    sessions,
    audit,
    consents,
    attempts,
    reads,
    failSave: (value: boolean) => (failSave = value),
    failRead: (value: string) => (failRead = value),
    hold: (value: boolean) => (hold = value),
    release: () => release?.(),
  };
}
