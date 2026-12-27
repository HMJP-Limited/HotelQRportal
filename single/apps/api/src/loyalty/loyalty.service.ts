import { issueAppOrderLink } from '../promotion/app-order-handoff.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createMobileLoyaltyToken, hashMobileLoyaltyToken } from './mobile-loyalty-token.js';
import { Prisma, PrismaClient } from '@prisma/client';
import type {
  AdjustLoyaltyPoints,
  CreateLoyaltyAccount,
  LoyaltyCredentials,
  LoyaltyRedemption,
  MobileLoyaltyLogin,
} from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { hashPassword, verifyPassword } from '../auth/password.js';

export interface PreparedRedemption {
  accountId: string;
  points: number;
  valueMinor: number;
}

// Keeps unknown property/member paths on the same scrypt-shaped timing path as a wrong PIN.
const DUMMY_PASSWORD_HASH =
  'scrypt$aG90ZWxxci1tb2JpbGUtZHVtbXk$ig-qIJsWRXDPeCPF43bXAhNHlK2oQRonmFIfe1pXauHLBN48Cmlwnv7p9VHq6kdfJrlMxSSi5qbuIoFS0nKtvQ';

@Injectable()
export class LoyaltyService {
  private readonly pointValueMinor: number;
  private readonly earnMinorPerPoint: number;
  private readonly mobileSessionDays: number;
  private readonly guestUrl: string;

  constructor(
    private readonly prisma: PrismaClient,
    config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.pointValueMinor = config.get<number>('loyalty.pointValueMinor') ?? 100;
    this.earnMinorPerPoint = config.get<number>('loyalty.earnMinorPerPoint') ?? 10_000;
    this.mobileSessionDays = config.get<number>('loyalty.mobileSessionDays') ?? 30;
    this.guestUrl = config.get<string>('hotel.guestOrigin') ?? 'http://hotelqrportal-guest:3000';
    if (!Number.isSafeInteger(this.pointValueMinor) || this.pointValueMinor < 1)
      throw new Error('LOYALTY_POINT_VALUE_MINOR must be a positive safe integer');
    if (!Number.isSafeInteger(this.earnMinorPerPoint) || this.earnMinorPerPoint < 1)
      throw new Error('LOYALTY_EARN_MINOR_PER_POINT must be a positive safe integer');
    if (!Number.isSafeInteger(this.mobileSessionDays) || this.mobileSessionDays < 1)
      throw new Error('MOBILE_LOYALTY_SESSION_DAYS must be a positive safe integer');
  }

  async createMobileSession(input: MobileLoyaltyLogin) {
    const property = await this.prisma.property.findUnique({
      where: { mobileCode: input.propertyCode },
      select: { id: true },
    });
    if (!property) {
      await verifyPassword(input.pin, DUMMY_PASSWORD_HASH);
      throw this.invalidCredentials();
    }
    let account;
    try {
      account = await this.authenticate(this.prisma, property.id, input);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw this.invalidCredentials();
      throw error;
    }
    const token = createMobileLoyaltyToken();
    const expiresAt = new Date(Date.now() + this.mobileSessionDays * 86_400_000);
    await this.prisma.mobileLoyaltySession.create({
      data: { accountId: account.id, tokenHash: hashMobileLoyaltyToken(token), expiresAt },
    });
    return {
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      profile: await this.mobileProfile(account.id),
    };
  }

  async mobileProfile(accountId: string) {
    const account = await this.prisma.loyaltyAccount.findUnique({
      where: { id: accountId },
      include: {
        property: { select: { name: true, baseCurrency: true, reservationUrl: true } },
      },
    });
    if (!account || account.status !== 'active') throw this.invalidCredentials();
    return {
      propertyName: account.property.name,
      memberCode: account.memberCode,
      name: account.name,
      pointsBalance: account.pointsBalance,
      pointValueMinor: this.pointValueMinor,
      currency: account.property.baseCurrency,
      guestUrl: await issueAppOrderLink(this.prisma, account.propertyId, this.guestUrl),
      reservationHandoffAvailable: isHttpsUrl(account.property.reservationUrl),
    };
  }

