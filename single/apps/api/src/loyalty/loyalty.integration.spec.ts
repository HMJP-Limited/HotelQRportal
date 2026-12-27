import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { LoyaltyService } from './loyalty.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8).toUpperCase();
const actor: StaffUserData = {
  id: `loyalty-admin-${marker}`,
  email: `loyalty-${marker}@example.invalid`,
  name: 'Loyalty integration admin',
  propertyId: null,
  roles: [],
};
let propertyId = '';
let outletId = '';
let orderId = '';
let accountId = '';
let mobileAccountId = '';
let loyalty: LoyaltyService;

describe('v2 loyalty ledger', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: {
        name: `Loyalty Hotel ${marker}`,
        mobileCode: `HOTEL-${marker}`,
        baseCurrency: 'NGN',
      },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Loyalty outlet' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    loyalty = new LoyaltyService(
      prisma,
      new ConfigService({
        loyalty: { pointValueMinor: 100, earnMinorPerPoint: 10_000, mobileSessionDays: 30 },
        hotel: { guestOrigin: 'https://guest.example.invalid' },
      }),
      new AuditService(prisma),
    );
  });

  it('issues revocable mobile sessions without returning a PIN or its hash', async () => {
    const mobileAccount = await loyalty.create(
      propertyId,
      {
        memberCode: `MOB-${marker}`,
        name: 'Mobile Guest',
        pin: '246810',
        openingPoints: 250,
      },
      actor,
    );
    mobileAccountId = mobileAccount.id;
    const session = await loyalty.createMobileSession({
      propertyCode: `HOTEL-${marker}`,
      memberCode: `MOB-${marker}`,
      pin: '246810',
    });
    expect(session.accessToken).toMatch(/^mls_/);
    expect(session).not.toHaveProperty('pin');
    expect(session.profile).toMatchObject({
      propertyName: `Loyalty Hotel ${marker}`,
      pointsBalance: 250,
      guestUrl: expect.stringMatching(
        /^https:\/\/guest\.example\.invalid\/app-order\/[A-Za-z0-9_-]{43}$/,
      ),
    });
    await expect(loyalty.mobileEntries(mobileAccountId)).resolves.toHaveLength(1);

    const stored = await prisma.mobileLoyaltySession.findFirstOrThrow({
      where: { accountId: mobileAccountId },
    });
    expect(stored.tokenHash).not.toContain(session.accessToken);
    await loyalty.revokeMobileSession(stored.id);
    await expect(
      prisma.mobileLoyaltySession.findUniqueOrThrow({ where: { id: stored.id } }),
    ).resolves.toMatchObject({ revokedAt: expect.any(Date) });
  });

  it('protects the PIN and keeps redemption, award, and adjustment idempotent', async () => {
    const account = await loyalty.create(
      propertyId,
      {
        memberCode: `MEM-${marker}`,
        name: 'Ada Guest',
        pin: '682451',
        openingPoints: 1_000,
      },
      actor,
    );
    accountId = account.id;
    expect(account).not.toHaveProperty('pinHash');

    await expect(
      loyalty.balance(propertyId, { memberCode: `MEM-${marker}`, pin: 'wrong-pin' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      loyalty.balance(propertyId, { memberCode: `MEM-${marker}`, pin: '682451' }),
    ).resolves.toMatchObject({ pointsBalance: 1_000, pointValueMinor: 100 });

    await prisma.$transaction(async (tx) => {
      const redemption = await loyalty.prepareRedemption(
        tx,
        propertyId,
        { memberCode: `MEM-${marker}`, pin: '682451', redeemPoints: 500 },
        50_000,
      );
      const order = await tx.order.create({
        data: {
          propertyId,
          outletId,
          loyaltyAccountId: redemption.accountId,
          number: `LY-${marker}`,
          status: 'delivered',
          subtotalMinor: 25_000,
          taxMinor: 0,
          serviceChargeMinor: 25_000,
          totalMinor: 50_000,
          paymentMethod: 'card',
          currency: 'NGN',
        },
      });
      orderId = order.id;
      await loyalty.recordRedemption(tx, redemption, order.id, order.currency);
    });

    await prisma.$transaction((tx) => loyalty.awardOrder(tx, orderId));
    await prisma.$transaction((tx) => loyalty.awardOrder(tx, orderId));
    await loyalty.adjust(
      propertyId,
      accountId,
      { points: 10, reason: 'Service recovery credit', idempotencyKey: `credit-${marker}` },
      actor,
    );
    await loyalty.adjust(
      propertyId,
      accountId,
      { points: 10, reason: 'Service recovery credit', idempotencyKey: `credit-${marker}` },
      actor,
    );

    const stored = await prisma.loyaltyAccount.findUniqueOrThrow({ where: { id: accountId } });
    expect(stored.pointsBalance).toBe(512);
    await expect(prisma.loyaltyEntry.count({ where: { accountId, type: 'earn' } })).resolves.toBe(
      1,
    );
    await expect(
      prisma.loyaltyEntry.count({ where: { accountId, type: 'adjustment' } }),
    ).resolves.toBe(1);
    await expect(
      prisma.payment.findFirst({ where: { orderId, provider: 'internal_loyalty' } }),
    ).resolves.toMatchObject({ amountMinor: 50_000, status: 'captured' });

    await prisma.$transaction((tx) =>
      loyalty.reverseOrderRedemption(tx, orderId, 'Guest cancelled', actor.id),
    );
    await prisma.$transaction((tx) =>
      loyalty.reverseOrderRedemption(tx, orderId, 'Guest cancelled', actor.id),
    );
    await expect(
      prisma.loyaltyAccount.findUniqueOrThrow({ where: { id: accountId } }),
    ).resolves.toMatchObject({ pointsBalance: 1_012 });
    await expect(
      prisma.loyaltyEntry.count({ where: { accountId, type: 'reversal' } }),
    ).resolves.toBe(1);
    await expect(
      prisma.payment.findFirst({ where: { orderId, provider: 'internal_loyalty' } }),
    ).resolves.toMatchObject({ status: 'refunded', refundedAmountMinor: 50_000 });
  });

  afterAll(async () => {
    if (mobileAccountId)
      await prisma.mobileLoyaltySession.deleteMany({ where: { accountId: mobileAccountId } });
    if (mobileAccountId)
      await prisma.loyaltyEntry.deleteMany({ where: { accountId: mobileAccountId } });
    if (mobileAccountId) await prisma.loyaltyAccount.deleteMany({ where: { id: mobileAccountId } });
    if (accountId) await prisma.mobileLoyaltySession.deleteMany({ where: { accountId } });
    if (accountId) await prisma.loyaltyEntry.deleteMany({ where: { accountId } });
    if (orderId) {
      await prisma.payment.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
    }
    if (accountId) await prisma.loyaltyAccount.deleteMany({ where: { id: accountId } });
    if (propertyId) {
      await prisma.outlet.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    await prisma.$disconnect();
  });
});
