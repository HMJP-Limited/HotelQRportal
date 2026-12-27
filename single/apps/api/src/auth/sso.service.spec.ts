import configuration from '../config/configuration.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { createHash } from 'node:crypto';
import { SsoService } from './sso.service.js';
import { oidcFetch } from './oidc-http.js';
vi.mock('./oidc-http.js', async (original) => ({
  ...(await original<typeof import('./oidc-http.js')>()),
  oidcFetch: vi.fn(),
}));
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const propertyId = 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7';
let options: any,
  attempt: any,
  subject: SsoService,
  prisma: any,
  auth: any,
  profile: Record<string, unknown>,
  jwtOverrides: Record<string, unknown>,
  tokenOverride: string | undefined;
let signing: Awaited<ReturnType<typeof generateKeyPair>>, jwk: Record<string, unknown>;
function matches(where: Record<string, unknown>) {
  return Object.entries(where).every(([k, v]) =>
    v !== null && typeof v === 'object' ? true : attempt?.[k] === v,
  );
}
async function started() {
  const result = await subject.start();
  return { ...result, url: new URL(result.url) };
}
async function verified() {
  const start = await started();
  const code = await subject.callback(
    'provider-code',
    start.url.searchParams.get('state')!,
    start.browser,
  );
  return { code, browser: start.browser };
}

