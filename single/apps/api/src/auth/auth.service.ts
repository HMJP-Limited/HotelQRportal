import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { verifyPassword } from './password.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { MfaService } from './mfa.service.js';

export const MFA_ROLES = new Set(['manager', 'property_admin', 'group_admin']);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwtGuard: JwtAuthGuard,
    private readonly mfa: MfaService,
  ) {}

  /** Staff login — validates password and enforces TOTP where required. */
  async login(email: string, password: string, mfaCode?: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roleAssignments: true },
    });

    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }
    const mfaRequired =
      Boolean(user.mfaSecret) ||
      user.roleAssignments.some((assignment) => MFA_ROLES.has(assignment.role));
    if (mfaRequired && !user.mfaSecret) {
      throw new ForbiddenException({
        error: { code: 'MFA_ENROLLMENT_REQUIRED', message: 'Authenticator enrollment is required' },
      });
    }
    if (mfaRequired && (!mfaCode || !this.mfa.verify(this.mfa.decrypt(user.mfaSecret!), mfaCode))) {
      throw new UnauthorizedException({
        error: { code: 'MFA_REQUIRED', message: 'A valid authenticator code is required' },
      });
    }

    return this.issueSession(user.id, mfaRequired ? Date.now() : undefined);
  }

  async issueSession(userId: string, mfaAt?: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'USER_INACTIVE', message: 'User not active' },
      });
    }
    const privileged = user.roleAssignments.some((assignment) => MFA_ROLES.has(assignment.role));
    if (privileged && !mfaAt) {
      throw new ForbiddenException({
        error: { code: 'MFA_REQUIRED', message: 'Multi-factor authentication is required' },
      });
    }
    const accessToken = this.jwtGuard.signJwt(
      { sub: user.id, email: user.email, type: 'access', ...(mfaAt ? { mfaAt } : {}) },
      600, // 10 minutes
    );

    const refreshToken = this.newRefreshToken();
    await this.prisma.staffRefreshSession.create({
      data: {
        userId: user.id,
        familyId: randomUUID(),
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        mfaAt: mfaAt ? new Date(mfaAt) : undefined,
      },
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        roles: user.roleAssignments.map((ra) => ({
          role: ra.role,
          propertyId: ra.propertyId,
          outletId: ra.outletId,
        })),
      },
    };
  }

  async startMfaEnrollment(email: string, password: string) {
    const user = await this.requirePassword(email, password);
    if (user.mfaSecret) throw new BadRequestException('MFA is already enrolled');
    const enrollment = this.mfa.generate(user.email);
    await this.prisma.mfaEnrollment.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        secretEnvelope: this.mfa.encrypt(enrollment.secret),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
      update: {
        secretEnvelope: this.mfa.encrypt(enrollment.secret),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    return enrollment;
  }

  async confirmMfaEnrollment(email: string, password: string, code: string) {
    const user = await this.requirePassword(email, password);
    const enrollment = await this.prisma.mfaEnrollment.findFirst({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
    });
    if (!enrollment) throw new BadRequestException('MFA enrollment is missing or expired');
    const secret = this.mfa.decrypt(enrollment.secretEnvelope);
    if (!this.mfa.verify(secret, code)) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_MFA', message: 'Authenticator code is invalid' },
      });
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaSecret: this.mfa.encrypt(secret) },
      }),
      this.prisma.mfaEnrollment.delete({ where: { userId: user.id } }),
    ]);
    return this.issueSession(user.id, Date.now());
  }

  async stepUp(userId: string, code?: string, mfaAt?: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'USER_INACTIVE', message: 'User not active' },
      });
    }
    if (user.mfaSecret) {
      if (!code) {
        throw new UnauthorizedException({
          error: { code: 'MFA_CODE_REQUIRED', message: 'A fresh authenticator code is required' },
        });
      }
      if (!this.mfa.verify(this.mfa.decrypt(user.mfaSecret), code)) {
        throw new UnauthorizedException({
          error: { code: 'INVALID_MFA', message: 'Authenticator code is invalid' },
        });
      }
    } else if (!mfaAt || mfaAt > Date.now() + 30_000 || Date.now() - mfaAt > 5 * 60_000) {
      throw new UnauthorizedException({
        error: {
          code: 'SSO_REAUTH_REQUIRED',
          message: 'Sign in with company SSO again to refresh MFA assurance',
        },
      });
    }
    return { stepUpToken: this.jwtGuard.signJwt({ sub: user.id, type: 'step_up' }, 300) };
  }

  verifyStepUp(token: string | undefined, userId: string) {
    if (!token) return false;
    try {
      const payload = this.jwtGuard.verifyJwt(token);
      return payload.type === 'step_up' && payload.sub === userId;
    } catch {
      return false;
    }
  }

  /** Refresh an expired access token using a valid refresh token. */
  async refresh(refreshToken: string) {
    if (!/^srt_[A-Za-z0-9_-]{43}$/.test(refreshToken)) return this.invalidRefresh();
    const tokenHash = this.hashRefreshToken(refreshToken);
    const nextToken = this.newRefreshToken();
    try {
      const rotated = await this.prisma.$transaction(async (tx) => {
        const session = await tx.staffRefreshSession.findUnique({
          where: { tokenHash },
          include: { user: { include: { roleAssignments: true } } },
        });
        if (!session) return null;
        if (session.rotatedAt || session.revokedAt || session.expiresAt <= new Date()) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        if (session.user.status !== 'active') {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        const privileged = session.user.roleAssignments.some((assignment) =>
          MFA_ROLES.has(assignment.role),
        );
        if (privileged && !session.mfaAt) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        const claimed = await tx.staffRefreshSession.updateMany({
          where: { id: session.id, rotatedAt: null, revokedAt: null },
          data: { rotatedAt: new Date() },
        });
        if (claimed.count !== 1) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        await tx.staffRefreshSession.create({
          data: {
            userId: session.userId,
            familyId: session.familyId,
            tokenHash: this.hashRefreshToken(nextToken),
            expiresAt: session.expiresAt,
            mfaAt: session.mfaAt,
          },
        });
        return {
          accessToken: this.jwtGuard.signJwt(
            {
              sub: session.user.id,
              email: session.user.email,
              type: 'access',
              ...(session.mfaAt ? { mfaAt: session.mfaAt.getTime() } : {}),
            },
            600,
          ),
          refreshToken: nextToken,
        };
      });
      if (!rotated) return this.invalidRefresh();
      return rotated;
    } catch {
      return this.invalidRefresh();
    }
  }

  async logout(refreshToken: string) {
    if (/^srt_[A-Za-z0-9_-]{43}$/.test(refreshToken)) {
      const session = await this.prisma.staffRefreshSession.findUnique({
        where: { tokenHash: this.hashRefreshToken(refreshToken) },
      });
      if (session) {
        await this.prisma.staffRefreshSession.updateMany({
          where: { familyId: session.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }
    return { revoked: true };
  }

  private invalidRefresh(): never {
    throw new UnauthorizedException({
      error: { code: 'INVALID_REFRESH', message: 'Refresh token is invalid or expired' },
    });
  }

  private newRefreshToken() {
    return `srt_${randomBytes(32).toString('base64url')}`;
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async requirePassword(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (
      !user ||
      user.status !== 'active' ||
      !user.passwordHash ||
      !(await verifyPassword(password, user.passwordHash))
    ) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }
    return user;
  }
}
