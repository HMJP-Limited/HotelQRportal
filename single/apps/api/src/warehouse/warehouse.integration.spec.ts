import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { WarehouseService } from './warehouse.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const actor: StaffUserData = {
  id: `warehouse-admin-${marker}`,
  email: `warehouse-${marker}@example.invalid`,
  name: 'Warehouse admin',
  propertyId: null,
  roles: [],
};
const warehouse = new WarehouseService(prisma, new AuditService(prisma));
let propertyId = '';
let outletId = '';
let sessionId = '';
let orderId = '';
let accountId = '';

describe('v2 privacy-safe warehouse export', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `BI Hotel ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'BI outlet' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `bi-${marker}`,
        signedTokenHash: `bi-${marker}`,
        notifyPhoneEnc: 'must-never-export',
      },
    });
    sessionId = session.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        guestSessionId: sessionId,
        number: `BI-${marker}`,
        status: 'accepted',
        subtotalMinor: 10_000,
        taxMinor: 700,
        serviceChargeMinor: 1_000,
        totalMinor: 11_000,
        paymentMethod: 'card',
        buyerName: 'Must Never Export Ltd',
        buyerTin: 'PII-TIN',
      },
    });
    orderId = order.id;
    const eventAt = new Date();
    await prisma.orderEvent.createMany({
      data: [
        {
          orderId,
          fromStatus: null,
          toStatus: 'placed',
          actorType: 'guest',
          revision: 1,
          createdAt: eventAt,
        },
        {
          orderId,
          fromStatus: 'placed',
          toStatus: 'accepted',
          actorType: 'kitchen',
          actorId: 'private-staff-id',
          note: 'private operational note',
          revision: 2,
          createdAt: new Date(eventAt.getTime() + 1),
        },
      ],
    });
    await prisma.payment.create({
      data: {
        orderId,
        method: 'card',
        provider: 'paystack',
        providerRef: `private-provider-ref-${marker}`,
        providerTransactionId: `private-transaction-${marker}`,
        amountMinor: 11_000,
        currency: 'NGN',
        status: 'captured',
        idempotencyKey: `bi-payment-${marker}`,
      },
    });
    await prisma.serviceRequest.create({
      data: {
        propertyId,
        outletId,
        guestSessionId: sessionId,
        type: 'concierge',
        status: 'open',
        locationLabel: 'Room 999',
        details: 'Private guest travel details',
      },
    });
    const account = await prisma.loyaltyAccount.create({
      data: {
        propertyId,
        memberCode: `PRIVATE-${marker}`,
        name: 'Private Member Name',
        pinHash: 'private-pin-hash',
      },
    });
    accountId = account.id;
    await prisma.loyaltyEntry.create({
      data: {
        accountId,
        orderId,
        type: 'earn',
        points: 10,
        idempotencyKey: `private-idempotency-${marker}`,
        reason: 'Private adjustment reason',
        actorId: 'private-actor',
      },
    });
  });

  it('paginates immutable order changes with an opaque cursor', async () => {
    const first = await warehouse.export(propertyId, { dataset: 'order_events', limit: 1 }, actor);
    expect(first.records).toHaveLength(1);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await warehouse.export(
      propertyId,
      { dataset: 'order_events', limit: 1, cursor: first.nextCursor! },
      actor,
    );
    expect(second.records).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([first.records[0]!.revision, second.records[0]!.revision]).toEqual([1, 2]);
    await expect(
      warehouse.export(
        propertyId,
        { dataset: 'order_events', limit: 10, cursor: 'invalid' },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exports operational facts without direct guest, room, credential, or provider identifiers', async () => {
    for (const dataset of ['payments', 'service_requests', 'loyalty_entries'] as const) {
      const result = await warehouse.export(propertyId, { dataset, limit: 100 }, actor);
      expect(result.records).toHaveLength(1);
      const serialized = JSON.stringify(result.records[0]);
      for (const forbidden of [
        'guestSessionId',
        'Room 999',
        'Private guest',
        'PRIVATE-',
        'Private Member',
        'private-pin',
        'private-provider',
        'private-transaction',
        'private-idempotency',
        'private-actor',
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    }
  });

  afterAll(async () => {
    if (accountId) await prisma.loyaltyEntry.deleteMany({ where: { accountId } });
    if (accountId) await prisma.loyaltyAccount.deleteMany({ where: { id: accountId } });
    if (orderId) {
      await prisma.payment.deleteMany({ where: { orderId } });
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
    }
    if (sessionId) await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    if (propertyId) {
      await prisma.auditLog.deleteMany({ where: { propertyId } });
      await prisma.outlet.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    await prisma.$disconnect();
  });
});
