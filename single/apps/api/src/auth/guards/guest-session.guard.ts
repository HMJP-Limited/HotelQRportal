import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { IS_PUBLIC_KEY } from '../public.decorator.js';
import { ConfigService } from '@nestjs/config';
import { verifyGuestSessionToken } from '../../session/session-token.js';
import { activateTenantScope } from '../../prisma/tenant-context.js';

/**
 * Guard for guest-facing endpoints. Extracts the `sid` cookie (or
 * X-Guest-Session header) and attaches the GuestSession to the request.
 *
 * Endpoints marked @Public() bypass this guard entirely.
 */
@Injectable()
export class GuestSessionGuard implements CanActivate {
  private readonly logger = new Logger(GuestSessionGuard.name);
  private readonly signingSecret: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly reflector: Reflector,
    config: ConfigService,
  ) {
    const configuredSecret = config.get<string>('session.signingSecret');
    if (config.get<string>('nodeEnv') === 'production' && !configuredSecret) {
      throw new Error('SESSION_SIGNING_SECRET must be configured in production');
    }
    this.signingSecret =
      configuredSecret ?? 'hotelqr-development-session-secret-change-before-production';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();

    // Try cookie first, then header
    const sessionToken: string | undefined =
      request.cookies?.sid ?? request.headers['x-guest-session'];

    if (!sessionToken) {
      throw new UnauthorizedException({
        error: { code: 'NO_SESSION', message: 'Guest session required' },
      });
    }

    const sessionId = verifyGuestSessionToken(sessionToken, this.signingSecret);
    if (!sessionId) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_SESSION', message: 'Guest session signature is invalid' },
      });
    }

    try {
      const session = await this.prisma.guestSession.findUnique({
        where: { id: sessionId },
        include: { outlet: { select: { propertyId: true } } },
      });

      if (!session) {
        throw new UnauthorizedException({
          error: { code: 'INVALID_SESSION', message: 'Guest session not found or expired' },
        });
      }

      const maxAgeMs = 24 * 60 * 60 * 1000;
      if (Date.now() - session.createdAt.getTime() > maxAgeMs) {
        throw new UnauthorizedException({
          error: { code: 'SESSION_EXPIRED', message: 'Guest session has expired' },
        });
      }

      // Update last seen
      await this.prisma.guestSession.update({
        where: { id: sessionId },
        data: { lastSeenAt: new Date() },
      });

      activateTenantScope([session.outlet.propertyId]);

      request.guestSession = {
        id: session.id,
        propertyId: session.outlet.propertyId,
        outletId: session.outletId,
        roomId: session.roomId,
        tableId: session.tableId,
        deviceLanguage: session.deviceLanguage,
        displayCurrency: session.displayCurrency,
      };

      return true;
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.logger.error('Session lookup failed', err);
      throw new UnauthorizedException({
        error: { code: 'SESSION_ERROR', message: 'Unable to verify session' },
      });
    }
  }
}
