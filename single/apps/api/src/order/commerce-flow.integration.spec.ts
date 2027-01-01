import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { PlaceOrderInput } from '@hotelqr/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { PhoneRetentionService } from '../privacy/phone-retention.service.js';
import { PaymentService } from '../payment/payment.service.js';
import type {
  PaymentIntentInput,
  ProviderWebhookEvent,
  PspAdapter,
} from '../payment/psp.adapters.js';
import { MenuService } from '../menu/menu.service.js';
import { SessionService } from '../session/session.service.js';
import { PmsService } from '../pms/pms.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { FirsService } from '../firs/firs.service.js';
import { StaffService } from '../staff/staff.service.js';
import { OrderService } from './order.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const config = new ConfigService({
  nodeEnv: 'test',
  hotel: {
    vatRate: 0.075,
    serviceChargeRate: 0.1,
    guestLanguages: ['en', 'pcm'],
  },
  privacy: {
    encryptionKey: Buffer.alloc(32, 9).toString('base64'),
    encryptionKeyId: 'integration-v1',
  },
  guestPhoneRetentionDays: 30,
  orderCancelGraceMinutes: 5,
});

const pricing = new PricingService(config);
const cartService = new CartService(prisma, pricing);
const encryption = new PhoneEncryptionService(config);
const consentService = new ConsentService(prisma, encryption, config);
const retentionService = new PhoneRetentionService(prisma);
const auditService = new AuditService(prisma);
const roomChargeService = new RoomChargeService(prisma, encryption, auditService);
const pmsService = new PmsService(prisma, config);
const firsService = new FirsService(prisma, config, auditService);
const orderService = new OrderService(
  prisma,
  pricing,
  cartService,
  consentService,
  roomChargeService,
  pmsService,
  firsService,
  config,
);
const sessionService = new SessionService(prisma, config);
const providerAmounts = new Map<string, number>();
const fakePsp: PspAdapter = {
  provider: 'paystack',
  async createIntent(input: PaymentIntentInput) {
    providerAmounts.set(input.reference, input.amountMinor);
    return {
      providerRef: input.reference,
      clientSecret: `access-${input.reference}`,
      checkoutUrl: `https://checkout.integration.invalid/${input.reference}`,
    };
  },
  async verifyPayment(providerRef: string) {
    return {
      providerRef,
      providerTransactionId: `txn-${providerRef}`,
      status: 'captured',
      amountMinor: providerAmounts.get(providerRef)!,
      currency: 'NGN',
    } as const;
  },
  async refund() {
    return { status: 'pending', providerRefundId: 'refund-integration' } as const;
  },
  async capture(providerRef: string) {
    return {
      providerRef,
      providerTransactionId: `txn-${providerRef}`,
      status: 'captured',
      amountMinor: providerAmounts.get(providerRef)!,
      currency: 'NGN',
    } as const;
  },
  async voidAuthorization() {},
  verifyWebhook(_rawBody: Buffer, signature: string) {
    return signature === 'valid-integration-signature';
  },
  parseWebhook(body: unknown): ProviderWebhookEvent {
    const event = body as { id: string; reference: string; status?: 'captured' | 'failed' };
    return {
      eventId: event.id,
      providerRef: event.reference,
      providerTransactionId: `txn-${event.reference}`,
      status: event.status ?? 'captured',
    };
  },
};
const paymentService = new PaymentService(prisma, config, fakePsp);

let propertyId: string;
let outletId: string;
let menuItemId: string;
let outletMenuItemId: string;
let substituteMenuItemId: string;
let substituteOutletMenuItemId: string;
let modifierGroupId: string;
let modifierOptionId: string;
let guestSessionId: string;
let cartId: string;
let cartItemId: string;
let orderId: string;
let paymentId: string;

const selectedModifiers = () => [{ groupId: modifierGroupId, optionId: modifierOptionId, qty: 1 }];

