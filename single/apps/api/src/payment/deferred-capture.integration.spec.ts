import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PaymentService } from './payment.service.js';
import type { PaymentIntentInput, ProviderWebhookEvent, PspAdapter } from './psp.adapters.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const amounts = new Map<string, number>();
let captured = false;
const captureProvider = vi.fn();
const fakeStripe: PspAdapter = {
  provider: 'stripe',
  async createIntent(input: PaymentIntentInput) {
    const providerRef = `cs_${input.reference}`;
    amounts.set(providerRef, input.amountMinor);
    return {
      providerRef,
      clientSecret: null,
      checkoutUrl: `https://checkout.integration.invalid/${providerRef}`,
    };
  },
  async verifyPayment(providerRef: string) {
    return {
      providerRef,
      providerTransactionId: `pi_${providerRef}`,
      status: captured ? 'captured' : 'authorised',
      amountMinor: amounts.get(providerRef)!,
      currency: 'NGN',
    };
  },
  async capture(providerRef: string, providerTransactionId: string | null, amountMinor: number) {
    captureProvider(providerRef, providerTransactionId, amountMinor);
    captured = true;
    return {
      providerRef,
      providerTransactionId,
      status: 'captured',
      amountMinor,
      currency: 'NGN',
    };
  },
  async voidAuthorization() {},
  async refund() {
    return { status: 'pending', providerRefundId: null };
  },
  verifyWebhook(_raw: Buffer, signature: string) {
    return signature === 'valid';
  },
  parseWebhook(body: unknown): ProviderWebhookEvent {
    const event = body as { id: string; providerRef: string };
    return {
      eventId: event.id,
      providerRef: event.providerRef,
      providerTransactionId: `pi_${event.providerRef}`,
      status: 'authorised',
    };
  },
};
const service = new PaymentService(
  prisma,
  new ConfigService({ nodeEnv: 'test', hotel: { guestOrigin: 'https://guest.invalid' } }),
  fakeStripe,
);

let propertyId = '';
let outletId = '';
let guestSessionId = '';
let orderId = '';

describe('FR-PA-003 deferred PSP capture', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: { name: `Deferred Capture ${marker}`, timeZone: 'UTC', baseCurrency: 'NGN' },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: {
        propertyId,
        nameI18n: { en: 'Manual capture kitchen' },
        type: 'restaurant',
        daypartConfig: [],
      },
    });
    outletId = outlet.id;
    const guest = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `deferred-${marker}`,
        signedTokenHash: `deferred-${marker}`,
        deviceLanguage: 'en',
      },
    });
    guestSessionId = guest.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        guestSessionId,
        number: `DC-${marker}`,
        status: 'cart_pending',
        subtotalMinor: 50_000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 50_000,
        currency: 'NGN',
        paymentMethod: 'card',
      },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    await prisma.idempotencyRecord.deleteMany({ where: { resourceId: { in: [orderId] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { scope: { contains: orderId } } });
    await prisma.payment.deleteMany({ where: { orderId } });
    await prisma.orderEvent.deleteMany({ where: { orderId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.guestSession.deleteMany({ where: { id: guestSessionId } });
    await prisma.outlet.deleteMany({ where: { id: outletId } });
    await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });

  it('authorises on placement, promotes the order, and captures once after delivery', async () => {
    const intent = await service.createIntent(
      { orderId, email: 'guest@example.invalid' },
      guestSessionId,
      `intent-${marker}`,
    );
    const event = { id: `evt-${marker}`, providerRef: intent.providerRef };
    await service.handleWebhook(Buffer.from(JSON.stringify(event)), event, 'valid', 'stripe');

    const authorised = await prisma.payment.findUniqueOrThrow({ where: { id: intent.paymentId } });
    expect(authorised.status).toBe('authorised');
    expect(authorised.authorisedAt).not.toBeNull();
    expect(authorised.capturedAt).toBeNull();
    await expect(prisma.order.findUniqueOrThrow({ where: { id: orderId } })).resolves.toMatchObject(
      {
        status: 'placed',
      },
    );

    await prisma.order.update({ where: { id: orderId }, data: { status: 'delivered' } });
    await service.captureAuthorisedForOrder(orderId, 'delivered');
    await service.captureAuthorisedForOrder(orderId, 'tip_after_delivery');

    expect(captureProvider).toHaveBeenCalledOnce();
    expect(captureProvider).toHaveBeenCalledWith(
      intent.providerRef,
      `pi_${intent.providerRef}`,
      50_000,
    );
    await expect(
      prisma.payment.findUniqueOrThrow({ where: { id: intent.paymentId } }),
    ).resolves.toMatchObject({
      status: 'captured',
      capturedAt: expect.any(Date),
    });
  });
});
