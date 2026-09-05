import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { hashMobileLoyaltyToken, isMobileLoyaltyToken } from './mobile-loyalty-token.js';
import { activateTenantScope } from '../prisma/tenant-context.js';

export interface MobileLoyaltySessionData {
  id: string;
  accountId: string;
  propertyId: string;
}

@Injectable()
export class MobileLoyaltyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaClient) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const authorization = request.headers.authorization as string | undefined;
    const [scheme, token, ...extra] = authorization?.split(' ') ?? [];
    if (
      scheme?.toLowerCase() !== 'bearer' ||
      !token ||
      extra.length ||
      !isMobileLoyaltyToken(token)
    )
      throw this.unauthorized();

    const session = await this.prisma.mobileLoyaltySession.findUnique({
      where: { tokenHash: hashMobileLoyaltyToken(token) },
      include: { account: { select: { id: true, propertyId: true, status: true } } },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.account.status !== 'active'
    )
      throw this.unauthorized();

    request.mobileLoyaltySession = {
      id: session.id,
      accountId: session.account.id,
      propertyId: session.account.propertyId,
    } satisfies MobileLoyaltySessionData;
    await this.prisma.mobileLoyaltySession.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    });
    activateTenantScope([session.account.propertyId]);
    return true;
  }

  private unauthorized() {
    return new UnauthorizedException({
      error: { code: 'MOBILE_SESSION_INVALID', message: 'Mobile membership session is invalid' },
    });
  }
}