describe('M-2 allergen-safe cart → idempotent order → append-only ledger', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: {
        name: `M2 Integration Hotel ${marker}`,
        timeZone: 'Africa/Lagos',
        baseCurrency: 'NGN',
        taxConfig: { vatRate: '0.075' },
        serviceChargePolicy: { rate: '0.10' },
      },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: {
        propertyId,
        nameI18n: { en: 'Commerce Test Kitchen' },
        type: 'restaurant',
        daypartConfig: [{ daypart: 'all_day', start: '00:00', end: '00:00' }],
        minOrderAmount: 1_000_000,
        maxOrderAmount: 2_000_000,
      },
    });
    outletId = outlet.id;
    const item = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `SAFE-CART-${marker}`,
        imageUrl: 'https://photos.integration.invalid/groundnut-stew.jpg',
        baseNameI18n: { en: 'Groundnut stew' },
        baseDescI18n: { en: 'Integration fixture' },
        allergenTags: ['peanuts'],
        dietaryTags: [],
        translations: {
          create: {
            language: 'en',
            name: 'Reviewed groundnut stew',
            description: 'Reviewed integration fixture',
            status: 'approved',
            reviewedBy: 'integration-reviewer',
            reviewedAt: new Date(),
          },
        },
        modifierGroups: {
          create: {
            nameI18n: { en: 'Cream' },
            type: 'single',
            min: 1,
            max: 1,
            options: {
              create: {
                nameI18n: { en: 'Dairy cream' },
                priceDeltaMinor: 100_000,
                allergenTags: ['milk'],
              },
            },
          },
        },
      },
      include: { modifierGroups: { include: { options: true } } },
    });
    menuItemId = item.id;
    modifierGroupId = item.modifierGroups[0]!.id;
    modifierOptionId = item.modifierGroups[0]!.options[0]!.id;
    const binding = await prisma.outletMenuItem.create({
      data: {
        outletId,
        menuItemId,
        priceMinor: 1_200_000,
        currency: 'NGN',
        availabilityWindows: ['all_day'],
      },
    });
    outletMenuItemId = binding.id;
    const substitute = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `SUBSTITUTE-${marker}`,
        baseNameI18n: { en: 'Replacement stew' },
        baseDescI18n: { en: 'Runner replacement fixture' },
        allergenTags: [],
        dietaryTags: [],
      },
    });
    substituteMenuItemId = substitute.id;
    const substituteBinding = await prisma.outletMenuItem.create({
      data: {
        outletId,
        menuItemId: substitute.id,
        priceMinor: 900_000,
        currency: 'NGN',
        availabilityWindows: ['all_day'],
      },
    });
    substituteOutletMenuItemId = substituteBinding.id;
    const guest = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `integration-${marker}`,
        signedTokenHash: `integration-${marker}`,
        deviceLanguage: 'en',
      },
    });
    guestSessionId = guest.id;
    await sessionService.updatePreferences(guestSessionId, {
      allergenExclusions: ['peanuts', 'milk'],
      dietaryRequirements: [],
    });
  });

  it('FR-CO-001/002 hard-stops item and modifier allergens until each is acknowledged', async () => {
    const body = await exceptionBody(() =>
      cartService.addItem(guestSessionId, outletId, {
        outletMenuItemId,
        quantity: 1,
        selectedModifiers: selectedModifiers(),
        notes: 'No garnish',
        allergenAcknowledgements: [],
      }),
    );
    expect(body).toMatchObject({
      error: {
        code: 'ALLERGEN_ACK_REQUIRED',
        details: { conflicts: ['milk', 'peanuts'] },
      },
    });

    const cart = await cartService.addItem(guestSessionId, outletId, {
      outletMenuItemId,
      quantity: 1,
      selectedModifiers: selectedModifiers(),
      notes: 'No garnish',
      allergenAcknowledgements: ['milk', 'peanuts'],
    });
    cartId = cart.cartId;
    cartItemId = cart.items[0]!.id;
    expect(cart).toMatchObject({
      currency: 'NGN',
      items: [
        {
          imageUrl: 'https://photos.integration.invalid/groundnut-stew.jpg',
          unitPriceMinor: '1300000',
          linePriceMinor: '1300000',
          allergenConflictWarnings: ['milk', 'peanuts'],
        },
      ],
      totals: {
        itemsSubtotal: '1300000',
        ofWhichVat: '90698',
        serviceCharge: '120930',
        gratuity: null,
        total: '1420930',
      },
    });
    await expect(cartService.validateCart(guestSessionId)).resolves.toMatchObject({ valid: true });
  });

  it('FR-CO-005 requires a separate checkout acknowledgement for every conflicting line', async () => {
    const input = placeInput([]);
    const body = await exceptionBody(() =>
      orderService.placeOrder(guestSessionId, input, `missing-ack-${marker}`),
    );
    expect(body).toMatchObject({
      error: {
        code: 'ALLERGEN_ACK_REQUIRED',
        details: { itemId: cartItemId, conflicts: ['milk', 'peanuts'] },
      },
    });
  });

  it('FR-PA-004/OL-001/003/006 creates one payment-gated snapshot at revision one', async () => {
    const input = placeInput([cartItemId]);
    const key = `place-${marker}`;
    const first = await orderService.placeOrder(guestSessionId, input, key);
    const replay = await orderService.placeOrder(guestSessionId, input, key);
    orderId = first.order.id;

    expect(replay.order.id).toBe(orderId);
    expect(first.order).toMatchObject({
      status: 'cart_pending',
      revision: 1,
      currency: 'NGN',
      totalsMinor: {
        itemsSubtotal: '1300000',
        ofWhichVat: '90698',
        serviceCharge: '120930',
        gratuity: null,
        total: '1420930',
      },
    });
    expect(first.order.items[0]).toMatchObject({
      imageUrl: 'https://photos.integration.invalid/groundnut-stew.jpg',
      notes: 'No garnish',
    });
    await prisma.menuItem.update({
      where: { id: menuItemId },
      data: { imageUrl: 'https://photos.integration.invalid/new-stew.jpg' },
    });
    const historical = await orderService.getOrder(orderId, guestSessionId);
    expect(historical.order.items[0]?.imageUrl).toBe(
      'https://photos.integration.invalid/groundnut-stew.jpg',
    );
    const [storedCart, storedOrder, events] = await Promise.all([
      prisma.cart.findUniqueOrThrow({ where: { id: cartId } }),
      prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } }),
      prisma.orderEvent.findMany({ where: { orderId } }),
    ]);
    expect(storedCart.status).toBe('placed');
    expect(storedOrder.items).toHaveLength(1);
    expect(storedOrder.items[0]!.menuItemSnapshot).toMatchObject({
      name: 'Reviewed groundnut stew',
      costCurrency: 'NGN',
      imageUrl: 'https://photos.integration.invalid/groundnut-stew.jpg',
      notes: 'No garnish',
      price: 1_300_000,
      allergenAcknowledgements: ['milk', 'peanuts'],
    });
    expect(events).toMatchObject([{ fromStatus: null, toStatus: 'cart_pending', revision: 1 }]);
    await expect(
      exceptionBody(() => orderService.getReceipt(orderId, guestSessionId)),
    ).resolves.toMatchObject({
      error: { code: 'PAYMENT_PENDING' },
    });

    const mismatch = await exceptionBody(() =>
      orderService.placeOrder(guestSessionId, { ...input, paymentMethod: 'cash_on_delivery' }, key),
    );
    expect(mismatch).toMatchObject({ error: { code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' } });
  });

  it('FR-PA-002/004/005/007 verifies split captures and promotes only at full payment', async () => {
    const request = {
      orderId,
      email: 'guest-payment@integration.invalid',
      channels: ['card', 'ussd', 'bank_transfer'] as const,
      amountMinor: 600_000,
    };
    const key = `payment-${marker}`;
    const first = await paymentService.createIntent(
      { ...request, channels: [...request.channels] },
      guestSessionId,
      key,
    );
    const replay = await paymentService.createIntent(
      { ...request, channels: [...request.channels] },
      guestSessionId,
      key,
    );
    paymentId = first.paymentId;
    expect(replay).toEqual(first);
    expect(first).toMatchObject({
      provider: 'paystack',
      status: 'pending',
      amountMinor: '600000',
      currency: 'NGN',
    });
    const mismatch = await exceptionBody(() =>
      paymentService.createIntent(
        { ...request, email: 'changed@integration.invalid', channels: [...request.channels] },
        guestSessionId,
        key,
      ),
    );
    expect(mismatch).toMatchObject({ error: { code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' } });

    const event = { id: `event-${marker}`, reference: first.providerRef };
    const raw = Buffer.from(JSON.stringify(event));
    await expect(
      paymentService.handleWebhook(raw, event, 'valid-integration-signature'),
    ).resolves.toEqual({ received: true });
    await expect(
      paymentService.handleWebhook(raw, event, 'valid-integration-signature'),
    ).resolves.toEqual({ received: true, duplicate: true });
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment).toMatchObject({
      status: 'captured',
      amountMinor: 600_000,
      providerTransactionId: `txn-${first.providerRef}`,
    });
    await expect(prisma.order.findUniqueOrThrow({ where: { id: orderId } })).resolves.toMatchObject(
      {
        status: 'cart_pending',
        revision: 1,
      },
    );
    await expect(
      exceptionBody(() =>
        paymentService.createIntent(
          { ...request, amountMinor: 900_000, channels: [...request.channels] },
          guestSessionId,
          `payment-over-${marker}`,
        ),
      ),
    ).resolves.toMatchObject({ error: { code: 'PAYMENT_AMOUNT_EXCEEDS_BALANCE' } });

    const finalPart = await paymentService.createIntent(
      { ...request, amountMinor: 820_930, channels: [...request.channels] },
      guestSessionId,
      `payment-final-${marker}`,
    );
    expect(finalPart.amountMinor).toBe('820930');
    const finalEvent = { id: `event-final-${marker}`, reference: finalPart.providerRef };
    await paymentService.handleWebhook(
      Buffer.from(JSON.stringify(finalEvent)),
      finalEvent,
      'valid-integration-signature',
    );
    const [promotedOrder, events] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
      prisma.orderEvent.findMany({ where: { orderId }, orderBy: { revision: 'asc' } }),
    ]);
    expect(promotedOrder).toMatchObject({ status: 'placed', revision: 2 });
    expect(events).toMatchObject([
      { fromStatus: null, toStatus: 'cart_pending', revision: 1 },
      { fromStatus: 'cart_pending', toStatus: 'placed', revision: 2 },
    ]);
    const splitLedger = await prisma.payment.findMany({ where: { orderId } });
    expect(
      splitLedger
        .filter(({ status }) => status === 'captured')
        .map(({ amountMinor }) => amountMinor)
        .sort((a, b) => a - b),
    ).toEqual([600_000, 820_930]);
    await expect(orderService.getReceipt(orderId, guestSessionId)).resolves.toMatchObject({
      order: { id: orderId },
      firs: null,
      status: 'placed',
    });
    const receiptPdf = await orderService.getReceiptPdf(orderId, guestSessionId);
    expect(receiptPdf.fileName).toMatch(/^receipt-.+\.pdf$/);
    expect(Buffer.from(receiptPdf.bytes).subarray(0, 5).toString()).toBe('%PDF-');
    const staleFailure = {
      id: `late-failure-${marker}`,
      reference: first.providerRef,
      status: 'failed' as const,
    };
    await paymentService.handleWebhook(
      Buffer.from(JSON.stringify(staleFailure)),
      staleFailure,
      'valid-integration-signature',
    );
    await expect(
      prisma.payment.findUniqueOrThrow({ where: { id: paymentId } }),
    ).resolves.toMatchObject({
      status: 'captured',
    });
    expect(JSON.stringify(payment)).not.toContain('guest-payment@integration.invalid');
  });

  it('FR-GS-007..009 encrypts purpose-bound phone data and preserves consent history', async () => {
    const session = await prisma.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } });
    expect(session.notifyPhoneEnc).toMatch(/^enc:v1:integration-v1:/);
    expect(session.notifyPhoneEnc).not.toContain('+2348012345678');
    expect(encryption.decrypt(session.notifyPhoneEnc!)).toBe('+2348012345678');
    expect(await consentService.getConsentState(guestSessionId)).toMatchObject([
      { scope: 'sms', granted: true, version: 'checkout-v1' },
    ]);
  });

  it('FR-OL-001/002 serializes competing transitions and appends one event per revision', async () => {
    const attempts = await Promise.allSettled([
      orderService.transitionStatus(orderId, 'accepted', 'staff', 'staff-a'),
      orderService.transitionStatus(orderId, 'accepted', 'staff', 'staff-b'),
    ]);
    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const events = await prisma.orderEvent.findMany({
      where: { orderId },
      orderBy: { revision: 'asc' },
    });
    expect(order).toMatchObject({ status: 'accepted', revision: 3 });
    expect(events.map((event) => event.revision)).toEqual([1, 2, 3]);
    expect(events[2]).toMatchObject({ fromStatus: 'placed', toStatus: 'accepted' });
    await expect(
      exceptionBody(() =>
        orderService.reviewOrder(orderId, guestSessionId, { rating: 5, feedback: null }),
      ),
    ).resolves.toMatchObject({ error: { code: 'REVIEW_NOT_READY' } });
  });

  it('FR-PA-006 allows an idempotent tip only after delivery', async () => {
    const beforeDelivery = await exceptionBody(() =>
      orderService.addTip(orderId, 20_000, guestSessionId, `tip-early-${marker}`),
    );
    expect(beforeDelivery).toMatchObject({ error: { code: 'NOT_DELIVERED' } });

    for (const status of ['preparing', 'ready', 'out_for_delivery', 'delivered']) {
      await orderService.transitionStatus(orderId, status, 'staff', 'staff-a');
    }
    const key = `tip-${marker}`;
    const first = await orderService.addTip(orderId, 20_000, guestSessionId, key);
    const replay = await orderService.addTip(orderId, 20_000, guestSessionId, key);
    expect(first.order.totalsMinor).toMatchObject({ gratuity: '20000', total: '1440930' });
    expect(replay.order.totalsMinor).toEqual(first.order.totalsMinor);
    const mismatch = await exceptionBody(() =>
      orderService.addTip(orderId, 30_000, guestSessionId, key),
    );
    expect(mismatch).toMatchObject({ error: { code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' } });
  });

  it('FR-PA-002 collects only the post-delivery tip balance and idempotently starts refund', async () => {
    const tipIntent = await paymentService.createIntent(
      { orderId, email: 'tip-payment@integration.invalid', channels: ['card'] },
      guestSessionId,
      `tip-payment-${marker}`,
    );
    expect(tipIntent.amountMinor).toBe('20000');
    const event = { id: `tip-event-${marker}`, reference: tipIntent.providerRef };
    await paymentService.handleWebhook(
      Buffer.from(JSON.stringify(event)),
      event,
      'valid-integration-signature',
    );

    const key = `refund-${marker}`;
    const first = await paymentService.refund(paymentId, 10_000, key);
    const replay = await paymentService.refund(paymentId, 10_000, key);
    expect(first).toMatchObject({ status: 'refund_pending', refundedAmountMinor: 10_000 });
    expect(replay).toMatchObject({ status: 'refund_pending', refundedAmountMinor: 10_000 });
    const mismatch = await exceptionBody(() => paymentService.refund(paymentId, 20_000, key));
    expect(mismatch).toMatchObject({ error: { code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' } });
  });

  it('V1 guest feedback is owned, delivery-gated, and safely updateable', async () => {
    const first = await orderService.reviewOrder(orderId, guestSessionId, {
      rating: 4,
      feedback: 'Fast delivery',
    });
    const updated = await orderService.reviewOrder(orderId, guestSessionId, {
      rating: 5,
      feedback: 'Excellent on a second thought',
    });
    expect(updated).toMatchObject({
      id: first.id,
      orderId,
      rating: 5,
      feedback: 'Excellent on a second thought',
    });
    await expect(
      exceptionBody(() =>
        orderService.reviewOrder(orderId, randomUUID(), { rating: 1, feedback: null }),
      ),
    ).resolves.toMatchObject({ error: { code: 'ORDER_NOT_FOUND' } });
    await expect(prisma.orderReview.count({ where: { orderId } })).resolves.toBe(1);
  });

  it('V1 repeat-order rebuilds from the immutable snapshot using current safety rules', async () => {
    const session = {
      id: guestSessionId,
      propertyId,
      outletId,
      roomId: null,
      tableId: null,
      deviceLanguage: 'en',
    };
    await expect(
      exceptionBody(() => orderService.repeatOrder(orderId, session)),
    ).resolves.toMatchObject({ error: { code: 'ALLERGEN_ACK_REQUIRED' } });
    await expect(
      prisma.cartItem.count({ where: { cart: { guestSessionId, status: 'open' } } }),
    ).resolves.toBe(0);

    await sessionService.updatePreferences(guestSessionId, {
      allergenExclusions: [],
      dietaryRequirements: [],
    });
    const repeated = await orderService.repeatOrder(orderId, session);
    expect(repeated.items).toMatchObject([
      {
        outletMenuItemId,
        quantity: 1,
        selectedModifiers: selectedModifiers(),
        notes: 'No garnish',
      },
    ]);
  });

  it('V1 scheduled orders persist fulfilment/release times and stay off KDS until release', async () => {
    const openCart = await cartService.getOrCreateCart(guestSessionId, outletId);
    const scheduledFor = new Date(Date.now() + 60 * 60_000);
    const placed = await orderService.placeOrder(
      guestSessionId,
      {
        ...placeInput([]),
        cartId: openCart.cartId,
        paymentMethod: 'cash_on_delivery',
        scheduledFor: scheduledFor.toISOString(),
        notify: null,
      },
      `scheduled-${marker}`,
    );
    expect(placed.order.scheduledFor).toBe(scheduledFor.toISOString());
    const [scheduled, outlet] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: placed.order.id } }),
      prisma.outlet.findUniqueOrThrow({ where: { id: outletId } }),
    ]);
    expect(scheduled.scheduledFor?.toISOString()).toBe(scheduledFor.toISOString());
    expect(scheduled.releaseAt?.getTime()).toBe(
      scheduledFor.getTime() - outlet.leadTimeMinutes * 60_000,
    );

    const staffService = new StaffService(
      prisma,
      orderService,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
    await expect(staffService.getKdsTickets(outletId)).resolves.not.toContainEqual(
      expect.objectContaining({ id: placed.order.id }),
    );
    await prisma.order.update({
      where: { id: placed.order.id },
      data: { releaseAt: new Date(Date.now() - 1_000) },
    });
    await expect(staffService.getKdsTickets(outletId)).resolves.toContainEqual(
      expect.objectContaining({ id: placed.order.id, scheduledFor }),
    );
    const unchanged = await prisma.order.findUniqueOrThrow({ where: { id: placed.order.id } });
    const kdsMarker = {
      propertyId: unchanged.propertyId,
      actorType: 'system',
      targetType: 'kds_ticket',
      targetId: unchanged.id,
      after: { outletId },
    };
    await prisma.auditLog.create({ data: { ...kdsMarker, action: 'kitchen.queue_hidden' } });
    await expect(staffService.getKdsTickets(outletId)).resolves.not.toContainEqual(
      expect.objectContaining({ id: unchanged.id }),
    );
    await expect(prisma.order.findUnique({ where: { id: unchanged.id } })).resolves.toEqual(
      unchanged,
    );
    await prisma.auditLog.create({
      data: {
        ...kdsMarker,
        action: 'kitchen.queue_restored',
        createdAt: new Date(Date.now() + 1000),
      },
    });
    await expect(staffService.getKdsTickets(outletId)).resolves.toContainEqual(
      expect.objectContaining({ id: unchanged.id }),
    );
    const deliveredBefore = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    await staffService.acceptOrder(orderId, 'replay-staff');
    await staffService.advanceStatus(orderId, 'ready', 'replay-staff');
    await expect(prisma.order.findUniqueOrThrow({ where: { id: orderId } })).resolves.toMatchObject(
      {
        status: 'delivered',
        revision: deliveredBefore.revision,
      },
    );
  });

  it('V1 runner missing/substitution resolutions are durable, financial, and replay-safe', async () => {
    const realtime = {
      emitTicketClaimed: vi.fn(),
      emitOrderUpdated: vi.fn(),
      emitOrderStatus: vi.fn(),
    };
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue(undefined) };
    const runner = new StaffService(
      prisma,
      orderService,
      realtime as never,
      auditService,
      notifications as never,
      paymentService,
      pmsService,
    );
    const session = {
      id: guestSessionId,
      propertyId,
      outletId,
      roomId: null,
      tableId: null,
      deviceLanguage: 'en',
    };

    await orderService.repeatOrder(orderId, session);
    const missingOrder = await orderService.placeOrder(
      guestSessionId,
      {
        ...placeInput([]),
        cartId: (await cartService.getOrCreateCart(guestSessionId, outletId)).cartId,
        notify: null,
      },
      `runner-missing-${marker}`,
    );
    const missingIntent = await paymentService.createIntent(
      {
        orderId: missingOrder.order.id,
        email: 'runner-adjustment@integration.invalid',
        channels: ['card'],
      },
      guestSessionId,
      `runner-missing-payment-${marker}`,
    );
    const missingCapture = {
      id: `runner-missing-capture-${marker}`,
      reference: missingIntent.providerRef,
    };
    await paymentService.handleWebhook(
      Buffer.from(JSON.stringify(missingCapture)),
      missingCapture,
      'valid-integration-signature',
    );
    for (const status of ['accepted', 'preparing', 'ready']) {
      await orderService.transitionStatus(missingOrder.order.id, status, 'kitchen', 'staff-a');
    }
    const runnerId = randomUUID();
    await runner.claimOrder(missingOrder.order.id, runnerId);
    const missingItem = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: missingOrder.order.id },
    });
    const before = await prisma.order.findUniqueOrThrow({ where: { id: missingOrder.order.id } });
    await runner.markDeliveryException(
      missingOrder.order.id,
      {
        itemId: missingItem.id,
        type: 'missing',
        reason: 'Tray item was not present',
        substituteOutletMenuItemId: null,
        allergenAcknowledgements: [],
      },
      runnerId,
      false,
    );
    const [adjusted, exception, adjustedPayment] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: missingOrder.order.id } }),
      prisma.deliveryException.findUniqueOrThrow({ where: { orderItemId: missingItem.id } }),
      prisma.payment.findUniqueOrThrow({ where: { id: missingIntent.paymentId } }),
    ]);
    expect(adjusted).toMatchObject({
      status: 'partial_void',
      subtotalMinor: 0,
      taxMinor: 0,
      serviceChargeMinor: 0,
      totalMinor: 0,
      financialRevision: before.financialRevision + 1,
    });
    expect(exception).toMatchObject({
      type: 'missing',
      status: 'completed',
      adjustmentMinor: before.totalMinor,
    });
    expect(adjustedPayment).toMatchObject({
      status: 'refund_pending',
      refundedAmountMinor: before.totalMinor,
    });
    const revisionAfter = adjusted.revision;
    await runner.markDeliveryException(
      missingOrder.order.id,
      {
        itemId: missingItem.id,
        type: 'missing',
        reason: 'Tray item was not present',
        substituteOutletMenuItemId: null,
        allergenAcknowledgements: [],
      },
      runnerId,
      false,
    );
    await expect(
      prisma.order.findUniqueOrThrow({ where: { id: missingOrder.order.id } }),
    ).resolves.toMatchObject({ revision: revisionAfter });

    await orderService.repeatOrder(orderId, session);
    const substitutionOrder = await orderService.placeOrder(
      guestSessionId,
      {
        ...placeInput([]),
        cartId: (await cartService.getOrCreateCart(guestSessionId, outletId)).cartId,
        paymentMethod: 'cash_on_delivery',
        notify: null,
      },
      `runner-substitution-${marker}`,
    );
    for (const status of ['accepted', 'preparing', 'ready']) {
      await orderService.transitionStatus(substitutionOrder.order.id, status, 'kitchen', 'staff-a');
    }
    await runner.claimOrder(substitutionOrder.order.id, runnerId);
    const substitutionItem = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: substitutionOrder.order.id },
    });
    const substitutionBefore = await prisma.order.findUniqueOrThrow({
      where: { id: substitutionOrder.order.id },
    });
    await runner.markDeliveryException(
      substitutionOrder.order.id,
      {
        itemId: substitutionItem.id,
        type: 'substituted',
        reason: 'Guest approved replacement by phone',
        substituteOutletMenuItemId,
        allergenAcknowledgements: [],
      },
      runnerId,
      false,
    );
    const [substituted, substitution] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: substitutionOrder.order.id } }),
      prisma.deliveryException.findUniqueOrThrow({
        where: { orderItemId: substitutionItem.id },
      }),
    ]);
    expect(substituted).toMatchObject({
      status: 'ready',
      totalMinor: substitutionBefore.totalMinor,
      financialRevision: substitutionBefore.financialRevision,
    });
    expect(substitution).toMatchObject({
      type: 'substituted',
      status: 'completed',
      substituteOutletMenuItemId,
      substituteSnapshot: { name: 'Replacement stew', priceMinor: 900_000 },
    });
  });

  it('FR-GS-009 withdrawal clears the phone immediately but keeps decision history', async () => {
    await consentService.withdrawConsent(guestSessionId, 'sms');
    const [session, records, state] = await Promise.all([
      prisma.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } }),
      prisma.consentRecord.findMany({
        where: { guestSessionId, scope: 'sms' },
        orderBy: { createdAt: 'asc' },
      }),
      consentService.getConsentState(guestSessionId),
    ]);
    expect(session.notifyPhoneEnc).toBeNull();
    expect(records).toHaveLength(2);
    expect(records[0]!.withdrawnAt).not.toBeNull();
    expect(records[1]).toMatchObject({ granted: false });
    expect(state).toMatchObject([{ scope: 'sms', granted: false }]);
  });

  it('FR-GS-009 retention expiry purges ciphertext and closes active SMS consent', async () => {
    await consentService.grantSmsConsent(guestSessionId, '+2348012345678', 'retention-test-v1');
    await prisma.guestSession.update({
      where: { id: guestSessionId },
      data: { notifyPhonePurgeAt: new Date(Date.now() - 1_000) },
    });
    await expect(retentionService.purgeExpiredPhones()).resolves.toBe(1);
    await expect(retentionService.purgeExpiredPhones()).resolves.toBe(0);

    const [session, state, expiryRecords] = await Promise.all([
      prisma.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } }),
      consentService.getConsentState(guestSessionId),
      prisma.consentRecord.count({
        where: {
          guestSessionId,
          scope: 'sms',
          version: 'retention-expiry-v1',
        },
      }),
    ]);
    expect(session).toMatchObject({ notifyPhoneEnc: null, notifyPhonePurgeAt: null });
    expect(state).toMatchObject([{ scope: 'sms', granted: false, version: 'retention-expiry-v1' }]);
    expect(expiryRecords).toBe(1);
  });

  it('hotel-wide allergen off bypasses menu filtering, cart restrictions and checkout acknowledgements, then restores retained data', async () => {
    await sessionService.updatePreferences(guestSessionId, {
      allergenExclusions: ['milk', 'peanuts'],
      dietaryRequirements: [],
    });
    await prisma.property.update({ where: { id: propertyId }, data: { allergensEnabled: false } });
    const current = await cartService.addItem(guestSessionId, outletId, {
      outletMenuItemId,
      quantity: 1,
      selectedModifiers: selectedModifiers(),
      notes: null,
      allergenAcknowledgements: [],
    });
    expect(current.items[0].allergenConflictWarnings).toEqual([]);
    expect(
      (await cartService.validateCart(current.cartId, guestSessionId))
        .requiredAllergenAcknowledgements,
    ).toEqual([]);
    const menu = new MenuService(prisma, config);
    const menuView = await menu.getOutletMenu(
      {
        id: guestSessionId,
        propertyId,
        outletId,
        roomId: null,
        tableId: null,
        deviceLanguage: 'en',
        displayCurrency: null,
      },
      'en',
      ['peanuts'],
    );
    expect(menuView.items.find((item) => item.id === outletMenuItemId)?.allergenTags).toEqual([]);
    const preferences = await sessionService.updatePreferences(guestSessionId, {
      allergenExclusions: [],
      dietaryRequirements: [],
    });
    expect(preferences.allergenExclusions).toEqual(['milk', 'peanuts']);
    const placed = await orderService.placeOrder(
      guestSessionId,
      { ...placeInput([]), cartId: current.cartId, notify: null },
      'allergens-off-' + marker,
    );
    const saved = await prisma.orderItem.findFirstOrThrow({ where: { orderId: placed.order.id } });
    expect(saved.menuItemSnapshot).toMatchObject({
      allergenTags: [],
      allergenAcknowledgements: [],
    });
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).allergenTags,
    ).toEqual(['peanuts']);
    await prisma.property.update({ where: { id: propertyId }, data: { allergensEnabled: true } });
    await expect(
      exceptionBody(() =>
        cartService.addItem(guestSessionId, outletId, {
          outletMenuItemId,
          quantity: 1,
          selectedModifiers: selectedModifiers(),
          notes: null,
          allergenAcknowledgements: [],
        }),
      ),
    ).resolves.toMatchObject({ error: { code: 'ALLERGEN_ACK_REQUIRED' } });
  });

  afterAll(async () => {
    if (propertyId) {
      const orders = await prisma.order.findMany({
        where: { propertyId },
        select: { id: true },
      });
      const orderIds = orders.map((order) => order.id);
      await prisma.idempotencyRecord.deleteMany({
        where: { OR: [{ resourceId: { in: orderIds } }, { scope: { contains: guestSessionId } }] },
      });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.pmsPosting.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.firsInvoiceRecord.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      await prisma.consentRecord.deleteMany({ where: { guestSessionId } });
      await prisma.cartItem.deleteMany({ where: { cart: { guestSessionId } } });
      await prisma.cart.deleteMany({ where: { guestSessionId } });
      await prisma.guestSession.deleteMany({ where: { id: guestSessionId } });
      await prisma.modifierOption.deleteMany({ where: { modifierGroup: { menuItemId } } });
      await prisma.modifierGroup.deleteMany({ where: { menuItemId } });
      await prisma.menuItemTranslation.deleteMany({ where: { menuItemId } });
      await prisma.outletMenuItem.deleteMany({ where: { outletId } });
      await prisma.menuItem.deleteMany({
        where: { id: { in: [menuItemId, substituteMenuItemId].filter(Boolean) } },
      });
      await prisma.outlet.deleteMany({ where: { id: outletId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    await prisma.$disconnect();
  });
});

function placeInput(allergenAcknowledgements: string[]): PlaceOrderInput {
  return {
    cartId,
    paymentMethod: 'card',
    scheduledFor: null,
    allergenAcknowledgements,
    buyer: null,
    roomCharge: null,
    notify: {
      smsOptIn: true,
      phone: '+2348012345678',
      consentVersion: 'checkout-v1',
    },
  };
}

async function exceptionBody(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) return error.getResponse();
    throw error;
  }
  throw new Error('Expected operation to fail');
}
