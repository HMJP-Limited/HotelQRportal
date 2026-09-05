import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { verifyPassword } from './password.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwtGuard: JwtAuthGuard,
  ) {}

  /**
   * Staff login — validates email + password, returns access + refresh tokens.
   * MFA enforcement for roles with refund/comp authority (NFR-SEC-005) is
   * placeholder — in production this would integrate TOTP/WebAuthn.
   */
  async login(email: string, password: string) {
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

    return this.issueSession(user.id);
  }

  async issueSession(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'USER_INACTIVE', message: 'User not active' },
      });
    }
    const accessToken = this.jwtGuard.signJwt(
      { sub: user.id, email: user.email, type: 'access' },
      600, // 10 minutes
    );

    const refreshToken = this.newRefreshToken();
    await this.prisma.staffRefreshSession.create({
      data: {
        userId: user.id,
        familyId: randomUUID(),
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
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

  /** Refresh an expired access token using a valid refresh token. */
  async refresh(refreshToken: string) {
    if (!/^srt_[A-Za-z0-9_-]{43}$/.test(refreshToken)) return this.invalidRefresh();
    const tokenHash = this.hashRefreshToken(refreshToken);
    const nextToken = this.newRefreshToken();
    try {
      const rotated = await this.prisma.$transaction(async (tx) => {
        const session = await tx.staffRefreshSession.findUnique({
          where: { tokenHash },
          include: { user: true },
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
          },
        });
        return {
          accessToken: this.jwtGuard.signJwt(
            { sub: session.user.id, email: session.user.email, type: 'access' },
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
}
