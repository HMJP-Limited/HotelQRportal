import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { WebhookSecretService } from './webhook-secret.service.js';
import { WebhookService } from './webhook.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
let propertyId = '';
let orderId = '';
let subscriptionId = '';
let service: WebhookService;

describe('transactional public webhook outbox', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Webhook Hotel ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Webhook Kitchen' }, type: 'restaurant' },
    });
    const config = new ConfigService({
      privacy: { encryptionKey: Buffer.alloc(32, 4).toString('base64') },
    });
    const vault = new WebhookSecretService(config);
    service = new WebhookService(prisma, vault, new AuditService(prisma));
    const subscription = await prisma.webhookSubscription.create({
      data: {
        propertyId,
        name: 'ERP',
        url: 'https://hooks.example.com/hotelqr',
        secretEncrypted: vault.encrypt(vault.generate()),
        events: ['order.placed', 'order.delivered', 'payment.captured', 'pms.failed'],
      },
    });
    subscriptionId = subscription.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId: outlet.id,
        number: `WH-${marker}`,
        status: 'placed',
        subtotalMinor: 10_000,
        taxMinor: 750,
        serviceChargeMinor: 1_000,
        tipMinor: 500,
        totalMinor: 12_250,
        paymentMethod: 'card',
        currency: 'NGN',
      },
    });
    orderId = order.id;
  });

  it('captures order, payment, and PMS mutations and materializes one delivery each', async () => {
    await prisma.orderEvent.create({
      data: { orderId, fromStatus: null, toStatus: 'placed', actorType: 'guest', revision: 1 },
    });
    await prisma.orderEvent.create({
      data: {
        orderId,
        fromStatus: 'out_for_delivery',
        toStatus: 'delivered',
        actorType: 'runner',
        revision: 2,
      },
    });
    await prisma.orderEvent.create({
      data: {
        orderId,
        fromStatus: 'delivered',
        toStatus: 'delivered',
        actorType: 'guest',
        revision: 3,
        note: 'Tip-only audit revision',
      },
    });
    await prisma.payment.create({
      data: {
        orderId,
        method: 'card',
        provider: 'paystack',
        amountMinor: 12_250,
        currency: 'NGN',
        status: 'captured',
        idempotencyKey: `wh-pay-${marker}`,
      },
    });
    await prisma.pmsPosting.create({
      data: {
        orderId,
        pmsVendor: 'opera',
        amountMinor: 12_250,
        status: 'failed',
        attempts: 1,
        idempotencyKey: `wh-pms-${marker}`,
        lastError: 'provider timeout',
      },
    });

    const events = await prisma.webhookEvent.findMany({
      where: { propertyId },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map(({ type }) => type).sort()).toEqual([
      'order.delivered',
      'order.placed',
      'payment.captured',
      'pms.failed',
    ]);
    expect(events.find(({ type }) => type === 'order.delivered')?.payload).toMatchObject({
      orderId,
      revision: 2,
      tipMinor: 500,
      totalMinor: 12_250,
    });

    await service.materializeDeliveries();
    await expect(prisma.webhookDelivery.count({ where: { subscriptionId } })).resolves.toBe(4);
    await service.materializeDeliveries();
    await expect(prisma.webhookDelivery.count({ where: { subscriptionId } })).resolves.toBe(4);
  });

  afterAll(async () => {
    if (orderId) {
      await prisma.payment.deleteMany({ where: { orderId } });
      await prisma.pmsPosting.deleteMany({ where: { orderId } });
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
    }
    if (propertyId) await prisma.outlet.deleteMany({ where: { propertyId } });
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
