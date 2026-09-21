import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { SsoService } from './sso.service.js';
import { CORRELATION_HEADER, runWithCorrelation } from '../telemetry/correlation.js';

const settings = {
  issuer: 'https://identity.example',
  clientId: 'hotelqr-client',
  clientSecret: 'server-secret',
  redirectUri: 'https://order.example/api/v1/auth/sso/callback',
  allowedEmailDomains: ['example.com'],
  defaultPropertyId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
  defaultRole: 'property_admin',
  autoProvision: false,
};

function response(value: unknown) {
  return { ok: true, json: async () => value } as Response;
}

describe('OIDC SSO authorization-code flow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses PKCE and exchanges a provider profile for a one-time internal session', async () => {
    let attempt: Record<string, unknown> = {};
    const prisma = {
      ssoLoginAttempt: {
        deleteMany: vi.fn(async () => ({ count: 0 })),
        create: vi.fn(async ({ data }) => {
          attempt = { id: 'attempt-1', ...data, completedAt: null, usedAt: null };
          return attempt;
        }),
        findFirst: vi.fn(async ({ where }) =>
          where.stateHash
            ? attempt
            : {
                ...attempt,
                userId: 'user-1',
                completedAt: new Date(),
                usedAt: null,
                mfaSatisfiedAt: new Date(),
              },
        ),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      user: {
        findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active' })),
        findUnique: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      roleAssignment: { count: vi.fn(async () => 1) },
    };
    const auth = { issueSession: vi.fn(async () => ({ accessToken: 'access' })) };
    const audit = { log: vi.fn(async () => undefined) };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          response({
            issuer: settings.issuer,
            authorization_endpoint: `${settings.issuer}/authorize`,
            token_endpoint: `${settings.issuer}/token`,
            userinfo_endpoint: `${settings.issuer}/userinfo`,
          }),
        )
        .mockResolvedValueOnce(
          response({
            issuer: settings.issuer,
            authorization_endpoint: `${settings.issuer}/authorize`,
            token_endpoint: `${settings.issuer}/token`,
            userinfo_endpoint: `${settings.issuer}/userinfo`,
          }),
        )
        .mockResolvedValueOnce(response({ access_token: 'provider-access' }))
        .mockResolvedValueOnce(
          response({
            sub: 'subject-1',
            email: 'admin@example.com',
            email_verified: true,
            amr: ['pwd', 'mfa'],
          }),
        ),
    );
    const service = new SsoService(
      prisma as never,
      new ConfigService({ sso: settings }),
      auth as never,
      audit as never,
    );

    const authorizationUrl = new URL(await runWithCorrelation('sso-flow', () => service.start()));
    expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizationUrl.searchParams.get('code_challenge')).toHaveLength(43);
    const exchangeCode = await runWithCorrelation('sso-flow', () =>
      service.callback('provider-code', authorizationUrl.searchParams.get('state')!),
    );
    expect(exchangeCode.length).toBeGreaterThanOrEqual(32);
    await expect(service.exchange(exchangeCode)).resolves.toEqual({ accessToken: 'access' });
    expect(auth.issueSession).toHaveBeenCalledWith('user-1', expect.any(Number));
    const fetchMock = vi.mocked(fetch);
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get(CORRELATION_HEADER)).toBe('sso-flow');
    }
  });

  it('stays disabled until all server-side provider settings exist', () => {
    const service = new SsoService(
      {} as never,
      new ConfigService({ sso: { ...settings, clientSecret: '' } }),
      {} as never,
      {} as never,
    );
    expect(service.status()).toEqual({
      enabled: false,
      issuer: settings.issuer,
      theme: 'aura',
      hotelName: 'HotelQR',
      passkeyEnabled: false,
      badgeEnabled: false,
    });
  });
});
