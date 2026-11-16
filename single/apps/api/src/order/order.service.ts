import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import type {
  GuestDietaryPreferences,
  OrderReviewInput,
  PlaceOrderInput,
  SelectedModifier,
} from '@hotelqr/contracts';
import {
  canSellProduct,
  reserveOrderStock,
  settleOrderStock,
} from '../catalog/catalog-inventory.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { buildReceiptPdf } from './receipt-pdf.js';
import { createHash } from 'node:crypto';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { FirsService } from '../firs/firs.service.js';
import { parseItemDayparts, resolveOutletDaypartWindow } from '../menu/daypart.js';
import { effectivePriceMinor } from '../menu/promotion.js';
import { PmsService } from '../pms/pms.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { PrinterService } from '../printer/printer.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';

/** Valid order status transitions per 04-user-flows.md §3. */
export const VALID_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  cart_pending: ['placed'],
  placed: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'partial_void', 'cancelled'],
  ready: ['out_for_delivery', 'partial_void'],
  out_for_delivery: ['delivered', 'partial_void'],
  delivered: ['completed', 'completed_with_comp'],
  completed: [],
  cancelled: [],
  voided: [],
  partial_void: ['ready', 'out_for_delivery'],
  completed_with_comp: [],
};

export function isValidOrderTransition(from: string, to: string): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

