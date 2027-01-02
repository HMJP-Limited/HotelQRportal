import { executiveLinks } from './executive-display.js';
import { checkPlacement } from './repeat-orders.js';
import { ForbiddenException } from '@nestjs/common';
import { takesOrders } from '@hotelqr/contracts';
import { documentOrder } from '../finance/order-financials.js';
import { assignAtPlacement, receiptTransfers } from '../payment/collections.service.js';
import { instruction, policyOf, available, staffSurface } from '../payment/collections-policy.js';
import { bookPromotion, quotePromotion, type CampaignLine } from '../promotion/campaigns.js';
import type { CampaignDiscount, PromoCodeState } from '@hotelqr/contracts';
import { enqueueChanges } from './change-tickets.js';
import { nextOrderNumber } from './order-number.js';
import { routeItems } from '../manager/pos-operations.js';
import { canWaive, serviceLine, servicePolicy } from './service-count.js';
import { editableOrder, canReduce, snapshot, retainedSnapshot, type Edit } from './unpaid-edit.js';
import { reserveStockLine, settleStockReservation } from '../catalog/catalog-inventory.js';
import { posRule } from './pos-menu.js';
import { hotelService, menuSection } from '../menu/menu.service.js';
import { profiles, profile } from '../printer/profiles.js';
import { BrandIdentitySchema } from '@hotelqr/contracts';
import {
  receiptContacts,
  receiptHeader,
  storedBrand,
  invoiceName,
} from '../common/hotel-identity.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient, type GuestSession, type CartItem } from '@prisma/client';
import type {
  AssistedDraft,
  AssistedPlacement,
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
import {
  documentData,
  documentInclude,
  digitalSummary,
  receiptStaffName,
} from './document-data.js';
import {
  buildReceiptPdf,
  hasRecordedPayment,
  type ReceiptPaper,
  type OrderDocument,
  receiptSettlement,
} from './receipt-pdf.js';
import { DEFAULT_RECEIPT_PRINT, ReceiptPrintValuesSchema } from '@hotelqr/contracts';
import { receiptLogo } from './receipt-platform.js';
import { createHash, randomUUID } from 'node:crypto';
import { AssistedPaymentPolicy } from './assisted-payment-policy.js';
import { assistedOutletScope, guestDocumentScope } from './assisted-scope.js';
import { CartService } from '../cart/cart.service.js';
import { PricingService, roomPricingOutlets } from '../cart/pricing.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { FirsService } from '../firs/firs.service.js';
import { parseItemDayparts, resolveOutletDaypartWindow } from '../menu/daypart.js';
import { effectivePriceMinor } from '../menu/promotion.js';
import { PmsService } from '../pms/pms.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { PrinterService } from '../printer/printer.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { GuestSessionData, StaffUserData } from '../common/decorators/request.decorators.js';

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
  private readonly defaultVat: number;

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
    @Optional() private readonly assistedPolicy?: AssistedPaymentPolicy,
  ) {
    this.cancelGraceMinutes = config.get<number>('orderCancelGraceMinutes') ?? 5;
    this.defaultVat = config.get<number>('hotel.vatRate') ?? 0.075;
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
        const { order } = await this.prisma.$transaction(
          (tx) =>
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
        return order;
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
        if (
          newStatus === 'cancelled' &&
          order.paymentMethod.startsWith('manual_') &&
          (await tx.payment.count({ where: { orderId, status: 'captured' } }))
        )
          throw new ConflictException(
            'A payment is confirmed. Contact Finance to reconcile the reversal.',
          );
        if (
          ['accepted', 'preparing', 'ready'].includes(newStatus) &&
          (
            await tx.$queryRaw<
              unknown[]
            >`select 1 from prep_tickets where order_id=${orderId} limit 1`
          ).length
        )
          throw new ConflictException('Advance routed orders from Preparation tickets.');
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
      if (updated.invoiceType === 'b2c' && updated.paymentMethod !== 'owner_internal') {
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
        cashCollections: true,
        cashPayouts: true,
        managerActions: { where: { status: 'completed' } },
        pmsPostings: { where: { status: 'posted' } },
        firsRecords: { orderBy: { invoiceRevision: 'desc' }, take: 1 },
      },
    });
    if (!order || (guestSessionId && order.guestSessionId !== guestSessionId)) {
      this.orderNotFound();
    }
    return this.formatOrderResponse(await documentOrder(this.prisma, order));
  }

  /** Return receipt data only when payment and B2B/B2G clearance gates permit issuance. */
  async getReceipt(orderId: string, guestSessionId: string) {
    const original = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        property: {
          select: {
            firsProviderConfig: { select: { mode: true } },
            name: true,
            branding: true,
            receiptRegistration: true,
            timeZone: true,
            taxConfig: true,
            receiptPrintDesign: true,
            receiptPrintPaper: true,
            receiptPrintMarginMm: true,
            collectionPolicy: true,
          },
        },
        ...documentInclude,
      },
    });
    this.assertReceiptIssuable(original, guestSessionId);
    const order = await documentOrder(this.prisma, original);
    const data = documentData(
      order,
      order.property.timeZone,
      this.receiptRate(order.property.taxConfig),
    );
    await receiptTransfers(
      this.prisma,
      order.propertyId,
      order.id,
      order.property.collectionPolicy,
      data.payments,
    );
    const issuer = invoiceIssuer(order);
    return {
      ...this.formatOrderResponse({
        ...order,
        firsRecords: order.firsRecords.filter(
          (record) => record.invoiceRevision === order.financialRevision,
        ),
      }),
      document: {
        ...digitalSummary(order, data),
        ...receiptContacts(order.property.branding),
        staffName: await receiptStaffName(this.prisma, order),
      },
      vatAvailable: !!(
        data.vatRate &&
        !['cancelled', 'expired', 'voided'].includes(order.status) &&
        issuer.registration &&
        order.buyerName &&
        issuer.details.address &&
        !order.managerActions.length &&
        order.firsRecords.some(
          (f) =>
            !f.sandbox &&
            f.invoiceRevision === order.financialRevision &&
            ['reported', 'cleared'].includes(f.status),
        )
      ),
      printing: this.receiptPrintValues(order.property),
    };
  }

  private receiptRate(taxConfig: Prisma.JsonValue) {
    const cfg = objectRecord(taxConfig);
    const rate = cfg.vatRate ?? cfg.rate;
    return typeof rate === 'number' || typeof rate === 'string' ? rate : this.defaultVat;
  }

  private receiptPrintValues(property?: {
    receiptPrintDesign?: string;
    receiptPrintPaper?: string;
    receiptPrintMarginMm?: number;
  }) {
    const parsed = ReceiptPrintValuesSchema.safeParse({
      design: property?.receiptPrintDesign ?? DEFAULT_RECEIPT_PRINT.design,
      paper: property?.receiptPrintPaper ?? DEFAULT_RECEIPT_PRINT.paper,
      thermalMarginMm: property?.receiptPrintMarginMm ?? DEFAULT_RECEIPT_PRINT.thermalMarginMm,
    });
    return parsed.success ? parsed.data : DEFAULT_RECEIPT_PRINT;
  }

  private assertReceiptIssuable<
    T extends {
      guestSessionId: string | null;
      status: string;
      invoiceType: string;
      financialRevision: number;
      firsRecords: Array<{
        status: string;
        clearanceOverrideAt: Date | null;
        invoiceRevision: number;
      }>;
      property?: { firsProviderConfig?: { mode: string } | null };
    },
  >(order: T | null, guestSessionId: string | null): asserts order is T {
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
      (order.property?.firsProviderConfig?.mode ?? this.firsMode) !== 'disabled' &&
      order.invoiceType !== 'b2c' &&
      (firs?.invoiceRevision !== order.financialRevision ||
        (firs?.status !== 'cleared' && !firs?.clearanceOverrideAt))
    ) {
      throw new ConflictException({
        error: {
          code: 'AWAITING_FIRS_CLEARANCE',
          message: 'Receipt cannot be issued until FIRS clearance is received',
        },
      });
    }
  }

  async getReceiptPdf(
    orderId: string,
    guestSessionId: string,
    paper?: ReceiptPaper,
    kind?: OrderDocument,
    reprint = false,
  ) {
    if (kind && !['sales', 'check', 'refund', 'digital', 'vat'].includes(kind))
      throw new BadRequestException('Unsupported customer document');
    return this.renderAuthorizedReceipt(orderId, { guestSessionId }, paper, false, kind, reprint);
  }

  async getStaffReceiptPdf(
    orderId: string,
    outletId: string,
    actor: StaffUserData,
    paper?: ReceiptPaper,
  ) {
    return this.renderAuthorizedReceipt(
      orderId,
      { outletId, outlet: assistedOutletScope(actor), isSynthetic: false },
      paper,
    );
  }

  async getStaffOrderPrint(
    orderId: string,
    outletId: string,
    actor: StaffUserData,
    kind?: OrderDocument,
    paper?: ReceiptPaper,
    reprint = false,
    reserve?: (kind: OrderDocument) => Promise<boolean>,
  ) {
    const scope = await guestDocumentScope(this.prisma, actor, outletId, orderId, kind);
    return this.renderAuthorizedReceipt(
      orderId,
      scope,
      paper,
      true,
      kind,
      reprint,
      actor.lockedStation,
      reserve,
    );
  }

  private async renderAuthorizedReceipt(
    orderId: string,
    scope: Prisma.OrderWhereInput,
    paper?: ReceiptPaper,
    chooseBillOrReceipt = false,
    requested?: OrderDocument,
    reprint = false,
    lockedStation?: string,
    reserve?: (kind: OrderDocument) => Promise<boolean>,
  ) {
    // Prisma relation includes can execute multiple statements: retain one financial snapshot.
    const { order, settlements, staffName, executiveName, executive } =
      await this.prisma.$transaction(
        async (tx) => {
          const order = await tx.order.findUnique({
            where: { id: orderId, AND: [scope] },
            include: {
              property: {
                include: {
                  brandAssets: { where: { kind: 'logo' } },
                  firsProviderConfig: { select: { mode: true, merchantTin: true } },
                },
              },
              ...documentInclude,
            },
          });
          const settlements =
            requested === 'reconciliation' && order
              ? await tx.settlementLine.findMany({
                  where: {
                    outletId: order.outletId,
                    paymentId: { in: order.payments.map((p) => p.id) },
                  },
                })
              : undefined;
          const staffName = order ? await receiptStaffName(tx, order) : undefined;
          const executiveName =
            order?.paymentMethod === 'owner_internal'
              ? ((
                  await tx.$queryRaw<{ name: string | null }[]>`
              SELECT snapshot->>'name' AS name FROM owner_orders
              WHERE property_id=${order.propertyId} AND order_id=${order.id}
            `
                )[0]?.name ?? undefined)
              : undefined;
          return {
            order: order ? await documentOrder(tx, order, requested === 'vat') : null,
            settlements,
            staffName,
            executiveName,
            executive: order
              ? (await executiveLinks(tx, order.propertyId, [order.id])).get(order.id)
              : undefined,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    if (!order) this.orderNotFound();
    const recordedPayment =
      order.cashCollections?.some((entry) => entry.amountMinor > 0) ||
      order.pmsPostings.some((entry) => entry.amountMinor > 0) ||
      order.payments.some(
        (entry) =>
          entry.currency === order.currency &&
          entry.amountMinor > 0 &&
          hasRecordedPayment(entry.status),
      );
    const kind = requested ?? (recordedPayment ? 'sales' : 'check');
    const ticket = kind === 'kot' || kind === 'bot';
    const guestBill = kind === 'check';
    if (kind === 'sales' && !recordedPayment)
      throw new ConflictException('No payment has been received. Print a guest check.');
    if (!chooseBillOrReceipt || (!guestBill && !ticket && kind !== 'reconciliation')) {
      this.assertReceiptIssuable(
        order,
        typeof scope.guestSessionId === 'string' ? scope.guestSessionId : order.guestSessionId,
      );
    }
    const data = documentData(
      order,
      order.property.timeZone,
      this.receiptRate(order.property.taxConfig),
    );
    const settlement = receiptSettlement(
      String(order.totalMinor),
      data,
      order.currency,
      order.status,
    );
    if (kind === 'check' || kind === 'sales')
      data.lookup = policyOf(order.property.collectionPolicy).code;
    if (['digital', 'sales', 'vat'].includes(kind))
      await receiptTransfers(
        this.prisma,
        order.propertyId,
        order.id,
        order.property.collectionPolicy,
        data.payments,
      );
    if (
      kind === 'check' &&
      guestBill &&
      order.paymentMethod !== 'owner_internal' &&
      order.property.collectionPolicy
    ) {
      const policy = policyOf(order.property.collectionPolicy);
      if (policy.print && settlement.showBalance) {
        const a = await this.prisma.collectionAllocation.findFirst({
          where: {
            propertyId: order.propertyId,
            orderId: order.id,
            outletId: order.outletId,
            state: 'active',
            mode: { in: ['pool', 'instant'] },
            amount: Number(settlement.balance),
            revision: order.financialRevision,
            expires: { gt: new Date(Date.now() + 60000) },
          },
        });
        const account = instruction.safeParse(a?.details);
        if (
          a &&
          account.success &&
          (!a.accountId ||
            (await this.prisma.collectionAccount.count({
              where: { id: a.accountId, propertyId: order.propertyId, status: 'active' },
            })))
        )
          data.transfer = { ...account.data, ref: a.ref, expires: a.expires };
      }
    }
    if (kind === 'refund' && settlement.refunded <= 0n)
      throw new ConflictException('No confirmed refund for this order.');
    if (guestBill && (!settlement.showBalance || settlement.refunded > 0n))
      throw new ConflictException('There is no open guest check for this order.');
    if (ticket) {
      if (
        executive?.executiveRequestedAt &&
        !['APPROVED', 'PERSONAL PAYMENT'].includes(executive.executiveDecision)
      )
        throw new ConflictException('Kitchen printing requires executive approval.');
      if (['cart_pending', 'voided', 'expired', 'cancelled'].includes(order.status))
        throw new ConflictException('Order is not available for preparation.');
      data.staffNotes = order.notes;
      if (order.property.allergensEnabled === false)
        for (const item of data.items ?? []) item.allergens = [];
      order.items = order.items.filter(
        (item) =>
          !objectRecord(item.menuItemSnapshot).serviceType &&
          !['cancelled', 'voided'].includes(item.status) &&
          (!lockedStation ||
            (objectRecord(item.menuItemSnapshot).kitchenStation ??
              item.outletMenuItem.kitchenStation) === lockedStation) &&
          ((objectRecord(item.menuItemSnapshot).kitchenStation ??
            item.outletMenuItem.kitchenStation) ===
            'bar') ===
            (kind === 'bot'),
      );
      if (!order.items.length) throw new ConflictException('No items for this station.');
    }
    if (settlements) data.settlements = settlements;
    const printing = this.receiptPrintValues(order.property);
    const style = profile(await profiles(this.prisma, order.propertyId), kind);
    const selectedPaper = ['digital', 'reconciliation'].includes(kind)
      ? 'a4'
      : (paper ?? style.paper ?? printing.paper);
    const receipt = this.formatOrderResponse({
      ...order,
      firsRecords: guestBill
        ? []
        : order.firsRecords.filter((record) => record.invoiceRevision === order.financialRevision),
    });
    const { printedName, registration, details } =
      kind === 'vat' ? invoiceIssuer(order) : receiptIssuer(order.property);
    let logo: Uint8Array | undefined;
    const asset = order.property.brandAssets[0];
    if (asset && asset.data.byteLength <= 2_000_000) {
      try {
        logo = await receiptLogo(asset.data);
      } catch {
        /* Use the hotel name when stored artwork is unreadable. */
      }
    }
    if (kind === 'vat') {
      if (order.paymentMethod === 'owner_internal')
        throw new ConflictException('Executive orders use an internal order document.');
      if (
        !order.buyerName?.trim() ||
        !details.address?.trim() ||
        !registration?.trim() ||
        !data.vatRate
      )
        throw new ConflictException(
          'VAT invoice needs a buyer name, supplier address, registration number and verified VAT rate.',
        );
      if (
        !receipt.firs?.merchantTin ||
        data.firsSandbox ||
        !['cleared', 'reported'].includes(receipt.firs.status)
      )
        throw new ConflictException(
          'A current live FIRS invoice is required. Check the TIN and invoice status.',
        );
      if (
        data.adjustedMinor ||
        data.discountMinor ||
        ['cancelled', 'expired', 'voided'].includes(order.status)
      )
        throw new ConflictException('Reconcile the tax adjustment before issuing this invoice.');
    }
    // Reserve only after validation. A repeat uses this same financial snapshot and a single PDF render.
    if (reserve) reprint = await reserve(kind);
    const prefix = kind === 'sales' ? 'receipt' : kind === 'check' ? 'bill' : kind;
    return {
      kind,
      reprint,
      timeZone: order.property.timeZone,
      paper: selectedPaper,
      configuredCopies: style.copies,
      bytes: await buildReceiptPdf(receipt, printedName, {
        ...data,
        ...executive,
        paymentMethod: order.paymentMethod,
        style,
        staffName,
        executiveName,
        kind,
        guestBill,
        reprint,
        registration: registration ?? undefined,
        design: printing.design,
        paper: selectedPaper,
        thermalMarginMm: printing.thermalMarginMm,
        hotel: {
          ...receiptHeader(order.property.branding, details),
          logo,
        },
      }),
      fileName: `${prefix}-${receipt.order.number.replace(/[^A-Za-z0-9._-]/g, '-')}${selectedPaper === 'a4' ? '' : `-${selectedPaper}`}.pdf`,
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

  async assistedOrder(
    actor: StaffUserData,
    draft: (AssistedDraft | AssistedPlacement) & { pricingRevision?: number },
    internal?: {
      reference: string;
      requestedAt?: Date;
      attach?: (
        tx: Prisma.TransactionClient,
        id: string,
        checkoutVat: { taxMinor: number; appliedVatRate: string | null },
      ) => Promise<void>;
    },
  ) {
    const placement = 'requestId' in draft ? draft : null;
    const key = internal
      ? 'director:' + internal.reference
      : 'assisted:' + canonicalHash([actor.id, placement?.requestId ?? randomUUID()]);
    const stable = { ...draft } as typeof draft & { repeatCheck?: string };
    delete stable.repeatCheck;
    const hash = canonicalHash(stable);
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            const outlet = await tx.outlet.findFirst({
              where: { ...assistedOutletScope(actor), id: draft.outletId },
              select: {
                id: true,
                propertyId: true,
                property: {
                  select: {
                    checkoutMethods: true,
                    collectionPolicy: true,
                    serviceChargeRevision: true,
                  },
                },
              },
            });
            if (!outlet) throw new NotFoundException('Outlet unavailable');
            const prior = await tx.order.findUnique({ where: { idempotencyKey: key } });
            if (prior) {
              if (internal)
                throw new ConflictException('Already reviewed. Refresh Executive Orders.');
              this.assertRequestHash(prior.idempotencyRequestHash, hash);
              return prior;
            }
            if (!takesOrders(actor, outlet.propertyId, outlet.id))
              throw new ForbiddenException(
                'An operational order taker is required at this outlet.',
              );
            if (
              draft.pricingRevision !== undefined &&
              outlet.property.serviceChargeRevision !== draft.pricingRevision
            )
              throw new ConflictException(
                'Service charges changed. Refresh the menu and review this order.',
              );
            // A queued order keeps its original product. Recheck the immutable link
            // after the idempotent replay check and before performing any writes.
            // Use a server-generated line ID through cart pricing and order creation.
            // Two scans of different packaging can point to the same outlet item.
            const lines = draft.items.map((line) => ({ ...line, id: randomUUID() }));
            const scans = lines.filter((line) => line.scanLinkId || line.scanSku);
            const verified = scans.length
              ? await tx.$queryRaw<
                  {
                    lineId: string;
                    code: string;
                    sku: string;
                    linkId: string | null;
                    units: number;
                  }[]
                >`
                select line.id as "lineId", coalesce(l.code,i.sku) as code, i.sku,
                       l.id as "linkId", coalesce((l.details->>'units')::int,1) as units
                from jsonb_to_recordset(${JSON.stringify(scans)}::jsonb)
                  as line(id text,"scanLinkId" text,"scanSku" text,"outletMenuItemId" text)
                join outlet_menu_items m on m.id=line."outletMenuItemId" and m."outletId"=${outlet.id}
                join menu_items i on i.id=m."menuItemId" and i."propertyId"=${outlet.propertyId}
                left join lateral (
                  select link.id,link.code,link.details from sku_links link
                  join sku_options s on s.property_id=link.property_id
                  where link.id=line."scanLinkId" and link.property_id=i."propertyId"
                    and link.state='active' and coalesce(s.settings->>'sales','true')='true'
                    and coalesce(link.details->>'stockOnly','false')='false'
                    and (i.id=link.item_id or i.id=link.details->>'alternative')
                  for share of link,s
                ) l on true
                where (line."scanLinkId" is null and line."scanSku"=i.sku)
                   or (line."scanSku" is null and l.id is not null)
                for share of m, i`
              : [];
            if (verified.length !== scans.length)
              throw new ConflictException(
                'Barcode assignment changed. Refresh the menu and review the saved order.',
              );
            const dest = draft.destination;
            const roomId = dest.kind === 'room' ? dest.id : null;
            const tableId = dest.kind === 'table' ? dest.id : null;
            if (
              roomId &&
              !(await tx.room.count({ where: { id: roomId, propertyId: outlet.propertyId } }))
            )
              throw new BadRequestException('Choose a room at this property');
            if (tableId && !(await tx.table.count({ where: { id: tableId, outletId: outlet.id } })))
              throw new BadRequestException('Choose a table at this outlet');
            const method = draft.payment?.method ?? 'cash_on_delivery';
            let stay: { stayId: string; verification: string } | undefined;
            if (
              !internal &&
              !available(outlet.property, outlet.id, await staffSurface(tx, actor)).includes(method)
            )
              throw new ConflictException('This payment method is disabled.');
            if (method === 'card' || method === 'room_charge') {
              const allowed = await this.assistedPolicy?.forProperty(tx, outlet.propertyId);
              if (method === 'card' && !allowed?.card)
                throw new ConflictException('Card payments are unavailable at this outlet');
              if (draft.payment?.method === 'room_charge') {
                if (!allowed?.roomCharge || !roomId)
                  throw new ConflictException('Room charges require an eligible room destination');
                stay = await this.roomCharges.assistedVerification(
                  tx,
                  roomId,
                  actor.id,
                  outlet.id,
                  'checkoutId' in draft.payment ? draft.payment.checkoutId : placement!.requestId,
                  canonicalHash(draft.items),
                  draft.payment,
                );
              }
            }
            const ids = [...new Set(draft.items.map((item) => item.outletMenuItemId))];
            if (
              (await tx.outletMenuItem.count({
                where: { id: { in: ids }, outletId: outlet.id },
              })) !== ids.length
            )
              throw new BadRequestException('Choose items from this outlet');
            if (
              draft.items.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0) >
              2147483647
            )
              throw new BadRequestException('Order exceeds the supported total');
            // Internal fulfilment context for existing kitchen, runner and receipt readers.
            // No guest credential is issued for a staff-assisted order.
            const context = await tx.guestSession.create({
              data: {
                outletId: outlet.id,
                roomId,
                tableId,
                orderChannel: 'staff',
                qrToken: 'staff-assisted',
                signedTokenHash: canonicalHash(randomUUID()),
              },
            });
            const cart = await tx.cart.create({
              data: {
                guestSessionId: context.id,
                outletId: outlet.id,
                promoCode: draft.pricingRevision === undefined ? draft.promoCode : undefined,
                items: {
                  create: lines.map(({ scanLinkId: _scanLinkId, scanSku: _scanSku, ...item }) => ({
                    ...item,
                    linePriceMinor: item.quantity * item.unitPriceMinor,
                  })),
                },
              },
            });
            const { order, checkoutVat } = await this.createOrder(
              tx,
              context.id,
              {
                cartId: cart.id,
                expectedPromotionId: placement?.expectedPromotionId,
                serviceUnits: draft.serviceUnits,
                paymentMethod: method,
                scheduledFor: null,
                buyer: null,
                notify: null,
                allergenAcknowledgements: [],
                roomCharge: null,
              },
              key,
              hash,
              stay?.stayId ?? null,
              {
                actor,
                internal: !!internal,
                requestedAt: internal?.requestedAt,
                repeatDraft: internal ? undefined : (placement ?? undefined),
                offline: draft.pricingRevision !== undefined,
                waiverReason: draft.waiverReason,
                expectedTotal: placement?.expectedTotalMinor,
                verification: stay?.verification,
              },
            );
            // The order and its audit records commit together. Idempotent replays
            // return above. Keep scan data out of customer documents.
            for (const scan of verified) {
              const sold = order.items.find((i) => i.id === scan.lineId);
              if (!sold) throw new ConflictException('Scanned order line missing.');
              const details = JSON.stringify({
                device: 'Staff checkout',
                data: {
                  ...scan,
                  orderId: order.id,
                  number: order.number,
                  outlet: outlet.id,
                  outletMenuItemId: sold.outletMenuItemId,
                  quantity: sold.quantity,
                  source: scan.linkId ? 'barcode' : 'sku',
                },
              });
              await tx.$executeRaw`insert into sku_events(id,property_id,actor,action,details)
                values (${randomUUID()},${outlet.propertyId},${actor.id},'sale',${details}::jsonb)`;
            }
            if (internal) {
              if (!internal.attach) throw new ConflictException('Missing approval');
              await internal.attach(tx, order.id, checkoutVat);
            }
            return order;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 },
        );
        // Both dispatchers deduplicate by order ID, including retries after a disconnect.
        const posting =
          result.paymentMethod === 'room_charge'
            ? await this.pmsService.postFolio(result.id)
            : null;
        if (result.status === 'placed') {
          await this.realtime?.publishPlacedOrder(result.id);
          await this.printers?.enqueueOrder(result.id);
        }
        const { id, number, totalMinor, currency } = result;
        return {
          id,
          number,
          dailyNumber: result.dailyNumber ?? undefined,
          totalMinor,
          currency,
          placedBy: actor.name,
          paymentMethod: result.paymentMethod,
          status: result.status,
          folioPosted: Boolean(posting && 'status' in posting && posting.status === 'posted'),
        };
      } catch (error) {
        if (error instanceof AssistedReview) return error.quote;
        if (
          attempt >= 4 ||
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2034', 'P2002'].includes(error.code)
        )
          throw error;
      }
    }
  }

  private async createOrder(
    tx: Prisma.TransactionClient,
    guestSessionId: string,
    input: PlaceOrderInput,
    idempotencyKey: string,
    requestHash: string,
    verifiedStayId: string | null,
    assisted?: {
      actor: StaffUserData;
      waiverReason?: string;
      internal?: boolean;
      requestedAt?: Date;
      repeatDraft?: AssistedPlacement;
      offline?: boolean;
      expectedTotal: number | undefined;
      verification?: string;
    },
  ) {
    const duplicate = await tx.order.findUnique({
      where: { idempotencyKey },
      include: { items: true },
    });
    if (duplicate) {
      await this.assertIdempotentOrder(duplicate, guestSessionId, requestHash);
      return {
        order: duplicate,
        checkoutVat: { taxMinor: duplicate.taxMinor, appliedVatRate: duplicate.appliedVatRate },
      };
    }

    const cart = await tx.cart.findUnique({
      where: { id: input.cartId },
      include: {
        items: { orderBy: { id: 'asc' } },
        guestSession: true,
        outlet: { include: { property: { include: { outlets: roomPricingOutlets } } } },
      },
    });
    if (!cart || cart.guestSessionId !== guestSessionId || cart.status !== 'open') {
      throw new BadRequestException({
        error: { code: 'INVALID_CART', message: 'Cart not found or already placed' },
      });
    }
    if (
      !assisted?.internal &&
      ((input.directChannel && (assisted || input.paymentMethod !== 'card')) ||
        !available(
          cart.outlet.property,
          cart.outletId,
          assisted ? await staffSurface(tx, assisted.actor) : 'guest',
        ).includes(input.directChannel ?? input.paymentMethod))
    ) {
      throw new ConflictException(
        'This payment method has been disabled. Refresh checkout and choose an available method.',
      );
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
      if (cart.guestSession.roomId)
        await tx.$queryRaw`SELECT id FROM rooms WHERE id=${cart.guestSession.roomId} FOR UPDATE`;
      const activeStay = verifiedStayId
        ? await tx.roomStay.findFirst({
            where: {
              id: verifiedStayId,
              canCharge: true,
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
    const { orderItems, activeWindow, campaignLines } = await this.priceLines(
      tx,
      cart,
      fulfilmentAt,
      input.allergenAcknowledgements,
      assisted?.actor,
    );
    const channel = assisted
      ? 'staff'
      : cart.guestSession.orderChannel === 'guest_app'
        ? 'guest_app'
        : 'guest_qr';
    const promotion =
      assisted?.internal || assisted?.offline
        ? undefined
        : await quotePromotion(
            tx,
            {
              propertyId: cart.outlet.propertyId,
              outletId: cart.outletId,
              timeZone: cart.outlet.property.timeZone,
              channel,
              code: cart.promoCode,
              at: new Date(),
            },
            campaignLines,
          );
    const winner = promotion?.winner;
    if (
      input.expectedPromotionId !== undefined &&
      input.expectedPromotionId !== (winner?.detail.id ?? null)
    )
      this.cartConflict('TOTAL_CHANGED', 'The promotion changed. Review the updated order total.');
    if (winner) {
      orderItems.forEach((item, index) => {
        const line = campaignLines[index]!;
        item.linePriceMinor = line.listMinor - winner.allocations[index]!;
        item.unitPriceMinor = Math.round(item.linePriceMinor / item.quantity);
        item.menuItemSnapshot = {
          ...snapshot(item.menuItemSnapshot as Prisma.JsonValue),
          price: item.unitPriceMinor,
          listLinePriceMinor: line.listMinor,
          discountMinor: winner.allocations[index]!,
          promotionCampaignId: winner.detail.id,
          promotionName: winner.detail.name,
        };
      });
    }
    const basePolicy = this.pricing.policyFrom(
      cart.outlet.property,
      cart.outletId,
      !!cart.guestSession.roomId,
    );
    const { policy: chargePolicy, detail } = servicePolicy(
      basePolicy,
      orderItems.map((i) => serviceLine(snapshot(i.menuItemSnapshot as Prisma.JsonValue))),
      { serviceUnits: input.serviceUnits, waiverReason: assisted?.waiverReason },
      canWaive(assisted?.actor, cart.outlet.propertyId, cart.outletId),
    );
    if (detail?.waived)
      Object.assign(detail, {
        waivedMinor: Number(
          this.pricing.computeTotals(
            orderItems.map((item) => ({ linePriceMinor: item.linePriceMinor })),
            servicePolicy(
              basePolicy,
              orderItems.map((i) => serviceLine(snapshot(i.menuItemSnapshot as Prisma.JsonValue))),
              { serviceUnits: input.serviceUnits },
              false,
            ).policy,
          ).serviceCharge,
        ),
      });
    if (detail)
      for (const i of orderItems)
        i.menuItemSnapshot = {
          ...snapshot(i.menuItemSnapshot as Prisma.JsonValue),
          serviceCount: detail,
        };
    const totals = this.pricing.computeTotals(
      orderItems.map((item) => ({ linePriceMinor: item.linePriceMinor })),
      chargePolicy,
    );
    if (Number(totals.total) > 2147483647)
      this.cartConflict('ORDER_TOTAL_LIMIT', 'The order exceeds the maximum supported total.');
    if (input.expectedTotalMinor !== undefined && input.expectedTotalMinor !== Number(totals.total))
      this.cartConflict(
        'TOTAL_CHANGED',
        'The total has changed. Review the updated service charge and order total.',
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

    if (assisted) {
      if (Number(totals.total) > 2147483647)
        throw new BadRequestException('Order exceeds the supported total');
      if (assisted.expectedTotal === undefined)
        throw new AssistedReview({
          ...totals,
          ...(assisted.internal ? { ofWhichVat: '0' } : {}),
          currency: cart.outlet.property.baseCurrency,
          promotion: winner?.detail,
          promoCode: promotion?.code,
          verification: assisted.verification,
          ...(assisted.internal
            ? {
                lines: orderItems.map((i) => ({
                  name: (i.menuItemSnapshot as { name: string }).name,
                  options: (i.menuItemSnapshot as { modifierDescriptions: string[] })
                    .modifierDescriptions,
                  qty: i.quantity,
                  amount: i.linePriceMinor,
                })),
              }
            : {}),
        });
      if (Number(totals.total) !== assisted.expectedTotal)
        this.cartConflict('TOTAL_CHANGED', 'Review the updated order total');
    }
    const datePart = localDatePart(fulfilmentAt, cart.outlet.property.timeZone);
    const orderNumber = await nextOrderNumber(tx, cart.outletId, datePart, idempotencyKey);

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
    const tableId = cart.guestSession.tableId;
    let diningCheckId: string | null = null;
    if (!assisted?.internal && tableId && !input.scheduledFor) {
      await tx.$queryRaw`SELECT id FROM tables WHERE id=${tableId} FOR UPDATE`;
      const check = await tx.diningCheck.findFirst({
        where: { tableId, outletId: cart.outletId, closedAt: null },
        select: { id: true },
      });
      diningCheckId = check?.id ?? null;
    }
    // Keep the menu valuation and the service charge. Save the customer VAT basis
    // separately so a decision to pay personally can restore the original tax.
    const checkoutVat = {
      appliedVatRate: String(chargePolicy.vatRate),
      taxMinor: Number(totals.ofWhichVat),
    };
    const confirmed = assisted?.repeatDraft
      ? await checkPlacement(tx, cart.outlet.propertyId, assisted.actor.id, assisted.repeatDraft)
      : undefined;
    const order = await tx.order.create({
      data: {
        propertyId: cart.outlet.propertyId,
        outletId: cart.outletId,
        guestSessionId,
        roomId: cart.guestSession.roomId,
        roomStayId: verifiedStayId,
        tableId,
        diningCheckId,
        number: orderNumber,
        status: initialStatus,
        placedAt: assisted?.requestedAt ?? new Date(),
        scheduledFor: input.scheduledFor ? fulfilmentAt : null,
        releaseAt: input.scheduledFor
          ? new Date(fulfilmentAt.getTime() - cart.outlet.leadTimeMinutes * 60_000)
          : null,
        subtotalMinor: subtotal,
        ...(assisted?.internal ? { appliedVatRate: '0', taxMinor: 0 } : checkoutVat),
        serviceChargeMinor: Number(totals.serviceCharge),
        posCollection:
          input.paymentMethod === 'manual_pos' ? cart.outlet.property.posCollection : null,
        ...(input.paymentMethod === 'manual_transfer' && cart.outlet.property.transferAccount
          ? { transferAccount: cart.outlet.property.transferAccount as Prisma.InputJsonValue }
          : {}),
        serviceChargeIsFixed: chargePolicy.fixedChargeMinor !== undefined,
        totalMinor: Number(totals.total),
        currency: cart.outlet.property.baseCurrency,
        trackCashCollection: !assisted?.internal,
        directChannel: input.directChannel,
        paymentMethod: assisted?.internal ? 'owner_internal' : input.paymentMethod,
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
    if (assisted && confirmed)
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: assisted.actor.id,
          propertyId: cart.outlet.propertyId,
          targetType: 'order',
          targetId: order.id,
          action: 'order.repeat_confirmed',
          after: { related: confirmed },
        },
      });

    if (winner) await bookPromotion(tx, winner, order, channel);
    await routeItems(tx, order.id, undefined, assisted?.actor.id);
    if (assisted?.waiverReason)
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: assisted.actor.id,
          propertyId: cart.outlet.propertyId,
          action: 'order.service_charge_waived',
          targetType: 'order',
          targetId: order.id,
          reason: assisted.waiverReason,
          before: { policy: { ...basePolicy }, units: input.serviceUnits ?? null },
          after: { serviceChargeMinor: 0 },
        },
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
        actorType: assisted ? 'staff' : 'guest',
        actorId: assisted?.actor.id ?? guestSessionId,
        note: assisted?.internal
          ? 'Executive order requested by ' + assisted.actor.name
          : assisted
            ? 'Placed on behalf of guest by ' + assisted.actor.name
            : undefined,
        revision: 1,
      },
    });
    const cartUpdate = await tx.cart.updateMany({
      where: { id: cart.id, status: 'open' },
      data: { status: 'placed', scheduledFor: input.scheduledFor ? fulfilmentAt : null },
    });
    if (cartUpdate.count !== 1) this.revisionConflict();
    if (cart.outlet.property.collectionPolicy)
      await assignAtPlacement(
        tx,
        order,
        cart.outlet.property,
        assisted ? await staffSurface(tx, assisted.actor) : 'guest',
        assisted?.actor.id,
      );
    return { order, checkoutVat };
  }

  async announceTransfer(orderId: string, source: string, revision: number) {
    this.realtime?.emitOrderUpdated(source, { orderId, revision, amendment: true });
    await this.realtime
      ?.publishPlacedOrder(orderId)
      .catch(() => Logger.warn('Outlet transfer notification delayed', 'OrderService'));
  }

  async changeUnpaid(actor: StaffUserData, outletId: string, reference: string, input: Edit) {
    const result = await this.prisma
      .$transaction(
        async (tx) => {
          // Cash and manual settlements lock this same row. Read payment relations only
          // after acquiring it, so a collection committed during the wait is visible.
          if (input.expectedTotalMinor !== undefined) {
            const target = await tx.order.findFirst({
              where: {
                ...(await guestDocumentScope(tx, actor, outletId, reference)),
                OR: [{ id: reference }, { number: reference }],
              },
              select: { id: true },
            });
            if (!target) throw new NotFoundException('Order unavailable in this outlet.');
            await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${target.id} FOR UPDATE`;
            reference = target.id;
          }
          const order = await editableOrder(tx, actor, outletId, reference);
          // Cross-outlet receipt access applies only to the linked bill. All
          // pricing, stock movements and audit entries use the selling outlet.
          outletId = order.outletId;
          const { id, revision, outlet, propertyId, currency } = order;
          if (input.additions.length && !takesOrders(actor, propertyId, outletId))
            throw new ForbiddenException('Only operational order takers can add items.');
          if (revision !== input.revision) this.revisionConflict();
          const reduced = new Map(input.reductions.map((i) => [i.id, i.remaining]));
          if (
            reduced.size !== input.reductions.length ||
            [...reduced.keys()].some((key) => !order.items.some((i) => i.id === key))
          )
            throw new BadRequestException('Choose each original line once.');
          if (
            (!outlet.isAcceptingOrders && input.additions.length) ||
            currency !== outlet.property.baseCurrency
          )
            throw new ConflictException('The outlet is paused or the currency changed.');
          const now = new Date();
          const { activeWindow, orderItems } = await this.priceLines(
            tx,
            {
              outlet,
              outletId,
              guestSession: order.guestSession ?? { deviceLanguage: 'en', dietaryPref: null },
              items: input.additions.map((i) => ({
                ...i,
                // Each addition is a new order line, even for repeat servings of one product.
                id: randomUUID(),
                allergenAcknowledgements: [],
                linePriceMinor: i.unitPriceMinor * i.quantity,
              })),
            },
            order.scheduledFor && order.scheduledFor > now ? order.scheduledFor : now,
            [],
            actor,
          );
          if (orderItems.some((i) => snapshot(i.menuItemSnapshot as Prisma.JsonValue).serviceType))
            throw new ConflictException('Create a separate order for hotel services.');
          const lines = order.items.flatMap((i) => {
            const remaining = reduced.get(i.id);
            if (remaining === undefined) return [{ linePriceMinor: i.linePriceMinor }];
            if (
              snapshot(i.menuItemSnapshot).serviceType ||
              !canReduce(order.status, i.status) ||
              remaining >= i.quantity ||
              i.unitPriceMinor * i.quantity !== i.linePriceMinor
            )
              throw new ConflictException(
                'Only unprepared items can be reduced. Use Add for more units.',
              );
            return remaining ? [{ linePriceMinor: i.unitPriceMinor * remaining }] : [];
          });
          lines.push(...orderItems.map((i) => ({ linePriceMinor: i.linePriceMinor })));
          if (!lines.length || lines.length > 50)
            throw new BadRequestException(
              'Keep 1–50 lines. Use cancellation to remove the entire order.',
            );
          const kept = order.items.filter((i) => reduced.get(i.id) !== 0);
          const chargeLines = [
            ...kept.map((i) => {
              const s = snapshot(i.menuItemSnapshot);
              return serviceLine({
                ...s,
                categoryId: 'categoryId' in s ? s.categoryId : i.outletMenuItem.menuItem.categoryId,
              });
            }),
            ...orderItems.map((i) => serviceLine(snapshot(i.menuItemSnapshot as Prisma.JsonValue))),
          ];
          const prior = snapshot(order.items[0]!.menuItemSnapshot).serviceCount as
            { units?: number; waived?: boolean } | undefined;
          if (prior?.waived && !canWaive(actor, propertyId, outletId))
            throw new ConflictException('A manager must review an exempt order.');
          const { policy, detail } = servicePolicy(
            this.pricing.policyFrom(outlet.property, outletId, !!order.roomId),
            chargeLines,
            input,
            canWaive(actor, propertyId, outletId),
          );
          if (
            !input.reductions.length &&
            !input.additions.length &&
            !input.waiverReason &&
            !prior?.waived &&
            prior?.units === input.serviceUnits
          )
            throw new BadRequestException('Make a change first.');
          if (detail?.waived)
            Object.assign(detail, {
              waivedMinor: Number(
                this.pricing.computeTotals(
                  lines,
                  servicePolicy(
                    this.pricing.policyFrom(outlet.property, outletId, !!order.roomId),
                    chargeLines,
                    { serviceUnits: input.serviceUnits },
                    false,
                  ).policy,
                ).serviceCharge,
              ),
            });
          const totals = this.pricing.computeTotals(lines, policy);
          const subtotalMinor = Number(totals.itemsSubtotal),
            totalMinor = Number(totals.total);
          if (
            totalMinor <= 0 ||
            totalMinor > 2147483647 ||
            subtotalMinor < (activeWindow?.minOrderAmount ?? outlet.minOrderAmount ?? 0) ||
            subtotalMinor > (activeWindow?.maxOrderAmount ?? outlet.maxOrderAmount ?? 2147483647)
          )
            throw new ConflictException('The new total is outside the outlet order limits.');
          const values = {
            subtotalMinor,
            totalMinor,
            taxMinor: Number(totals.ofWhichVat),
            serviceChargeMinor: Number(totals.serviceCharge),
            appliedVatRate: String(policy.vatRate),
            serviceChargeIsFixed: policy.fixedChargeMinor !== undefined,
          };
          const response = {
            ...values,
            number: order.number,
            currency,
            id,
            status: order.status,
            revision,
            session: order.guestSessionId,
            propertyId,
          };
          if (input.expectedTotalMinor === undefined) return response;
          if (input.expectedTotalMinor !== totalMinor)
            this.cartConflict('TOTAL_CHANGED', 'The total has changed. Review it again.');
          const changed = await tx.order.updateMany({
            where: { id, revision },
            data: { ...values, revision: { increment: 1 }, financialRevision: { increment: 1 } },
          });
          if (!changed.count) this.revisionConflict();
          // Release reservations against their original balance. Retained units keep their original price and options.
          for (const i of order.items) {
            const remaining = reduced.get(i.id);
            if (remaining === undefined) continue;
            await settleStockReservation(tx, i.id, 'release', actor.id, input.reason);
            await tx.orderItem.delete({ where: { id: i.id } });
            if (remaining) {
              const original = retainedSnapshot(i.menuItemSnapshot);
              orderItems.push({
                outletMenuItem: { connect: { id: i.outletMenuItemId } },
                status: i.status,
                quantity: remaining,
                unitPriceMinor: i.unitPriceMinor,
                linePriceMinor: remaining * i.unitPriceMinor,
                menuItemSnapshot: {
                  ...original,
                  discountMinor: Math.round(
                    (Number(original.discountMinor ?? 0) * remaining) / i.quantity,
                  ),
                },
              });
            }
          }
          for (const i of kept)
            if (!reduced.has(i.id) && (detail || prior)) {
              await tx.orderItem.update({
                where: { id: i.id },
                data: {
                  menuItemSnapshot: { ...snapshot(i.menuItemSnapshot), serviceCount: detail },
                },
              });
            }
          const addedLines = [];
          for (const data of orderItems) {
            if (detail || prior)
              data.menuItemSnapshot = {
                ...snapshot(data.menuItemSnapshot as Prisma.JsonValue),
                serviceCount: detail,
              };
            const line = await tx.orderItem.create({
              data: { ...data, order: { connect: { id } } },
            });
            addedLines.push(line);
          }
          await tx.orderEvent.create({
            data: {
              orderId: id,
              revision: revision + 1,
              actorType: 'staff',
              actorId: actor.id,
              fromStatus: order.status,
              toStatus: order.status,
              note: 'Unpaid order edited',
            },
          });
          await routeItems(tx, id, { actor, reason: input.reason });
          for (const line of addedLines)
            await reserveStockLine(tx, order, line.outletMenuItemId, line.id, line.quantity);
          const items = await tx.orderItem.findMany({ where: { orderId: id } });
          const audit = await tx.auditLog.create({
            data: {
              actorType: 'staff',
              actorId: actor.id,
              propertyId,
              action: 'order.unpaid_edited',
              targetType: 'order',
              targetId: id,
              reason: input.reason,
              before: {
                revision,
                subtotalMinor: order.subtotalMinor,
                totalMinor: order.totalMinor,
                taxMinor: order.taxMinor,
                serviceChargeMinor: order.serviceChargeMinor,
                items: order.items,
              },
              after: {
                ...values,
                revision: revision + 1,
                items,
                waiverReason: input.waiverReason ?? null,
              },
            },
          });
          await enqueueChanges(tx, outletId, id, revision + 1, audit.id, order.items, items);
          return { ...response, revision: revision + 1 };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 },
      )
      .catch((error) => {
        if (error?.code === 'P2034') this.revisionConflict();
        throw error;
      });
    const { session, propertyId, ...view } = result;
    if (input.expectedTotalMinor !== undefined) {
      const message = {
        orderId: view.id,
        status: view.status,
        revision: view.revision,
        amendment: true,
      };
      this.realtime?.emitOrderUpdated(outletId, message);
      if (session) this.realtime?.emitOrderStatus(session, propertyId, outletId, message);
    }
    return view;
  }

  private async priceLines(
    tx: Prisma.TransactionClient,
    cart: {
      outlet: Prisma.OutletGetPayload<{ include: { property: true } }>;
      outletId: string;
      guestSession: Pick<GuestSession, 'deviceLanguage' | 'dietaryPref'>;
      items: Pick<
        CartItem,
        | 'id'
        | 'outletMenuItemId'
        | 'quantity'
        | 'selectedModifiers'
        | 'notes'
        | 'allergenAcknowledgements'
        | 'unitPriceMinor'
        | 'linePriceMinor'
      >[];
    },
    fulfilmentAt: Date,
    acknowledged: string[],
    assisted?: StaffUserData,
  ) {
    const activeWindow = resolveOutletDaypartWindow(
      cart.outlet,
      cart.outlet.property.timeZone,
      fulfilmentAt,
    );
    const activeDaypart = activeWindow?.daypart ?? 'all_day';
    const preferences = this.preferences(cart.guestSession.dietaryPref);
    const checkoutAcknowledgements = new Set(acknowledged);
    const orderItems: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    const campaignLines: CampaignLine[] = [];

    const rule = assisted
      ? await posRule(tx, cart.outlet.propertyId, cart.outletId, assisted)
      : null;
    for (const cartItem of cart.items) {
      const menuItem = await tx.outletMenuItem.findFirst({
        where: { id: cartItem.outletMenuItemId, outletId: cart.outletId },
        include: {
          menuItem: {
            include: {
              category: true,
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
        (rule &&
          !rule.order.includes(
            hotelService(menuItem.menuItem.sourceData)
              ? 'services'
              : menuSection(menuItem.menuItem),
          )) ||
        (assisted &&
          !!hotelService(menuItem.menuItem.sourceData) &&
          Number(menuItem.priceMinor) === 0) ||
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

      const sellingPrice = effectivePriceMinor(
        menuItem,
        cart.outlet.property.timeZone,
        fulfilmentAt,
      );
      if (hotelService(menuItem.menuItem.sourceData) && sellingPrice <= 0)
        this.cartConflict(
          'ITEM_UNAVAILABLE',
          'Send complimentary services as a request',
          cartItem.id,
        );
      const currentPrice = this.pricing.computeLinePrice(
        sellingPrice,
        cartItem.quantity,
        selected.deltas,
      );
      if (
        currentPrice.unitPriceMinor !== cartItem.unitPriceMinor ||
        currentPrice.linePriceMinor !== cartItem.linePriceMinor
      ) {
        this.cartConflict('PRICE_CHANGED', 'An item or modifier price has changed', cartItem.id);
      }

      const section = hotelService(menuItem.menuItem.sourceData)
        ? 'services'
        : menuSection(menuItem.menuItem);
      campaignLines.push({
        menuItemId: menuItem.menuItemId,
        section,
        listMinor:
          currentPrice.linePriceMinor +
          Math.max(0, menuItem.priceMinor - sellingPrice) * cartItem.quantity,
        saleMinor: currentPrice.linePriceMinor,
      });
      const language = cart.guestSession.deviceLanguage;
      const translation = menuItem.menuItem.translations.find(
        (entry) => entry.language === language || entry.language === language.split('-')[0],
      );
      const baseName = menuItem.menuItem.baseNameI18n as Record<string, string>;
      orderItems.push({
        ...(assisted ? { id: cartItem.id } : {}),
        outletMenuItem: { connect: { id: cartItem.outletMenuItemId } },
        menuItemSnapshot: {
          discountMinor: Math.max(0, menuItem.priceMinor - sellingPrice) * cartItem.quantity,
          categoryId: menuItem.menuItem.categoryId,
          kitchenStation: menuItem.kitchenStation,
          serviceType: hotelService(menuItem.menuItem.sourceData) ?? null,
          menuSection: section,

          name: translation?.name ?? baseName[language] ?? baseName.en ?? 'Unknown',
          imageUrl: menuItem.menuItem.imageUrl,
          allergenTags:
            cart.outlet.property.allergensEnabled === false ? [] : menuItem.menuItem.allergenTags,
          dietaryTags: menuItem.menuItem.dietaryTags,
          modifiers: cartItem.selectedModifiers,
          modifierDescriptions: (cartItem.selectedModifiers as SelectedModifier[]).map(
            (selected) => {
              const group = menuItem.menuItem.modifierGroups.find(
                (entry) => entry.id === selected.groupId,
              )!;
              const option = group.options.find((entry) => entry.id === selected.optionId)!;
              const labels = objectRecord(option.nameI18n);
              const label = labels[language] ?? labels[language.split('-')[0]!] ?? labels.en;
              return `${selected.qty} × ${typeof label === 'string' ? label : 'Selected option'}`;
            },
          ),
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

    return { orderItems, activeWindow, campaignLines };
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
    const sum = (rows?: { amountMinor: number }[]) =>
      rows?.reduce((total, entry) => total + entry.amountMinor, 0) ?? 0;
    const paid = (capturedMinor ?? 0) + sum(order.cashCollections) - sum(order.cashPayouts);
    const credited = sum(order.managerActions);
    return {
      order: {
        directChannel: order.directChannel ?? undefined,
        posCollection: order.posCollection,
        transferAccount: order.transferAccount,
        id: order.id,
        number: order.number,
        dailyNumber: order.dailyNumber ?? undefined,
        paymentMethod: order.paymentMethod,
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
              capturedMinor: String(paid),
              outstandingMinor: String(
                Math.max(0, order.totalMinor - paid - credited - sum(order.pmsPostings)),
              ),
              partCount: (paymentLedger?.length ?? 0) + (order.cashCollections?.length ?? 0),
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

// Returning the review through a transaction rollback also discards its temporary cart and context.
class AssistedReview extends Error {
  constructor(
    readonly quote: ReturnType<PricingService['computeTotals']> & {
      currency: string;
      verification?: string;
      promotion?: CampaignDiscount;
      promoCode?: PromoCodeState;
      lines?: unknown;
    },
  ) {
    super('Review complete');
  }
}

type IssuingHotel = { name: string; branding: unknown; receiptRegistration: string | null };

function receiptIssuer(property: IssuingHotel) {
  const details = storedBrand(property).identity;
  return { printedName: details.displayName, registration: property.receiptRegistration, details };
}

// Both the guest download option and VAT reprints use the original supplier snapshot.
function invoiceIssuer(order: {
  property: IssuingHotel;
  financialRevision: number;
  firsRecords: Array<{ invoiceRevision: number; payload: Prisma.JsonValue }>;
}) {
  const record = order.firsRecords.find((f) => f.invoiceRevision === order.financialRevision);
  const supplier = objectRecord(record?.payload ?? null);
  const contact = BrandIdentitySchema.safeParse(supplier.contact);
  return {
    printedName:
      typeof supplier.merchantName === 'string'
        ? supplier.merchantName
        : invoiceName(order.property),
    registration:
      typeof supplier.registration === 'string'
        ? supplier.registration
        : order.property.receiptRegistration,
    details: contact.success ? contact.data : storedBrand(order.property).identity,
  };
}
