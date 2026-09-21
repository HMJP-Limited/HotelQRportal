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
import { AuthService, MFA_ROLES } from './auth.service.js';
import { AuditService } from '../audit/audit.service.js';
import { correlationHeaders } from '../telemetry/correlation.js';

interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
}

interface OidcProfile {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  amr?: unknown;
}

@Injectable()
export class SsoService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  status() {
    const issuer = this.config.get<string>('sso.issuer')?.replace(/\/$/, '') ?? '';
    return {
      enabled: this.isConfigured(),
      issuer: issuer || null,
      theme: this.config.get<string>('staff.authTheme') ?? 'aura',
      hotelName: this.config.get<string>('hotel.brandName') ?? 'HotelQR',
      passkeyEnabled: Boolean(
        this.config.get<string>('staff.webauthnRpId') &&
        this.config.get<string>('staff.webauthnOrigin'),
      ),
      badgeEnabled: this.config.get<boolean>('staff.badgeAuthEnabled') ?? false,
    };
  }

  async start() {
    this.requireConfigured();
    const discovery = await this.discovery();
    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(codeVerifier).digest('base64url');
    await this.prisma.ssoLoginAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.ssoLoginAttempt.create({
      data: {
        stateHash: digest(state),
        codeVerifier,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const authorize = new URL(discovery.authorization_endpoint);
    authorize.searchParams.set('client_id', this.required('sso.clientId'));
    authorize.searchParams.set('redirect_uri', this.redirectUri());
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('scope', 'openid email profile');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('code_challenge', challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    return authorize.toString();
  }

  async callback(code: string | undefined, state: string | undefined) {
    if (!code || !state) throw new BadRequestException('OIDC callback is incomplete');
    this.requireConfigured();
    const attempt = await this.prisma.ssoLoginAttempt.findFirst({
      where: {
        stateHash: digest(state),
        completedAt: null,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!attempt) throw new UnauthorizedException('OIDC state is invalid or expired');

    const discovery = await this.discovery();
    const tokenResponse = await this.fetchJson(discovery.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri(),
        client_id: this.required('sso.clientId'),
        client_secret: this.required('sso.clientSecret'),
        code_verifier: attempt.codeVerifier,
      }),
    });
    const accessToken = tokenResponse.access_token;
    if (typeof accessToken !== 'string' || !accessToken) {
      throw new BadGatewayException('OIDC provider did not return an access token');
    }
    const profile = (await this.fetchJson(discovery.userinfo_endpoint, {
      headers: { authorization: `Bearer ${accessToken}` },
    })) as OidcProfile;
    const user = await this.resolveUser(discovery.issuer, profile);
    const privilegedAssignments = await this.prisma.roleAssignment.count({
      where: { userId: user.id, role: { in: [...MFA_ROLES] } },
    });
    const upstreamMfa =
      Array.isArray(profile.amr) &&
      profile.amr.some(
        (method) => typeof method === 'string' && ['mfa', 'otp', 'hwk', 'swk'].includes(method),
      );
    if (privilegedAssignments > 0 && !upstreamMfa) {
      throw new UnauthorizedException('The identity provider must assert MFA for this staff role');
    }
    const mfaSatisfiedAt = upstreamMfa ? new Date() : null;
    const exchangeCode = randomBytes(48).toString('base64url');
    const completed = await this.prisma.ssoLoginAttempt.updateMany({
      where: { id: attempt.id, completedAt: null, expiresAt: { gt: new Date() } },
      data: {
        userId: user.id,
        exchangeCodeHash: digest(exchangeCode),
        completedAt: new Date(),
        mfaSatisfiedAt,
      },
    });
    if (completed.count !== 1) throw new UnauthorizedException('OIDC login was already completed');
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff_sso',
      propertyId: user.propertyId ?? undefined,
      action: 'auth.sso.login_completed',
      targetType: 'user',
      targetId: user.id,
      after: { issuer: discovery.issuer },
    });
    return exchangeCode;
  }

  async exchange(code: string) {
    const attempt = await this.prisma.ssoLoginAttempt.findFirst({
      where: {
        exchangeCodeHash: digest(code),
        userId: { not: null },
        completedAt: { not: null },
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!attempt?.userId)
      throw new UnauthorizedException('SSO exchange code is invalid or expired');
    const consumed = await this.prisma.ssoLoginAttempt.updateMany({
      where: { id: attempt.id, usedAt: null },
      data: { usedAt: new Date(), codeVerifier: '' },
    });
    if (consumed.count !== 1) throw new UnauthorizedException('SSO exchange code was already used');
    return this.auth.issueSession(attempt.userId, attempt.mfaSatisfiedAt?.getTime());
  }

  private async resolveUser(issuer: string, profile: OidcProfile) {
    if (typeof profile.sub !== 'string' || typeof profile.email !== 'string') {
      throw new UnauthorizedException('OIDC profile requires subject and email claims');
    }
    if (profile.email_verified !== true) {
      throw new UnauthorizedException('OIDC email address is not verified');
    }
    const email = profile.email.trim().toLowerCase();
    this.assertAllowedDomain(email);
    const linked = await this.prisma.user.findFirst({
      where: { ssoIssuer: issuer, ssoSubject: profile.sub },
    });
    if (linked) {
      if (linked.status !== 'active') throw new UnauthorizedException('Staff account is inactive');
      return linked;
    }
    const byEmail = await this.prisma.user.findUnique({ where: { email } });
    if (byEmail) {
      if (byEmail.status !== 'active') throw new UnauthorizedException('Staff account is inactive');
      if (
        byEmail.ssoSubject &&
        (byEmail.ssoSubject !== profile.sub || byEmail.ssoIssuer !== issuer)
      ) {
        throw new UnauthorizedException('Staff account is linked to another SSO identity');
      }
      return this.prisma.user.update({
        where: { id: byEmail.id },
        data: { ssoIssuer: issuer, ssoSubject: profile.sub },
      });
    }
    if (!this.config.get<boolean>('sso.autoProvision')) {
      throw new UnauthorizedException('Staff account has not been provisioned');
    }
    const propertyId = this.required('sso.defaultPropertyId');
    const role = this.defaultRole();
    return this.prisma.user.create({
      data: {
        email,
        name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : email,
        propertyId,
        ssoIssuer: issuer,
        ssoSubject: profile.sub,
        roleAssignments: { create: { propertyId, role, scope: 'hotel' } },
      },
    });
  }

  private assertAllowedDomain(email: string) {
    const allowed = this.config.get<string[]>('sso.allowedEmailDomains') ?? [];
    const domain = email.split('@')[1];
    if (!domain || allowed.length === 0 || !allowed.includes(domain)) {
      throw new UnauthorizedException('Email domain is not allowed for SSO');
    }
  }

  private defaultRole() {
    const role = this.required('sso.defaultRole');
    if (
      !['property_admin', 'manager', 'kitchen', 'bar', 'waiter', 'runner', 'front_desk'].includes(
        role,
      )
    ) {
      throw new ServiceUnavailableException('SSO_DEFAULT_ROLE is invalid');
    }
    return role;
  }

  private async discovery() {
    const issuer = this.required('sso.issuer').replace(/\/$/, '');
    this.assertSecureUrl(issuer);
    const raw = await this.fetchJson(`${issuer}/.well-known/openid-configuration`);
    const result: OidcDiscovery = {
      issuer: this.stringClaim(raw, 'issuer'),
      authorization_endpoint: this.stringClaim(raw, 'authorization_endpoint'),
      token_endpoint: this.stringClaim(raw, 'token_endpoint'),
      userinfo_endpoint: this.stringClaim(raw, 'userinfo_endpoint'),
    };
    if (result.issuer?.replace(/\/$/, '') !== issuer) {
      throw new BadGatewayException('OIDC discovery issuer mismatch');
    }
    for (const endpoint of [
      result.authorization_endpoint,
      result.token_endpoint,
      result.userinfo_endpoint,
    ]) {
      this.assertSecureUrl(endpoint);
    }
    return result;
  }

  private async fetchJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const response = await fetch(url, {
      ...init,
      headers: correlationHeaders(init?.headers),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!response?.ok) throw new BadGatewayException('OIDC provider request failed');
    return response.json() as Promise<Record<string, unknown>>;
  }

  private redirectUri() {
    const value = this.required('sso.redirectUri');
    this.assertSecureUrl(value);
    return value;
  }

  private stringClaim(value: Record<string, unknown>, key: string) {
    const claim = value[key];
    if (typeof claim !== 'string' || !claim) {
      throw new BadGatewayException(`OIDC discovery is missing ${key}`);
    }
    return claim;
  }

  private assertSecureUrl(value: unknown) {
    if (typeof value !== 'string')
      throw new ServiceUnavailableException('OIDC endpoint is missing');
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ServiceUnavailableException('OIDC endpoint URL is invalid');
    }
    if (
      url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
    ) {
      throw new ServiceUnavailableException('OIDC endpoints must use HTTPS');
    }
  }

  private isConfigured() {
    return (
      ['sso.issuer', 'sso.clientId', 'sso.clientSecret', 'sso.redirectUri'].every((key) =>
        Boolean(this.config.get<string>(key)),
      ) && (this.config.get<string[]>('sso.allowedEmailDomains')?.length ?? 0) > 0
    );
  }

  private requireConfigured() {
    if (!this.isConfigured()) throw new ServiceUnavailableException('OIDC SSO is not configured');
  }

  private required(key: string) {
    const value = this.config.get<string>(key)?.trim();
    if (!value) throw new ServiceUnavailableException(`${key} is not configured`);
    return value;
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