@Injectable()
export class OrderService {
  private readonly cancelGraceMinutes: number;
  private readonly firsMode: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricing: PricingService,
    private readonly cartService: CartService,
    private readonly consentService: ConsentService,
    private readonly roomCharges: RoomChargeService,
    private readonly pmsService: PmsService,
    private readonly firsService: FirsService,
    config: ConfigService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly loyalty?: LoyaltyService,
    @Optional() private readonly printers?: PrinterService,
  ) {
    this.cancelGraceMinutes = config.get<number>('orderCancelGraceMinutes') ?? 5;
    this.firsMode = config.get<string>('firs.mode') ?? 'disabled';
    if (
      !Number.isInteger(this.cancelGraceMinutes) ||
      this.cancelGraceMinutes < 0 ||
      this.cancelGraceMinutes > 120
    ) {
      throw new Error('ORDER_CANCEL_GRACE_MINUTES must be an integer between 0 and 120');
    }
  }

  /** Place a current, fully validated cart exactly once (FR-CO-005/OL-001/003/006). */
  async placeOrder(guestSessionId: string, input: PlaceOrderInput, idempotencyKey: string) {
    if (
      input.paymentMethod === 'room_charge' &&
      !(await this.pmsService.supportsRoomCharge(guestSessionId))
    ) {
      throw new BadRequestException({
        error: {
          code: 'ROOM_CHARGE_UNAVAILABLE',
          message: 'Room charge is not enabled for this property',
        },
      });
    }
    const requestHash = canonicalHash(input);
    const existing = await this.prisma.order.findUnique({
      where: { idempotencyKey },
      include: { items: true },
    });
    if (existing) {
      await this.assertIdempotentOrder(existing, guestSessionId, requestHash);
      await this.completePlacementSideEffects(existing, guestSessionId, input);
      return this.getOrder(existing.id, guestSessionId);
    }

    const verifiedStay =
      input.paymentMethod === 'room_charge' && input.roomCharge
        ? await this.roomCharges.verify(guestSessionId, input.roomCharge)
        : null;

    const fulfilmentAt = this.fulfilmentTime(input.scheduledFor);
    const preflight = await this.cartService.validateCart(guestSessionId, fulfilmentAt);
    if (!preflight.valid) {
      throw new ConflictException({
        error: {
          code: 'CART_INVALID',
          message: 'Cart must be corrected before order placement',
          details: preflight,
        },
      });
    }

    let order;
    let createdNow = false;
    try {
      order = await this.createOrderWithRetry(
        guestSessionId,
        input,
        idempotencyKey,
        requestHash,
        verifiedStay?.id ?? null,
      );
      createdNow = true;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.prisma.order.findUnique({
        where: { idempotencyKey },
        include: { items: true },
      });
      if (!raced) throw error;
      await this.assertIdempotentOrder(raced, guestSessionId, requestHash);
      order = raced;
    }

    await this.completePlacementSideEffects(order, guestSessionId, input);
    if (createdNow && order.status === 'placed' && !order.isSynthetic) {
      await this.realtime?.publishPlacedOrder(order.id);
      await this.printers?.enqueueOrder(order.id);
    }
    return this.getOrder(order.id, guestSessionId);
  }

  private async createOrderWithRetry(
    guestSessionId: string,
    input: PlaceOrderInput,
    idempotencyKey: string,
    requestHash: string,
    verifiedStayId: string | null,
  ) {
    const maxAttempts = 5;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (tx) =>
            this.createOrder(
              tx,
              guestSessionId,
              input,
              idempotencyKey,
              requestHash,
              verifiedStayId,
            ),
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        const retryable =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
        if (!retryable || attempt >= maxAttempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 10 + Math.random() * 20));
      }
    }
  }

  /** Optimistic, monotonic state transition with one append-only event (FR-OL-001..003). */
  async transitionStatus(
    orderId: string,
    newStatus: string,
    actorType: string,
    actorId?: string,
    note?: string,
  ) {
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) this.orderNotFound();
        if (!isValidOrderTransition(order.status, newStatus)) {
          throw new BadRequestException({
            error: {
              code: 'INVALID_TRANSITION',
              message: `Cannot transition from ${order.status} to ${newStatus}`,
            },
          });
        }

        const newRevision = order.revision + 1;
        const timestampField = this.getTimestampField(newStatus);
        const result = await tx.order.updateMany({
          where: { id: orderId, status: order.status, revision: order.revision },
          data: {
            status: newStatus,
            revision: newRevision,
            ...(timestampField ? { [timestampField]: new Date() } : {}),
            ...(newStatus === 'cancelled' ? { cancelReason: note } : {}),
          },
        });
        if (result.count !== 1) {
          throw new ConflictException({
            error: {
              code: 'REVISION_CONFLICT',
              message: 'Order changed while this transition was being applied',
            },
          });
        }
        await tx.orderEvent.create({
          data: {
            orderId,
            fromStatus: order.status,
            toStatus: newStatus,
            actorType,
            actorId,
            note,
            revision: newRevision,
          },
        });
        await enqueueOrderNotification(tx, { ...order, status: newStatus, revision: newRevision });
        if (newStatus === 'delivered') {
          await settleOrderStock(tx, orderId, 'fulfill', actorId);
          await this.loyalty?.awardOrder(tx, orderId);
        }
        if (newStatus === 'cancelled') {
          await settleOrderStock(tx, orderId, 'release', actorId);
          await this.loyalty?.reverseOrderRedemption(
            tx,
            orderId,
            note ?? 'Order cancelled',
            actorId,
          );
        }
        return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (newStatus === 'completed' && updated.guestSessionId) {
      await this.consentService.schedulePhonePurge(updated.guestSessionId, new Date());
      if (updated.invoiceType === 'b2c') {
        await this.firsService.prepareOrder(updated.id);
        await this.firsService.transmitB2C(updated.id);
      }
    }
    return this.getOrder(updated.id);
  }

  async cancelByGuest(orderId: string, guestSessionId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, guestSessionId } });
    if (!order) this.orderNotFound();
    const deadline = order.placedAt.getTime() + this.cancelGraceMinutes * 60_000;
    if (order.status !== 'placed' || Date.now() > deadline) {
      throw new ConflictException({
        error: {
          code: 'CANCELLATION_REQUIRES_MANAGER',
          message: 'The guest cancellation window has closed',
        },
      });
    }
    return this.transitionStatus(orderId, 'cancelled', 'guest', guestSessionId, 'Guest cancelled');
  }

  /** Rebuild the current cart from an owned order using today's catalog and safety rules. */
  async repeatOrder(orderId: string, session: GuestSessionData) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, guestSessionId: session.id },
      include: { items: true },
    });
    if (!order) this.orderNotFound();
    if (order.outletId !== session.outletId) {
      throw new ConflictException({
        error: {
          code: 'REORDER_OUTLET_MISMATCH',
          message: 'This order belongs to a different outlet',
        },
      });
    }

    await this.cartService.clearCart(session.id);
    try {
      let cart;
      for (const item of order.items) {
        const snapshot = objectRecord(item.menuItemSnapshot);
        cart = await this.cartService.addItem(session.id, session.outletId, {
          outletMenuItemId: item.outletMenuItemId,
          quantity: item.quantity,
          selectedModifiers: Array.isArray(snapshot.modifiers)
            ? (snapshot.modifiers as SelectedModifier[])
            : [],
          notes: typeof snapshot.notes === 'string' ? snapshot.notes : null,
          allergenAcknowledgements: [],
        });
      }
      return cart ?? this.cartService.getOrCreateCart(session.id, session.outletId);
    } catch (error) {
      await this.cartService.clearCart(session.id);
      throw error;
    }
  }

  async reviewOrder(orderId: string, guestSessionId: string, input: OrderReviewInput) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, guestSessionId },
      select: { id: true, status: true },
    });
    if (!order) this.orderNotFound();
    if (!['delivered', 'completed', 'completed_with_comp'].includes(order.status)) {
      throw new ConflictException({
        error: { code: 'REVIEW_NOT_READY', message: 'Rate the order after delivery' },
      });
    }
    const review = await this.prisma.orderReview.upsert({
      where: { orderId },
      create: { orderId, guestSessionId, rating: input.rating, feedback: input.feedback },
      update: { rating: input.rating, feedback: input.feedback },
    });
    return {
      id: review.id,
      orderId: review.orderId,
      rating: review.rating,
      feedback: review.feedback,
      createdAt: review.createdAt.toISOString(),
      updatedAt: review.updatedAt.toISOString(),
    };
  }

  async getOrder(orderId: string, guestSessionId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        events: { orderBy: { createdAt: 'asc' } },
        payments: true,
        firsRecords: { orderBy: { invoiceRevision: 'desc' }, take: 1 },
      },
    });
    if (!order || (guestSessionId && order.guestSessionId !== guestSessionId)) {
      this.orderNotFound();
    }
    return this.formatOrderResponse(order);
  }

  /** Return receipt data only when payment and B2B/B2G clearance gates permit issuance. */
  async getReceipt(orderId: string, guestSessionId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        payments: true,
        firsRecords: { orderBy: { invoiceRevision: 'desc' }, take: 1 },
      },
    });
    if (!order || order.guestSessionId !== guestSessionId) this.orderNotFound();
    if (order.status === 'cart_pending') {
      throw new ConflictException({
        error: {
          code: 'PAYMENT_PENDING',
          message: 'Receipt cannot be issued until payment is captured',
        },
      });
    }
    const firs = order.firsRecords[0];
    if (
      this.firsMode !== 'disabled' &&
      order.invoiceType !== 'b2c' &&
      firs?.status !== 'cleared' &&
      !firs?.clearanceOverrideAt
    ) {
      throw new ConflictException({
        error: {
          code: 'AWAITING_FIRS_CLEARANCE',
          message: 'Receipt cannot be issued until FIRS clearance is received',
        },
      });
    }
    return this.formatOrderResponse(order);
  }

  async getReceiptPdf(orderId: string, guestSessionId: string) {
    const receipt = await this.getReceipt(orderId, guestSessionId);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { property: { select: { name: true } } },
    });
    return {
      bytes: await buildReceiptPdf(receipt, order.property.name),
      fileName: `receipt-${receipt.order.number.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`,
    };
  }

  /** Apply a post-delivery tip once under the caller's idempotency key (FR-PA-004/006). */
  async addTip(orderId: string, tipMinor: number, guestSessionId: string, idempotencyKey: string) {
    const scope = `order-tip:${guestSessionId}:${orderId}`;
    const requestHash = canonicalHash({ tipMinor });
    const prior = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: idempotencyKey } },
    });
    if (prior) {
      this.assertRequestHash(prior.requestHash, requestHash);
      await this.settleFinancialRevision(orderId);
      return this.getOrder(orderId, guestSessionId);
    }

    try {
      const updated = await this.prisma.$transaction(
        async (tx) => {
          const order = await tx.order.findUnique({ where: { id: orderId } });
          if (!order || order.guestSessionId !== guestSessionId) this.orderNotFound();
          if (order.status !== 'delivered' && order.status !== 'completed') {
            throw new BadRequestException({
              error: { code: 'NOT_DELIVERED', message: 'Tip can only be added after delivery' },
            });
          }
          const newRevision = order.revision + 1;
          const result = await tx.order.updateMany({
            where: { id: orderId, revision: order.revision },
            data: {
              tipMinor,
              totalMinor: order.totalMinor + tipMinor - (order.tipMinor ?? 0),
              revision: newRevision,
              financialRevision: { increment: 1 },
            },
          });
          if (result.count !== 1) this.revisionConflict();
          await tx.orderEvent.create({
            data: {
              orderId,
              fromStatus: order.status,
              toStatus: order.status,
              actorType: 'guest',
              actorId: guestSessionId,
              note: `Tip updated to ${tipMinor} minor units`,
              revision: newRevision,
            },
          });
          await tx.idempotencyRecord.create({
            data: {
              scope,
              key: idempotencyKey,
              requestHash,
              resourceType: 'order',
              resourceId: orderId,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
          return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      await this.settleFinancialRevision(orderId);
      return this.getOrder(updated.id, guestSessionId);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.prisma.idempotencyRecord.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      if (!raced) throw error;
      this.assertRequestHash(raced.requestHash, requestHash);
      await this.settleFinancialRevision(orderId);
      return this.getOrder(orderId, guestSessionId);
    }
  }

  listBySession(guestSessionId: string) {
    return this.prisma.order.findMany({
      where: { guestSessionId },
      include: { items: true },
      orderBy: { placedAt: 'desc' },
    });
  }

  private async createOrder(
    tx: Prisma.TransactionClient,
    guestSessionId: string,
    input: PlaceOrderInput,
    idempotencyKey: string,
    requestHash: string,
    verifiedStayId: string | null,
  ) {
    const duplicate = await tx.order.findUnique({
      where: { idempotencyKey },
      include: { items: true },
    });
    if (duplicate) {
      await this.assertIdempotentOrder(duplicate, guestSessionId, requestHash);
      return duplicate;
    }

    const cart = await tx.cart.findUnique({
      where: { id: input.cartId },
      include: {
        items: true,
        guestSession: true,
        outlet: { include: { property: true } },
      },
    });
    if (!cart || cart.guestSessionId !== guestSessionId || cart.status !== 'open') {
      throw new BadRequestException({
        error: { code: 'INVALID_CART', message: 'Cart not found or already placed' },
      });
    }
    if (cart.items.length === 0) {
      throw new BadRequestException({
        error: { code: 'EMPTY_CART', message: 'Cannot place an empty order' },
      });
    }
    if (!cart.outlet.isAcceptingOrders || cart.outlet.status !== 'active') {
      throw new BadRequestException({
        error: {
          code: 'OUTLET_PAUSED',
          message: cart.outlet.pausedReason ?? 'Ordering is paused',
        },
      });
    }

    if (input.paymentMethod === 'room_charge') {
      const activeStay = verifiedStayId
        ? await tx.roomStay.findFirst({
            where: {
              id: verifiedStayId,
              roomId: cart.guestSession.roomId ?? undefined,
              checkedOutAt: null,
            },
          })
        : null;
      if (!activeStay || !cart.guestSession.roomId) {
        this.cartConflict(
          'ROOM_CHARGE_VERIFICATION_FAILED',
          'The verified room stay is no longer active',
        );
      }
    }

    const fulfilmentAt = this.fulfilmentTime(input.scheduledFor);
    const activeWindow = resolveOutletDaypartWindow(
      cart.outlet,
      cart.outlet.property.timeZone,
      fulfilmentAt,
    );
    const activeDaypart = activeWindow?.daypart ?? 'all_day';
    const preferences = this.preferences(cart.guestSession.dietaryPref);
    const checkoutAcknowledgements = new Set(input.allergenAcknowledgements);
    const orderItems: Prisma.OrderItemCreateWithoutOrderInput[] = [];

    for (const cartItem of cart.items) {
      const menuItem = await tx.outletMenuItem.findFirst({
        where: { id: cartItem.outletMenuItemId, outletId: cart.outletId },
        include: {
          menuItem: {
            include: {
              translations: {
                where: { status: 'approved' },
                orderBy: { version: 'desc' },
              },
              modifierGroups: { include: { options: true } },
            },
          },
          availability86s: {
            where: { OR: [{ expiresAt: null }, { expiresAt: { gt: fulfilmentAt } }] },
          },
          promotions: true,
        },
      });
      if (
        !menuItem ||
        !menuItem.isAvailable ||
        !canSellProduct(menuItem.menuItem, cart.outletId) ||
        menuItem.availability86s.length > 0
      ) {
        this.cartConflict('ITEM_UNAVAILABLE', 'An item is no longer available', cartItem.id);
      }
      const windows = parseItemDayparts(menuItem.availabilityWindows);
      if (!windows.includes('all_day') && !windows.includes(activeDaypart)) {
        this.cartConflict(
          'DAYPART_UNAVAILABLE',
          `An item is unavailable during ${activeDaypart}`,
          cartItem.id,
        );
      }
      if (menuItem.currency !== cart.outlet.property.baseCurrency) {
        this.cartConflict('CURRENCY_MISMATCH', 'Item currency no longer matches the property');
      }

      const selected = this.resolveModifiers(
        menuItem.menuItem.modifierGroups,
        cartItem.selectedModifiers as SelectedModifier[],
      );
      const conflicts = [...new Set([...menuItem.menuItem.allergenTags, ...selected.allergens])]
        .filter(
          (tag) =>
            cart.outlet.property.allergensEnabled !== false &&
            preferences.allergenExclusions.includes(tag as never),
        )
        .sort();
      const storedAcknowledgements = new Set(cartItem.allergenAcknowledgements);
      if (
        conflicts.some((tag) => !storedAcknowledgements.has(tag)) ||
        (conflicts.length > 0 && !checkoutAcknowledgements.has(cartItem.id))
      ) {
        this.cartConflict(
          'ALLERGEN_ACK_REQUIRED',
          'Explicit checkout acknowledgement is required for an allergen conflict',
          cartItem.id,
          { conflicts },
        );
      }

      const currentPrice = this.pricing.computeLinePrice(
        effectivePriceMinor(menuItem, cart.outlet.property.timeZone, fulfilmentAt),
        cartItem.quantity,
        selected.deltas,
      );
      if (
        currentPrice.unitPriceMinor !== cartItem.unitPriceMinor ||
        currentPrice.linePriceMinor !== cartItem.linePriceMinor
      ) {
        this.cartConflict('PRICE_CHANGED', 'An item or modifier price has changed', cartItem.id);
      }

      const language = cart.guestSession.deviceLanguage;
      const translation = menuItem.menuItem.translations.find(
        (entry) => entry.language === language || entry.language === language.split('-')[0],
      );
      const baseName = menuItem.menuItem.baseNameI18n as Record<string, string>;
      orderItems.push({
        outletMenuItem: { connect: { id: cartItem.outletMenuItemId } },
        menuItemSnapshot: {
          name: translation?.name ?? baseName[language] ?? baseName.en ?? 'Unknown',
          imageUrl: menuItem.menuItem.imageUrl,
          allergenTags:
            cart.outlet.property.allergensEnabled === false ? [] : menuItem.menuItem.allergenTags,
          dietaryTags: menuItem.menuItem.dietaryTags,
          modifiers: cartItem.selectedModifiers,
          allergenAcknowledgements:
            cart.outlet.property.allergensEnabled === false
              ? []
              : cartItem.allergenAcknowledgements,
          price: cartItem.unitPriceMinor,
          costPriceMinor: menuItem.menuItem.costPriceMinor,
          costCurrency: cart.outlet.property.baseCurrency,
          notes: cartItem.notes,
        },
        quantity: cartItem.quantity,
        unitPriceMinor: cartItem.unitPriceMinor,
        linePriceMinor: cartItem.linePriceMinor,
        status: 'pending',
      });
    }

    const totals = this.pricing.computeTotals(
      orderItems.map((item) => ({ linePriceMinor: item.linePriceMinor })),
      this.pricing.policyFrom(cart.outlet.property),
    );
    const subtotal = Number(totals.itemsSubtotal);
    const minOrder = activeWindow?.minOrderAmount ?? cart.outlet.minOrderAmount;
    const maxOrder = activeWindow?.maxOrderAmount ?? cart.outlet.maxOrderAmount;
    if (minOrder !== null && minOrder !== undefined && subtotal < minOrder) {
      this.cartConflict('MIN_ORDER', `Minimum order is ${minOrder} minor units`);
    }
    if (maxOrder !== null && maxOrder !== undefined && subtotal > maxOrder) {
      this.cartConflict('MAX_ORDER', `Maximum order is ${maxOrder} minor units`);
    }

    const datePart = localDatePart(fulfilmentAt, cart.outlet.property.timeZone);
    await tx.$executeRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(hashtext(${`${cart.outletId}:${datePart}`}))
    `);
    const prefix = `${cart.outletId.slice(0, 4).toUpperCase()}-${datePart.replaceAll('-', '')}-`;
    const count = await tx.order.count({
      where: { outletId: cart.outletId, number: { startsWith: prefix } },
    });
    const orderNumber = `${prefix}${String(count + 1).padStart(4, '0')}`;

    if (input.loyalty && !this.loyalty) {
      throw new BadRequestException({
        error: { code: 'LOYALTY_UNAVAILABLE', message: 'Loyalty redemption is unavailable' },
      });
    }
    const redemption = input.loyalty
      ? await this.loyalty!.prepareRedemption(
          tx,
          cart.outlet.propertyId,
          input.loyalty,
          Number(totals.total),
        )
      : null;
    const initialStatus =
      input.paymentMethod === 'card' && (redemption?.valueMinor ?? 0) < Number(totals.total)
        ? 'cart_pending'
        : 'placed';
    const order = await tx.order.create({
      data: {
        propertyId: cart.outlet.propertyId,
        outletId: cart.outletId,
        guestSessionId,
        roomId: cart.guestSession.roomId,
        roomStayId: verifiedStayId,
        tableId: cart.guestSession.tableId,
        number: orderNumber,
        status: initialStatus,
        placedAt: new Date(),
        scheduledFor: input.scheduledFor ? fulfilmentAt : null,
        releaseAt: input.scheduledFor
          ? new Date(fulfilmentAt.getTime() - cart.outlet.leadTimeMinutes * 60_000)
          : null,
        subtotalMinor: subtotal,
        taxMinor: Number(totals.ofWhichVat),
        serviceChargeMinor: Number(totals.serviceCharge),
        totalMinor: Number(totals.total),
        currency: cart.outlet.property.baseCurrency,
        paymentMethod: input.paymentMethod,
        invoiceType: input.buyer?.kind ?? 'b2c',
        buyerTin: input.buyer?.tin,
        buyerName: input.buyer?.name,
        loyaltyAccountId: redemption?.accountId,
        deliveryEtaSeconds: cart.outlet.leadTimeMinutes * 60,
        idempotencyKey,
        idempotencyRequestHash: requestHash,
        items: { create: orderItems },
      },
      include: { items: true },
    });
    await reserveOrderStock(tx, order.id);
    if (redemption) {
      await this.loyalty!.recordRedemption(
        tx,
        redemption,
        order.id,
        cart.outlet.property.baseCurrency,
      );
    }
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        fromStatus: null,
        toStatus: initialStatus,
        actorType: 'guest',
        actorId: guestSessionId,
        revision: 1,
      },
    });
    const cartUpdate = await tx.cart.updateMany({
      where: { id: cart.id, status: 'open' },
      data: { status: 'placed', scheduledFor: input.scheduledFor ? fulfilmentAt : null },
    });
    if (cartUpdate.count !== 1) this.revisionConflict();
    return order;
  }

  private resolveModifiers(
    groups: Array<{
      id: string;
      type: string;
      min: number;
      max: number | null;
      options: Array<{ id: string; priceDeltaMinor: number; allergenTags: string[] }>;
    }>,
    selectedModifiers: SelectedModifier[],
  ) {
    const deltas: number[] = [];
    const allergens: string[] = [];
    const counts = new Map<string, number>();
    const selectedKeys = new Set<string>();
    for (const selected of selectedModifiers) {
      const group = groups.find((entry) => entry.id === selected.groupId);
      const option = group?.options.find((entry) => entry.id === selected.optionId);
      if (!group || !option) this.cartConflict('INVALID_MODIFIER', 'A modifier is invalid');
      const key = `${selected.groupId}:${selected.optionId}`;
      if (selectedKeys.has(key)) this.cartConflict('INVALID_MODIFIER', 'Duplicate modifier');
      selectedKeys.add(key);
      counts.set(group.id, (counts.get(group.id) ?? 0) + selected.qty);
      deltas.push(option.priceDeltaMinor * selected.qty);
      allergens.push(...option.allergenTags);
    }
    for (const group of groups) {
      const count = counts.get(group.id) ?? 0;
      const max = group.type === 'single' ? Math.min(group.max ?? 1, 1) : group.max;
      if (count < group.min || (max !== null && max !== undefined && count > max)) {
        this.cartConflict('INVALID_MODIFIER', 'Modifier selection limits changed');
      }
    }
    return { deltas, allergens };
  }

  private fulfilmentTime(value: string | null) {
    if (!value) return new Date();
    const scheduled = new Date(value);
    const now = Date.now();
    if (!Number.isFinite(scheduled.getTime()) || scheduled.getTime() < now - 60_000) {
      throw new BadRequestException({
        error: { code: 'INVALID_SCHEDULE', message: 'Scheduled time must be in the future' },
      });
    }
    if (scheduled.getTime() > now + 30 * 86_400_000) {
      throw new BadRequestException({
        error: { code: 'INVALID_SCHEDULE', message: 'Scheduled time cannot exceed 30 days' },
      });
    }
    return scheduled;
  }

  private async assertIdempotentOrder(
    order: { guestSessionId: string | null; idempotencyRequestHash: string | null },
    guestSessionId: string,
    requestHash: string,
  ) {
    if (order.guestSessionId !== guestSessionId) {
      throw new ConflictException({
        error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Idempotency key is already in use' },
      });
    }
    this.assertRequestHash(order.idempotencyRequestHash, requestHash);
  }

  private assertRequestHash(existing: string | null, requestHash: string) {
    if (!existing || existing !== requestHash) {
      throw new ConflictException({
        error: {
          code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          message: 'Idempotency key was reused with a different request',
        },
      });
    }
  }

  private async applyNotificationConsent(guestSessionId: string, input: PlaceOrderInput) {
    if (!input.notify) return;
    if (input.notify.smsOptIn && input.notify.phone) {
      await this.consentService.grantSmsConsent(
        guestSessionId,
        input.notify.phone,
        input.notify.consentVersion,
      );
    } else {
      await this.consentService.updateConsent(guestSessionId, {
        scope: 'sms',
        granted: false,
        version: input.notify.consentVersion,
      });
    }
  }

  private async completePlacementSideEffects(
    order: { id: string; paymentMethod: string; invoiceType: string },
    guestSessionId: string,
    input: PlaceOrderInput,
  ) {
    await this.applyNotificationConsent(guestSessionId, input);
    if (order.invoiceType !== 'b2c') await this.firsService.prepareOrder(order.id);
    if (order.paymentMethod === 'room_charge') await this.pmsService.postFolio(order.id);
  }

  private async settleFinancialRevision(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { paymentMethod: true, invoiceType: true, status: true },
    });
    if (!order) this.orderNotFound();
    if (order.invoiceType !== 'b2c') {
      await this.firsService.prepareOrder(orderId);
    } else if (order.status === 'completed') {
      await this.firsService.transmitB2C(orderId);
    }
    if (order?.paymentMethod === 'room_charge') await this.pmsService.postFolio(orderId);
  }

  private preferences(value: Prisma.JsonValue): GuestDietaryPreferences {
    const candidate = value as Partial<GuestDietaryPreferences> | null;
    return {
      allergenExclusions: Array.isArray(candidate?.allergenExclusions)
        ? candidate.allergenExclusions
        : [],
      dietaryRequirements: Array.isArray(candidate?.dietaryRequirements)
        ? candidate.dietaryRequirements
        : [],
    };
  }

  private formatOrderResponse(order: any) {
    const record = order.firsRecords?.[0] ?? null;
    const paymentLedger = order.payments as
      | Array<{ status: string; amountMinor: number; refundedAmountMinor: number | null }>
      | undefined;
    const capturedMinor = paymentLedger
      ?.filter((entry) =>
        ['captured', 'refund_initiating', 'refund_pending', 'refund_unknown', 'refunded'].includes(
          entry.status,
        ),
      )
      .reduce((sum, entry) => sum + entry.amountMinor - (entry.refundedAmountMinor ?? 0), 0);
    return {
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        revision: order.revision,
        currency: order.currency,
        scheduledFor: order.scheduledFor?.toISOString() ?? null,
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          name: item.menuItemSnapshot?.name ?? 'Unknown',
          imageUrl: item.menuItemSnapshot?.imageUrl ?? null,
          notes: item.menuItemSnapshot?.notes ?? null,
          quantity: item.quantity,
          lineMinor: String(item.linePriceMinor),
          status: item.status,
        })),
        totalsMinor: {
          itemsSubtotal: String(order.subtotalMinor),
          ofWhichVat: String(order.taxMinor),
          serviceCharge: String(order.serviceChargeMinor),
          gratuity: order.tipMinor === null ? null : String(order.tipMinor),
          total: String(order.totalMinor),
        },
      },
      firs: record
        ? {
            provider: record.provider,
            invoiceType: record.invoiceType,
            status: record.status,
            invoiceNumber: record.invoiceNumber,
            merchantTin: record.merchantTin,
            buyer:
              record.buyerTin && record.buyerName
                ? { tin: record.buyerTin, name: record.buyerName }
                : null,
            firsReference: record.firsReference,
            firsQr: record.firsQr,
            transmittedAt: record.transmittedAt?.toISOString() ?? null,
            clearedAt: record.clearedAt?.toISOString() ?? null,
            reportedAt: record.reportedAt?.toISOString() ?? null,
          }
        : null,
      etaSeconds: order.deliveryEtaSeconds ?? 0,
      status: order.status,
      payment:
        capturedMinor === undefined
          ? null
          : {
              capturedMinor: String(capturedMinor),
              outstandingMinor: String(Math.max(0, order.totalMinor - capturedMinor)),
              partCount: paymentLedger?.length ?? 0,
            },
    };
  }

  private getTimestampField(status: string): string | null {
    const fields: Record<string, string> = {
      accepted: 'acceptedAt',
      ready: 'readyAt',
      out_for_delivery: 'outAt',
      delivered: 'deliveredAt',
      cancelled: 'cancelledAt',
    };
    return fields[status] ?? null;
  }

  private cartConflict(
    code: string,
    message: string,
    itemId?: string,
    extra?: Record<string, unknown>,
  ): never {
    throw new ConflictException({
      error: { code, message, details: { ...(itemId ? { itemId } : {}), ...extra } },
    });
  }

  private orderNotFound(): never {
    throw new NotFoundException({
      error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
    });
  }

  private revisionConflict(): never {
    throw new ConflictException({
      error: { code: 'REVISION_CONFLICT', message: 'The resource changed concurrently' },
    });
  }
}

function canonicalHash(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function objectRecord(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

function localDatePart(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