  mobileEntries(accountId: string) {
    return this.prisma.loyaltyEntry.findMany({
      where: { accountId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        type: true,
        points: true,
        valueMinor: true,
        reason: true,
        createdAt: true,
      },
    });
  }

  async revokeMobileSession(sessionId: string) {
    await this.prisma.mobileLoyaltySession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async list(propertyId: string) {
    return this.prisma.loyaltyAccount.findMany({
      where: { propertyId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        propertyId: true,
        memberCode: true,
        name: true,
        pointsBalance: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async create(propertyId: string, input: CreateLoyaltyAccount, actor: StaffUserData) {
    const account = await this.prisma.$transaction(async (tx) => {
      const created = await tx.loyaltyAccount.create({
        data: {
          propertyId,
          memberCode: input.memberCode,
          name: input.name,
          pinHash: await hashPassword(input.pin),
          pointsBalance: input.openingPoints,
        },
      });
      if (input.openingPoints > 0)
        await tx.loyaltyEntry.create({
          data: {
            accountId: created.id,
            type: 'opening',
            points: input.openingPoints,
            idempotencyKey: `opening:${created.id}`,
            reason: 'Opening balance',
            actorId: actor.id,
          },
        });
      return created;
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'loyalty.account_created',
      targetType: 'loyalty_account',
      targetId: account.id,
      after: {
        memberCode: account.memberCode,
        name: account.name,
        pointsBalance: account.pointsBalance,
      },
    });
    return this.publicAccount(account);
  }

  async adjust(
    propertyId: string,
    accountId: string,
    input: AdjustLoyaltyPoints,
    actor: StaffUserData,
  ) {
    const account = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.loyaltyAccount.findFirst({
          where: { id: accountId, propertyId },
        });
        if (!existing) throw new NotFoundException('Loyalty account not found');
        const prior = await tx.loyaltyEntry.findUnique({
          where: { accountId_idempotencyKey: { accountId, idempotencyKey: input.idempotencyKey } },
        });
        if (prior) return existing;
        if (existing.pointsBalance + input.points < 0)
          throw new ConflictException('Adjustment would make the points balance negative');
        const updated = await tx.loyaltyAccount.update({
          where: { id: accountId },
          data: { pointsBalance: { increment: input.points } },
        });
        await tx.loyaltyEntry.create({
          data: {
            accountId,
            type: 'adjustment',
            points: input.points,
            idempotencyKey: input.idempotencyKey,
            reason: input.reason,
            actorId: actor.id,
          },
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'loyalty.points_adjusted',
      targetType: 'loyalty_account',
      targetId: accountId,
      after: { points: input.points, pointsBalance: account.pointsBalance },
      reason: input.reason,
    });
    return this.publicAccount(account);
  }

  async balance(propertyId: string, credentials: LoyaltyCredentials) {
    const account = await this.authenticate(this.prisma, propertyId, credentials);
    return {
      memberCode: account.memberCode,
      name: account.name,
      pointsBalance: account.pointsBalance,
      pointValueMinor: this.pointValueMinor,
    };
  }

  async prepareRedemption(
    tx: Prisma.TransactionClient,
    propertyId: string,
    input: LoyaltyRedemption,
    maximumMinor: number,
  ): Promise<PreparedRedemption> {
    const account = await this.authenticate(tx, propertyId, input);
    const valueMinor = input.redeemPoints * this.pointValueMinor;
    if (!Number.isSafeInteger(valueMinor) || valueMinor > maximumMinor) {
      throw new BadRequestException({
        error: {
          code: 'LOYALTY_REDEMPTION_TOO_LARGE',
          message: 'Points value exceeds the order total',
        },
      });
    }
    const reserved = await tx.loyaltyAccount.updateMany({
      where: { id: account.id, status: 'active', pointsBalance: { gte: input.redeemPoints } },
      data: { pointsBalance: { decrement: input.redeemPoints } },
    });
    if (reserved.count !== 1)
      throw new ConflictException({
        error: {
          code: 'LOYALTY_BALANCE_CHANGED',
          message: 'Points balance changed; refresh and retry',
        },
      });
    return { accountId: account.id, points: input.redeemPoints, valueMinor };
  }

  async recordRedemption(
    tx: Prisma.TransactionClient,
    redemption: PreparedRedemption,
    orderId: string,
    currency: string,
  ) {
    await tx.loyaltyEntry.create({
      data: {
        accountId: redemption.accountId,
        orderId,
        type: 'redeem',
        points: -redemption.points,
        valueMinor: redemption.valueMinor,
        idempotencyKey: `redeem:${orderId}`,
        reason: 'Checkout redemption',
      },
    });
    await tx.payment.create({
      data: {
        orderId,
        method: 'loyalty',
        provider: 'internal_loyalty',
        amountMinor: redemption.valueMinor,
        currency,
        status: 'captured',
        paidAt: new Date(),
        capturedAt: new Date(),
        idempotencyKey: `loyalty:${orderId}`,
      },
    });
  }

  async awardOrder(tx: Prisma.TransactionClient, orderId: string) {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, loyaltyAccountId: true, subtotalMinor: true },
    });
    if (!order?.loyaltyAccountId) return 0;
    const points = Math.floor(order.subtotalMinor / this.earnMinorPerPoint);
    if (points < 1) return 0;
    const created = await tx.loyaltyEntry.createMany({
      data: [
        {
          accountId: order.loyaltyAccountId,
          orderId,
          type: 'earn',
          points,
          idempotencyKey: `earn:${orderId}`,
          reason: 'Delivered order',
        },
      ],
      skipDuplicates: true,
    });
    if (created.count === 1)
      await tx.loyaltyAccount.update({
        where: { id: order.loyaltyAccountId },
        data: { pointsBalance: { increment: points } },
      });
    return created.count === 1 ? points : 0;
  }

  async reverseOrderRedemption(
    tx: Prisma.TransactionClient,
    orderId: string,
    reason: string,
    actorId?: string,
  ) {
    const redemption = await tx.loyaltyEntry.findFirst({
      where: { orderId, type: 'redeem' },
    });
    if (!redemption) return 0;
    const idempotencyKey = `reverse:${orderId}`;
    const prior = await tx.loyaltyEntry.findUnique({
      where: {
        accountId_idempotencyKey: { accountId: redemption.accountId, idempotencyKey },
      },
    });
    if (prior) return prior.points;

    const points = -redemption.points;
    await tx.loyaltyEntry.create({
      data: {
        accountId: redemption.accountId,
        orderId,
        type: 'reversal',
        points,
        valueMinor: redemption.valueMinor,
        idempotencyKey,
        reason,
        actorId,
      },
    });
    await tx.loyaltyAccount.update({
      where: { id: redemption.accountId },
      data: { pointsBalance: { increment: points } },
    });
    await tx.payment.updateMany({
      where: { orderId, provider: 'internal_loyalty', status: 'captured' },
      data: { status: 'refunded', refundedAmountMinor: redemption.valueMinor },
    });
    return points;
  }

  private async authenticate(
    client: PrismaClient | Prisma.TransactionClient,
    propertyId: string,
    credentials: LoyaltyCredentials,
  ) {
    const account = await client.loyaltyAccount.findUnique({
      where: { propertyId_memberCode: { propertyId, memberCode: credentials.memberCode } },
    });
    const pinMatches = await verifyPassword(
      credentials.pin,
      account?.pinHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!account || account.status !== 'active' || !pinMatches) {
      throw new UnauthorizedException({
        error: { code: 'LOYALTY_AUTH_FAILED', message: 'Membership code or PIN is invalid' },
      });
    }
    return account;
  }

  private invalidCredentials() {
    return new UnauthorizedException({
      error: {
        code: 'LOYALTY_AUTH_FAILED',
        message: 'Property, membership code, or PIN is invalid',
      },
    });
  }

  private publicAccount<T extends { pinHash: string }>(account: T) {
    const { pinHash: _pin, ...value } = account;
    return value;
  }
}

function isHttpsUrl(value: string | null) {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
