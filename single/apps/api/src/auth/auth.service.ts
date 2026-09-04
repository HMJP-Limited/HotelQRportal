import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { verifyPassword } from './password.js';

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

    const refreshToken = this.jwtGuard.signJwt(
      { sub: user.id, type: 'refresh' },
      86400 * 7, // 7 days
    );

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
    try {
      // Verify will throw if expired/invalid
      const payload = this.jwtGuard.verifyJwt(refreshToken);
      if (payload.type !== 'refresh') {
        throw new Error('Not a refresh token');
      }

      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || user.status !== 'active') {
        throw new UnauthorizedException({
          error: { code: 'USER_INACTIVE', message: 'User not active' },
        });
      }

      const accessToken = this.jwtGuard.signJwt(
        { sub: user.id, email: user.email, type: 'access' },
        600,
      );

      return { accessToken };
    } catch {
      throw new UnauthorizedException({
        error: { code: 'INVALID_REFRESH', message: 'Refresh token is invalid or expired' },
      });
    }
  }
}