describe('corporate OIDC verification', () => {
  beforeEach(async () => {
    signing = await generateKeyPair('RS256');
    jwk = {
      ...(await exportJWK(signing.publicKey)),
      kid: 'hotelqr-provider',
      alg: 'RS256',
      use: 'sig',
    };
    options = {
      enabled: true,
      propertyId,
      provider: 'okta',
      label: 'Company access',
      issuer: 'https://hotel.okta.com/oauth2/default',
      clientId: 'hotelqr-client',
      clientSecret: 'server-secret',
      redirectUri: 'https://staff.example.com/api/v1/auth/sso/callback',
      allowedEmailDomains: ['hotel.com'],
      autoProvision: false,
      defaultRole: 'front_desk',
      version: 'revision1',
    };
    attempt = null;
    profile = {
      sub: 'subject-1',
      email: 'alex@hotel.com',
      email_verified: true,
      amr: ['pwd', 'mfa'],
      auth_time: Math.floor(Date.now() / 1000),
    };
    jwtOverrides = {};
    tokenOverride = undefined;
    prisma = {
      ssoLoginAttempt: {
        deleteMany: vi.fn(async () => ({ count: 0 })),
        create: vi.fn(
          async ({ data }: any) =>
            (attempt = {
              id: 'attempt-1',
              claimedAt: null,
              completedAt: null,
              usedAt: null,
              ...data,
            }),
        ),
        findFirst: vi.fn(async ({ where }: any) => (matches(where) ? attempt : null)),
        updateMany: vi.fn(async ({ where, data }: any) => {
          if (!matches(where)) return { count: 0 };
          Object.assign(attempt, data);
          return { count: 1 };
        }),
        update: vi.fn(async ({ data }: any) => Object.assign(attempt, data)),
      },
      user: {
        findFirst: vi.fn(async () => ({
          id: 'user-1',
          propertyId,
          status: 'active',
          authVersion: 0,
          roleAssignments: [{ role: 'manager', propertyId }],
        })),
        findUnique: vi.fn(async () => ({
          id: 'user-1',
          propertyId,
          status: 'active',
          authVersion: 0,
          mfaSecret: 'encrypted',
          roleAssignments: [{ role: 'manager', propertyId }],
        })),
        update: vi.fn(async () => ({ id: 'user-1', authVersion: 0 })),
        create: vi.fn(async () => ({ id: 'new-user', authVersion: 0 })),
      },
    };
    auth = {
      issueSession: vi.fn(async () => ({ accessToken: 'access', refreshToken: 'refresh' })),
      isCredentialLocked: vi.fn(async () => false),
      clearCredentialFailures: vi.fn(),
      recordCredentialFailure: vi.fn(),
      verifyMfaCode: vi.fn(async () => true),
      beginMfaForVerifiedUser: vi.fn(async () => ({
        secret: 'SECRET',
        provisioningUri: 'otpauth://totp/HotelQR',
      })),
      validateMfaEnrollment: vi.fn(),
      completeMfaForVerifiedUser: vi.fn(async () => ({
        accessToken: 'access',
        recoveryCodes: ['one-time-code'],
      })),
    };
    vi.mocked(oidcFetch).mockImplementation(async (url) => {
      if (url.endsWith('openid-configuration'))
        return Response.json({
          issuer: options.issuer,
          authorization_endpoint: options.issuer + '/authorize',
          token_endpoint: options.issuer + '/token',
          jwks_uri: options.issuer + '/keys',
          response_types_supported: ['code'],
          token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        });
      if (url.endsWith('/keys')) return Response.json({ keys: [jwk] });
      if (url.endsWith('/token')) {
        const nonce = (subject as any).__nonce;
        const token =
          tokenOverride ??
          (await new SignJWT({ ...profile, nonce, ...jwtOverrides })
            .setProtectedHeader({ alg: 'RS256', kid: 'hotelqr-provider' })
            .setIssuer(String(jwtOverrides.iss ?? options.issuer))
            .setAudience(String(jwtOverrides.aud ?? options.clientId))
            .setIssuedAt()
            .setExpirationTime((jwtOverrides.exp as number) ?? '5m')
            .sign(signing.privateKey));
        return Response.json({ id_token: token });
      }
      throw new Error('Unexpected URL');
    });
    subject = new SsoService(
      prisma,
      new ConfigService({
        hotel: { brandName: 'Hotel' },
        staff: { publicOrigin: 'https://staff.example.com' },
      }),
      auth,
      { log: vi.fn() } as never,
      { runtime: async () => options, badgeEnabled: async () => true } as never,
    );
    const original = subject.start.bind(subject);
    subject.start = async () => {
      const v = await original();
      (subject as any).__nonce = new URL(v.url).searchParams.get('nonce');
      return v;
    };
  });
  afterEach(() => vi.resetAllMocks());
  it('uses PKCE, nonce and browser-bound state; exchanges only once', async () => {
    const start = await started();
    expect(start.url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(start.url.searchParams.get('nonce')).toBeTruthy();
    expect(attempt.browserHash).toBe(digest(start.browser));
    expect(attempt.browserHash).not.toBe(start.browser);
    await expect(
      subject.callback('code', start.url.searchParams.get('state')!, 'wrong-browser'),
    ).rejects.toThrow();
    const code = await subject.callback(
      'code',
      start.url.searchParams.get('state')!,
      start.browser,
    );
    await expect(
      subject.callback('code', start.url.searchParams.get('state')!, start.browser),
    ).rejects.toThrow();
    await expect(subject.exchange(code, 'other-browser')).rejects.toThrow();
    await expect(subject.exchange(code, start.browser)).resolves.toMatchObject({
      accessToken: 'access',
    });
    await expect(subject.exchange(code, start.browser)).rejects.toThrow();
    expect(auth.issueSession).toHaveBeenCalledWith('user-1', expect.any(Number));
    expect(attempt.codeVerifier).toBe('');
  });
  it.each([
    { aud: 'other-client' },
    { iss: 'https://attacker.example' },
    { nonce: 'wrong-nonce' },
    { exp: 1 },
  ])('rejects a signed token with invalid claims %j', async (claims) => {
    jwtOverrides = claims;
    await expect(verified()).rejects.toThrow();
  });
  it('rejects an invalid token signature', async () => {
    tokenOverride = 'invalid.token.signature';
    await expect(verified()).rejects.toThrow();
  });
  it('requires verified company email and refuses foreign domains', async () => {
    profile.email_verified = false;
    await expect(verified()).rejects.toThrow('verified company email');
    profile.email_verified = true;
    profile.email = 'alex@foreign.com';
    await expect(verified()).rejects.toThrow('verified company email');
  });
  it('checks signed Google Workspace hosted-domain membership', async () => {
    options.provider = 'google';
    options.issuer = 'https://accounts.google.com';
    await expect(verified()).rejects.toThrow('Google Workspace');
    profile.hd = 'hotel.com';
    await expect(verified()).resolves.toHaveProperty('code');
  });
  it('supports the tenant-specific Entra issuer when email_verified is omitted', async () => {
    options.provider = 'entra';
    options.issuer = 'https://login.microsoftonline.com/11111111-1111-4111-8111-111111111111/v2.0';
    delete profile.email_verified;
    delete profile.email;
    profile.preferred_username = 'alex@hotel.com';
    await expect(verified()).resolves.toHaveProperty('code');
  });
  it('uses Okta client_secret_basic and Entra client_secret_post', async () => {
    await verified();
    let call = vi.mocked(oidcFetch).mock.calls.find(([url]) => url.endsWith('/token'))!;
    expect(new Headers(call[1]?.headers).get('authorization')).toMatch(/^Basic /);
    expect(String(call[1]?.body)).not.toContain('client_secret');
    options.provider = 'entra';
    await verified();
    call = vi
      .mocked(oidcFetch)
      .mock.calls.filter(([url]) => url.endsWith('/token'))
      .at(-1)!;
    expect(new Headers(call[1]?.headers).get('authorization')).toBeNull();
    expect(String(call[1]?.body)).toContain('client_secret=server-secret');
  });
  it('requires the Director authenticator even with fresh provider MFA', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      status: 'active',
      mfaSecret: 'encrypted',
      authVersion: 0,
      roleAssignments: [{ role: 'director' }],
    });
    const v = await verified();
    await expect(subject.exchange(v.code, v.browser)).rejects.toMatchObject({
      response: { error: { code: 'MFA_REQUIRED' } },
    });
    expect(auth.issueSession).not.toHaveBeenCalled();
    await subject.exchange(v.code, v.browser, '123456');
    expect(auth.verifyMfaCode).toHaveBeenCalledWith('user-1', 'encrypted', '123456');
    expect(auth.issueSession).toHaveBeenCalledWith('user-1', expect.any(Number), 'authenticator');
  });

  it('requires local MFA when provider MFA is not recent', async () => {
    profile.auth_time = Math.floor(Date.now() / 1000) - 3600;
    const value = await verified();
    await expect(subject.exchange(value.code, value.browser)).rejects.toMatchObject({
      response: { error: { code: 'MFA_REQUIRED' } },
    });
  });
  it('requires local MFA for a privileged user when the provider does not assert it', async () => {
    profile.amr = ['pwd'];
    const v = await verified();
    await expect(subject.exchange(v.code, v.browser)).rejects.toMatchObject({
      response: { error: { code: 'MFA_REQUIRED' } },
    });
    expect(auth.issueSession).not.toHaveBeenCalled();
    auth.verifyMfaCode.mockResolvedValueOnce(false);
    await expect(subject.exchange(v.code, v.browser, '123456')).rejects.toThrow();
    expect(auth.recordCredentialFailure).toHaveBeenCalled();
    await expect(subject.exchange(v.code, v.browser, 'ABCD-EFGH-JK22')).resolves.toHaveProperty(
      'accessToken',
    );
  });
  it('can enroll a privileged SSO-only user and returns recovery codes once', async () => {
    profile.amr = ['pwd'];
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      status: 'active',
      mfaSecret: null,
      authVersion: 0,
      roleAssignments: [{ role: 'manager' }],
    });
    const v = await verified();
    await expect(subject.exchange(v.code, v.browser)).resolves.toHaveProperty('enrollment');
    await expect(subject.exchange(v.code, v.browser, '123456')).resolves.toHaveProperty(
      'recoveryCodes',
    );
    await expect(subject.exchange(v.code, v.browser, '123456')).rejects.toThrow();
  });
  it('invalidates pending SSO sign-ins after connection rotation', async () => {
    const v = await verified();
    options.version = 'revision2';
    await expect(subject.exchange(v.code, v.browser)).rejects.toThrow();
  });
  it('rejects inactive and out-of-hotel accounts', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'u',
      status: 'active',
      propertyId: 'foreign',
      roleAssignments: [],
    });
    await expect(verified()).rejects.toThrow('not assigned');
  });
  it('does not automatically create privileged SSO accounts', async () => {
    options.autoProvision = true;
    options.defaultRole = 'group_admin';
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(verified()).rejects.toThrow('provision');
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
  it('keeps sign-in disabled without a configured secret', async () => {
    options.clientSecret = '';
    expect((await subject.status()).enabled).toBe(false);
    await expect(subject.start()).rejects.toThrow();
  });
  it('publishes the QR Admin origin from the actual deployment configuration', async () => {
    vi.stubEnv('SUPERADMIN_PUBLIC_ORIGIN', 'https://qr-admin.hotel.example');
    try {
      const configured = new SsoService(
        prisma,
        new ConfigService(configuration()),
        auth,
        { record: vi.fn() } as any,
        { runtime: async () => options, badgeEnabled: async () => true } as any,
      );
      expect((await configured.status()).adminOrigin).toBe('https://qr-admin.hotel.example');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
