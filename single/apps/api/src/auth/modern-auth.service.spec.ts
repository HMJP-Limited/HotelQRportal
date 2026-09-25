import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { ModernAuthService } from './modern-auth.service.js';

const propertyId = 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7';
const userId = '8f32c8df-6037-41e5-a465-11d21aa9fa55';

describe('modern staff authentication', () => {
  it('stores WebAuthn challenges as one-way hashes', async () => {
    let stored: Record<string, unknown> = {};
    const prisma = {
      staffAuthChallenge: {
        deleteMany: vi.fn(async () => ({ count: 0 })),
        create: vi.fn(async ({ data }) => {
          stored = data;
          return { id: 'a1fca230-8b4e-4d2e-b202-962a554cf909', ...data };
        }),
      },
    };
    const service = new ModernAuthService(
      prisma as never,
      new ConfigService({
        staff: {
          webauthnRpId: 'staff.example.com',
          webauthnOrigin: 'https://staff.example.com',
        },
      }),
      {} as never,
      {} as never,
    );

    const ceremony = await service.authenticationOptions();
    expect(ceremony.options.challenge).toHaveLength(43);
    expect(stored.challengeHash).not.toBe(ceremony.options.challenge);
    expect(stored.challengeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.purpose).toBe('passkey_authentication');
    expect(stored.expiresAt).toBeInstanceOf(Date);
  });

  it('issues a one-time badge secret, validates its separate PIN, and supports revocation', async () => {
    let badge: Record<string, any> | null = null;
    const target = {
      id: userId,
      propertyId,
      status: 'active',
      mfaSecret: null,
      roleAssignments: [{ propertyId, role: 'runner' }],
    };
    const prisma = {
      user: { findUnique: vi.fn(async () => target) },
      property: { findMany: vi.fn(async () => []) },
      staffBadge: {
        create: vi.fn(async ({ data }) => {
          badge = { ...data, revokedAt: null, expiresAt: null, user: target };
          return badge;
        }),
        findUnique: vi.fn(async () => badge),
        update: vi.fn(async ({ data }) => {
          badge = badge ? { ...badge, ...data } : badge;
          return badge;
        }),
      },
    };
    const auth = {
      issueSession: vi.fn(async () => ({ accessToken: 'access', refreshToken: 'refresh' })),
      isCredentialLocked: vi.fn(async () => false),
      recordCredentialFailure: vi.fn(async () => undefined),
      clearCredentialFailures: vi.fn(async () => undefined),
    };
    const audit = { log: vi.fn(async () => undefined) };
    const service = new ModernAuthService(
      prisma as never,
      new ConfigService({ staff: { badgeAuthEnabled: true } }),
      auth as never,
      audit as never,
    );
    const actor = {
      id: 'admin-1',
      email: 'admin@example.com',
      name: 'Admin',
      propertyId,
      roles: [{ propertyId, role: 'property_admin' }],
    };

    const issued = await service.createBadge(actor, userId, 'Runner badge', '482951');
    expect(issued.credential).toMatch(/^hqr_badge_v1_/);
    expect(issued.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(badge)).not.toContain(issued.credential);
    await expect(service.loginWithBadge(issued.credential, '000000')).rejects.toMatchObject({
      status: 401,
    });
    await expect(service.loginWithBadge(issued.credential, '482951')).resolves.toEqual({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    expect(auth.issueSession).toHaveBeenCalledWith(userId, undefined);

    await expect(service.revokeBadge(actor, issued.id)).resolves.toEqual({ revoked: true });
    await expect(service.loginWithBadge(issued.credential, '482951')).rejects.toMatchObject({
      status: 401,
    });
  });
});
