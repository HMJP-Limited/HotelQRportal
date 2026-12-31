import { staffAssignment } from '@hotelqr/contracts';
import { requireCashierDuty } from '../cashier-duty.js';
import { requiresActionProof, verifyAdminAction } from '../super-admin-action.js';
import { MFA_ROLES, requiresAuthenticator } from '../mfa-policy.js';
import { directorBusiness, hotelDirector, checkDirectorRequest } from '../director-access.js';
import { myTasks, taskMetadata } from '../../staff/tasks.js';
import { assistanceActor } from '../staff-assistance.js';
import { assertMobileDevice, deviceCookie } from '../mobile-device.js';
import { nativeActor } from '../../mcp/native-context.js';
import { sessionDeadline } from '../staff-timeouts.js';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { IS_PUBLIC_KEY } from '../public.decorator.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { activateTenantScope, resolveStaffTenantScope } from '../../prisma/tenant-context.js';

/**
 * Guard for staff endpoints. Verifies JWT from Authorization: Bearer header,
 * loads user + role assignments, and attaches to request.
 *
 * JWT is HMAC-SHA256 signed with a deployment-scoped secret. Production startup requires at
 * least 32 bytes of key material; centrally managed hotels can use the OIDC exchange instead.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);
  private readonly jwtSecret: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
  ) {
    const configuredSecret = this.config.get<string>('jwt.secret');
    const isProduction = this.config.get<string>('nodeEnv') === 'production';

    if (isProduction && (!configuredSecret || Buffer.byteLength(configuredSecret) < 32)) {
      throw new Error('JWT_SECRET must contain at least 32 bytes in production');
    }

    this.jwtSecret = configuredSecret ?? 'hotelqr-development-secret-change-before-production';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const endpoint = String(request.routeOptions?.url ?? '');
    const delegated = nativeActor(request);
    if (delegated && delegated.propertyId) {
      // Internal MCP writes must be confirmed via the interactive staff action.
      if (
        delegated.roles.some((r) => r.role === 'group_admin') &&
        requiresActionProof(request.method, endpoint, request.query)
      ) {
        const step = request.headers['x-step-up-token'];
        if (typeof step !== 'string') throw new ForbiddenException();
        let approval;
        try {
          approval = this.verifyJwt(step);
        } catch {
          throw new ForbiddenException();
        }
        if (
          approval.sub !== delegated.id ||
          approval.type !== 'step_up' ||
          !approval.fid ||
          !approval.jti
        )
          throw new ForbiddenException();
      }
      checkDirectorRequest(delegated.roles, request.method, endpoint);
      activateTenantScope([delegated.propertyId]);
      await requireCashierDuty(this.prisma, delegated, endpoint);
      request.user = delegated;
      return true;
    }
    const authHeader = request.headers['authorization'];

    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        error: { code: 'NO_TOKEN', message: 'Bearer token required' },
      });
    }

    const token = authHeader.slice(7);

    if (token.startsWith('assist_')) {
      if (endpoint.startsWith('/api/v1/greetings/')) throw new ForbiddenException();
      const subject = await assistanceActor(
        this.prisma,
        token,
        request.method,
        request.routeOptions?.url,
      );
      checkDirectorRequest(subject.roles, request.method, endpoint);
      activateTenantScope([subject.propertyId]);
      await requireCashierDuty(this.prisma, subject, endpoint);
      request.user = subject;
      return true;
    }
    try {
      const payload = this.verifyJwt(token);

      if (payload.type !== 'access') throw new Error('Unsupported staff token type');

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { roleAssignments: true },
      });

      if (!user || user.status !== 'active') {
        throw new UnauthorizedException({
          error: { code: 'USER_INACTIVE', message: 'User account is not active' },
        });
      }
      if (!Number.isInteger(payload.av) || payload.av !== user.authVersion) {
        throw new UnauthorizedException({
          error: { code: 'SESSION_REVOKED', message: 'Staff session has been revoked' },
        });
      }

      const director = requiresAuthenticator(user.roleAssignments);
      if (director && !user.mfaSecret)
        throw new UnauthorizedException({
          error: {
            code: 'MFA_ENROLLMENT_REQUIRED',
            message: 'Sign in to set up your authenticator app.',
          },
        });
      if (
        user.roleAssignments.some((r) => MFA_ROLES.has(r.role)) &&
        (!Number.isSafeInteger(payload.mfaAt) ||
          !payload.mfaAt ||
          payload.mfaAt < 1 ||
          payload.mfaAt > Date.now() + 30000)
      ) {
        throw new UnauthorizedException({
          error: { code: 'MFA_REQUIRED', message: 'Sign in with multi-factor authentication.' },
        });
      }
      let lockedStation;
      if (payload.fid) {
        await sessionDeadline(this.prisma, user.id, payload.fid);
        lockedStation = await assertMobileDevice(
          this.prisma,
          payload.fid,
          request.cookies?.[deviceCookie],
          request.url?.split('?')[0],
        );
      }
      const tenantScope = await resolveStaffTenantScope(this.prisma, user.roleAssignments);
      activateTenantScope(tenantScope.propertyIds, tenantScope);

      request.user = {
        lockedStation,
        id: user.id,
        email: user.email,
        name: user.name,
        propertyId: user.propertyId,
        ...(/\bsupervisor\b/i.test(user.jobTitle ?? '') && { supervisor: true }),
        roles: user.roleAssignments
          .map(staffAssignment)
          .filter(
            (r) =>
              (r.role !== 'hotel_manager' || r.scope !== 'unassigned') &&
              (!endpoint.startsWith('/api/v1/greetings/') || r.scope !== 'unassigned'),
          )
          .map((ra) => ({
            role: ra.role,
            propertyId: ra.propertyId,
            outletId: ra.outletId ?? undefined,
          })),
        mfaAt: payload.mfaAt,
        familyId: payload.fid,
      };

      const executives = user.roleAssignments.filter(hotelDirector);
      const business =
        executives.length > 0 && directorBusiness(endpoint, request.method) && !lockedStation;
      if (business && !endpoint.startsWith('/api/v1/staff/stocktaking/')) {
        for (const r of executives)
          request.user.roles.push({ role: 'property_admin', propertyId: r.propertyId });
      }
      if (
        (user.roleAssignments.some((r) => r.role === 'group_admin') || business) &&
        requiresActionProof(request.method, endpoint, request.query)
      ) {
        await verifyAdminAction(
          this.prisma,
          request.user,
          request.headers['x-step-up-token'],
          (value) => this.verifyJwt(value),
        );
      }
      await requireCashierDuty(this.prisma, request.user, endpoint);
      // Load assignments only on handlers which explicitly support delegating a task.
      checkDirectorRequest(user.roleAssignments, request.method, endpoint);
      if (
        !lockedStation &&
        ((typeof context.getHandler() === 'function' &&
          Reflect.hasMetadata(taskMetadata, context.getHandler())) ||
          endpoint.startsWith('/api/v1/greetings/') ||
          endpoint.startsWith('/api/v1/reports/') ||
          endpoint.startsWith('/api/v1/staff/sku/') ||
          endpoint.startsWith('/api/v1/staff/owner-orders/') ||
          endpoint.startsWith('/api/v1/staff/support/') ||
          endpoint.endsWith('/split-confirm') ||
          endpoint.startsWith('/api/v1/staff/pos-operations/'))
      ) {
        request.user.grants = await myTasks(this.prisma, request.user);
      }
      return true;
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) throw err;
      this.logger.warn('JWT verification failed', err);
      throw new UnauthorizedException({
        error: { code: 'INVALID_TOKEN', message: 'Token is invalid or expired' },
      });
    }
  }

  /** Simple HMAC-SHA256 JWT implementation (header.payload.signature). */
  verifyJwt(token: string): {
    sub: string;
    jti?: string;
    exp: number;
    iat: number;
    type?: string;
    email?: string;
    mfaAt?: number;
    av?: number;
    fid?: string;
  } {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Malformed JWT');

    const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString()) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      throw new Error('Unsupported JWT header');
    }
    const expectedSig = createHmac('sha256', this.jwtSecret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const sigBuffer = Buffer.from(signatureB64, 'base64url');
    const expectedBuffer = Buffer.from(expectedSig, 'base64url');

    if (sigBuffer.length !== expectedBuffer.length || !timingSafeEqual(sigBuffer, expectedBuffer)) {
      throw new Error('Invalid signature');
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString()) as {
      sub?: string;
      exp?: number;
      iat?: number;
      type?: string;
      email?: string;
      mfaAt?: number;
      av?: number;
      fid?: string;
    };

    if (!payload.sub || !payload.exp || !payload.iat) {
      throw new Error('Incomplete JWT payload');
    }
    if (payload.exp * 1000 <= Date.now()) {
      throw new Error('Token expired');
    }

    return payload as {
      sub: string;
      exp: number;
      iat: number;
      type?: string;
      email?: string;
      mfaAt?: number;
      av?: number;
      fid?: string;
    };
  }

  /** Utility to sign a JWT — used by the auth service for login. */
  signJwt(payload: Record<string, unknown>, expiresInSeconds = 600): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const body = Buffer.from(
      JSON.stringify({ ...payload, iat: now, exp: now + expiresInSeconds }),
    ).toString('base64url');
    const signature = createHmac('sha256', this.jwtSecret)
      .update(`${header}.${body}`)
      .digest('base64url');
    return `${header}.${body}.${signature}`;
  }
}
