import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';
import { AuthService } from './auth.service.js';
import { MFA_ROLES, requiresAuthenticator } from './mfa-policy.js';
import { AuditService } from '../audit/audit.service.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { oidcFetch, oidcUrl } from './oidc-http.js';

type Runtime = Awaited<ReturnType<StaffAccessConfigService['runtime']>>;
@Injectable()
export class SsoService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly settings: StaffAccessConfigService,
  ) {}
  async status() {
    const options = await this.settings.runtime();
    return {
      enabled: this.configured(options),
      issuer: options.issuer || null,
      label: options.label,
      theme: this.config.get<string>('staff.authTheme') ?? 'aura',
      hotelName: this.config.get<string>('hotel.brandName') ?? 'HotelQR',
      adminOrigin: this.config.get<string>('superAdmin.publicOrigin') ?? null,
      passkeyEnabled: Boolean(
        this.config.get<string>('staff.webauthnRpId') &&
        this.config.get<string>('staff.webauthnOrigin'),
      ),
      badgeEnabled: await this.settings.badgeEnabled(),
    };
  }
  private configured(o: Runtime) {
    return Boolean(
      o.enabled &&
      o.issuer &&
      o.clientId &&
      o.clientSecret &&
      o.redirectUri &&
      o.allowedEmailDomains.length,
    );
  }
  private async runtime() {
    const o = await this.settings.runtime();
    if (!this.configured(o))
      throw new ServiceUnavailableException('Corporate SSO is not enabled and configured');
    return o;
  }
  async discovery(issuer: string) {
    const raw = await this.json(
      `${oidcUrl(issuer).toString().replace(/\/$/, '')}/.well-known/openid-configuration`,
    );
    if (
      typeof raw.issuer !== 'string' ||
      raw.issuer.replace(/\/$/, '') !== issuer.replace(/\/$/, '')
    )
      throw new BadGatewayException('Identity provider issuer does not match');
    for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
      if (typeof raw[key] !== 'string')
        throw new BadGatewayException(`Identity provider discovery is missing ${key}`);
      oidcUrl(raw[key] as string);
    }
    if (
      !Array.isArray(raw.response_types_supported) ||
      !raw.response_types_supported.includes('code')
    )
      throw new BadGatewayException(
        'The identity provider must support the authorization code flow',
      );
    return raw as Record<string, unknown> & {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      jwks_uri: string;
    };
  }
  async testConnection(issuer: string) {
    const discovery = await this.discovery(issuer);
    const jwks = await this.json(discovery.jwks_uri);
    if (!Array.isArray(jwks.keys) || !jwks.keys.length)
      throw new BadGatewayException('Identity provider did not publish signing keys');
    return {
      ok: true,
      issuer: discovery.issuer,
      signingKeys: jwks.keys.length,
      checkedAt: new Date().toISOString(),
      message:
        'Discovery and signing keys are reachable. Complete a staff sign-in to validate the client credentials.',
    };
  }
  async start() {
    const o = await this.runtime();
    const discovery = await this.discovery(o.issuer!);
    const state = randomBytes(32).toString('base64url'),
      nonce = randomBytes(32).toString('base64url'),
      browser = randomBytes(32).toString('base64url'),
      verifier = randomBytes(48).toString('base64url');
    await this.prisma.ssoLoginAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.ssoLoginAttempt.create({
      data: {
        stateHash: digest(state),
        nonceHash: digest(nonce),
        browserHash: digest(browser),
        providerVersion: o.version,
        ssoPropertyId: o.propertyId,
        codeVerifier: verifier,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const url = new URL(discovery.authorization_endpoint);
    for (const [key, value] of Object.entries({
      client_id: o.clientId!,
      redirect_uri: o.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: digest64(verifier),
      code_challenge_method: 'S256',
    }))
      url.searchParams.set(key, value);
    if (o.provider === 'google' && o.allowedEmailDomains.length === 1)
      url.searchParams.set('hd', o.allowedEmailDomains[0]!);
    return { url: url.toString(), browser };
  }
  async callback(code: string | undefined, state: string | undefined, browser?: string) {
    if (!code || !state || !browser)
      throw new BadRequestException(
        'SSO response is incomplete. Start sign-in again in this browser.',
      );
    const o = await this.runtime();
    const attempt = await this.prisma.ssoLoginAttempt.findFirst({
      where: {
        stateHash: digest(state),
        browserHash: digest(browser),
        providerVersion: o.version,
        claimedAt: null,
        completedAt: null,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!attempt) throw new UnauthorizedException('SSO request is invalid or expired');
    const claimed = await this.prisma.ssoLoginAttempt.updateMany({
      where: { id: attempt.id, claimedAt: null, expiresAt: { gt: new Date() } },
      data: { claimedAt: new Date() },
    });
    if (claimed.count !== 1) throw new UnauthorizedException('SSO request was already used');
    const discovery = await this.discovery(o.issuer!);
    const methods = Array.isArray(discovery.token_endpoint_auth_methods_supported)
      ? discovery.token_endpoint_auth_methods_supported
      : ['client_secret_basic'];
    const basic =
      (o.provider === 'okta' && methods.includes('client_secret_basic')) ||
      !methods.includes('client_secret_post');
    if (basic && !methods.includes('client_secret_basic'))
      throw new BadGatewayException(
        'The identity provider must support client_secret_basic or client_secret_post',
      );
    const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: o.redirectUri,
      code_verifier: attempt.codeVerifier,
    });
    if (basic)
      headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(o.clientId!)}:${encodeURIComponent(o.clientSecret)}`).toString('base64')}`;
    else {
      body.set('client_id', o.clientId!);
      body.set('client_secret', o.clientSecret);
    }
    const token = await this.json(discovery.token_endpoint, { method: 'POST', headers, body });
    if (typeof token.id_token !== 'string')
      throw new UnauthorizedException('The identity provider did not return a signed ID token');
    let profile;
    try {
      const keys = createRemoteJWKSet(new URL(discovery.jwks_uri), {
        [customFetch]: (url, init) => oidcFetch(String(url), init),
      });
      ({ payload: profile } = await jwtVerify(token.id_token, keys, {
        issuer: discovery.issuer,
        audience: o.clientId!,
        algorithms: ['RS256', 'ES256'],
        clockTolerance: 30,
        maxTokenAge: '10m',
        requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
      }));
    } catch {
      throw new UnauthorizedException('The identity provider token could not be verified');
    }
    if (
      typeof profile.nonce !== 'string' ||
      digest(profile.nonce) !== attempt.nonceHash ||
      !profile.sub ||
      (profile.azp !== undefined && profile.azp !== o.clientId) ||
      (Array.isArray(profile.aud) && profile.aud.length > 1 && profile.azp !== o.clientId)
    )
      throw new UnauthorizedException('The identity provider token does not match this sign-in');
    // Google requires the signed Workspace hosted-domain claim. Entra's tenant-specific
    // issuer establishes the directory boundary even when email_verified is omitted.
    if (
      o.provider === 'google' &&
      (typeof profile.hd !== 'string' || !o.allowedEmailDomains.includes(profile.hd.toLowerCase()))
    )
      throw new UnauthorizedException('Use an approved Google Workspace organisation');
    const verified = profile.email_verified === true || o.provider === 'entra';
    const email = typeof profile.email === 'string' ? profile.email : profile.preferred_username;
    if (
      !verified ||
      typeof email !== 'string' ||
      !o.allowedEmailDomains.includes(email.toLowerCase().split('@')[1] ?? '')
    )
      throw new UnauthorizedException('A verified company email in an approved domain is required');
    const user = await this.resolveUser(o, profile.sub, email, profile.name);
    const amr = Array.isArray(profile.amr) ? profile.amr : [];
    const mfaTime = typeof profile.auth_time === 'number' ? profile.auth_time * 1000 : 0;
    const mfa =
      (amr.includes('mfa') || (amr.includes('pwd') && amr.includes('otp'))) &&
      mfaTime > 0 &&
      Date.now() - mfaTime <= 5 * 60_000 &&
      mfaTime <= Date.now() + 30_000;
    const exchange = randomBytes(48).toString('base64url');
    await this.prisma.ssoLoginAttempt.update({
      where: { id: attempt.id },
      data: {
        userId: user.id,
        userAuthVersion: user.authVersion,
        exchangeCodeHash: digest(exchange),
        completedAt: new Date(),
        mfaSatisfiedAt: mfa ? new Date(mfaTime) : null,
        codeVerifier: '',
        expiresAt: new Date(Date.now() + 5 * 60_000),
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff_sso',
      propertyId: o.propertyId,
      action: 'auth.sso.provider_verified',
      targetType: 'user',
      targetId: user.id,
      after: { provider: o.provider, issuer: o.issuer },
    });
    return exchange;
  }
  async exchange(code: string, browser?: string, mfaCode?: string) {
    if (!browser)
      throw new UnauthorizedException('SSO sign-in must finish in the browser where it started');
    const o = await this.runtime();
    const attempt = await this.prisma.ssoLoginAttempt.findFirst({
      where: {
        exchangeCodeHash: digest(code),
        browserHash: digest(browser),
        providerVersion: o.version,
        userId: { not: null },
        completedAt: { not: null },
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!attempt?.userId) throw new UnauthorizedException('SSO sign-in is invalid or expired');
    const user = await this.prisma.user.findUnique({
      where: { id: attempt.userId },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active' || user.authVersion !== attempt.userAuthVersion)
      throw new UnauthorizedException('Staff account is inactive');
    let enrollmentRequired = false;
    let mfaAt = attempt.mfaSatisfiedAt?.getTime();
    const key = `sso:${user.id}`;
    if (await this.auth.isCredentialLocked(key))
      throw new UnauthorizedException('Sign-in is temporarily locked. Try again later.');
    const appRequired = requiresAuthenticator(user.roleAssignments);
    if (appRequired || (user.roleAssignments.some((r) => MFA_ROLES.has(r.role)) && !mfaAt)) {
      if (!user.mfaSecret) {
        if (!mfaCode)
          return {
            enrollment: await this.auth.beginMfaForVerifiedUser(user.id),
            account: user.email,
          };
        await this.auth.validateMfaEnrollment(user.id, mfaCode);
        enrollmentRequired = true;
      }
      if (
        !enrollmentRequired &&
        (!mfaCode || !(await this.auth.verifyMfaCode(user.id, user.mfaSecret!, mfaCode)))
      ) {
        if (mfaCode) await this.auth.recordCredentialFailure(key);
        throw new UnauthorizedException({
          error: {
            code: 'MFA_REQUIRED',
            message:
              'Enter your HotelQR authenticator or recovery code to complete company sign-in',
          },
        });
      }
      mfaAt = Date.now();
    }
    const consumed = await this.prisma.ssoLoginAttempt.updateMany({
      where: { id: attempt.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) throw new UnauthorizedException('SSO sign-in was already used');
    await this.auth.clearCredentialFailures(key);
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff_sso',
      propertyId: o.propertyId,
      action: 'auth.sso.login',
      targetType: 'user',
      targetId: user.id,
    });
    if (enrollmentRequired) return this.auth.completeMfaForVerifiedUser(user.id, mfaCode!);
    return appRequired
      ? this.auth.issueSession(user.id, mfaAt, 'authenticator')
      : this.auth.issueSession(user.id, mfaAt);
  }
  private async resolveUser(o: Runtime, subject: string, emailValue: string, name: unknown) {
    const email = emailValue.trim().toLowerCase();
    const linked = await this.prisma.user.findFirst({
      where: { ssoIssuer: o.issuer, ssoSubject: subject },
      include: { roleAssignments: true },
    });
    const existing =
      linked ??
      (await this.prisma.user.findUnique({ where: { email }, include: { roleAssignments: true } }));
    if (existing) {
      if (
        existing.status !== 'active' ||
        (existing.propertyId !== o.propertyId &&
          !existing.roleAssignments.some((r) => r.propertyId === o.propertyId))
      )
        throw new UnauthorizedException('Staff account is inactive or not assigned to this hotel');
      if (
        existing.ssoSubject &&
        (existing.ssoSubject !== subject || existing.ssoIssuer !== o.issuer)
      )
        throw new UnauthorizedException('Staff account is linked to another corporate identity');
      return this.prisma.user.update({
        where: { id: existing.id },
        data: { ssoIssuer: o.issuer, ssoSubject: subject },
      });
    }
    if (
      !o.autoProvision ||
      !['front_desk', 'waiter', 'kitchen', 'bar', 'runner'].includes(o.defaultRole)
    )
      throw new UnauthorizedException(
        'Ask your hotel administrator to provision your staff account',
      );
    return this.prisma.user.create({
      data: {
        email,
        name: typeof name === 'string' ? name.slice(0, 160) : email,
        propertyId: o.propertyId,
        ssoIssuer: o.issuer,
        ssoSubject: subject,
        status: 'active',
        activatedAt: new Date(),
        roleAssignments: {
          create: { propertyId: o.propertyId, role: o.defaultRole, scope: 'property' },
        },
      },
    });
  }
  private async json(url: string, init?: RequestInit) {
    const res = await oidcFetch(url, init);
    if (!res.ok) throw new BadGatewayException('Identity provider request failed');
    try {
      return (await res.json()) as Record<string, unknown>;
    } catch {
      throw new BadGatewayException('Identity provider returned an invalid response');
    }
  }
}
function digest(v: string) {
  return createHash('sha256').update(v).digest('hex');
}
function digest64(v: string) {
  return createHash('sha256').update(v).digest('base64url');
}
