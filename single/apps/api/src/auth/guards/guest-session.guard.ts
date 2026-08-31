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

/**
 * Guard for guest-facing endpoints. Extracts the `sid` cookie (or
 * X-Guest-Session header) and attaches the GuestSession to the request.
 *
 * Endpoints marked @Public() bypass this guard entirely.
 */
@Injectable()
export class GuestSessionGuard implements CanActivate {
  private readonly logger = new Logger(GuestSessionGuard.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();

    // Try cookie first, then header
    const sessionId: string | undefined =
      request.cookies?.sid ?? request.headers['x-guest-session'];

    if (!sessionId) {
      throw new UnauthorizedException({
        error: { code: 'NO_SESSION', message: 'Guest session required' },
      });
    }

    try {
      const session = await this.prisma.guestSession.findUnique({
        where: { id: sessionId },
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

      request.guestSession = {
        id: session.id,
        outletId: session.outletId,
        roomId: session.roomId,
        tableId: session.tableId,
        deviceLanguage: session.deviceLanguage,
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
