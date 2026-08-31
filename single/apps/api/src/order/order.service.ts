import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PricingService } from '../cart/pricing.service.js';
import type { Prisma } from '@prisma/client';

/** Valid order status transitions per 04-user-flows.md §3. */
export const VALID_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  cart_pending: ['placed'],
  placed: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'partial_void', 'cancelled'],
  ready: ['out_for_delivery', 'partial_void'],
  out_for_delivery: ['delivered'],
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
  private readonly logger = new Logger(OrderService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricing: PricingService,
  ) {}

  /**
   * POST /orders — Place an order from a validated cart (FR-OL-001).
   * Snapshots menu items, computes pricing, creates order + events.
   */
  async placeOrder(
    guestSessionId: string,
    input: {
      cartId: string;
      paymentMethod: string;
      scheduledFor?: string | null;
      allergenAcknowledgements?: string[];
      buyer?: { tin: string; name: string } | null;
      notify?: { smsOptIn: boolean; phone?: string | null; consentVersion: string } | null;
    },
    idempotencyKey?: string,
  ) {
    // Idempotency check (FR-PA-004)
    if (idempotencyKey) {
      const existing = await this.prisma.order.findFirst({
        where: { idempotencyKey, guestSessionId },
        include: { items: true },
      });
      if (existing) return this.formatOrderResponse(existing);
    }

    // Load cart
    const cart = await this.prisma.cart.findUnique({
      where: { id: input.cartId },
      include: {
        items: {
          include: {
            // We need menu item data for snapshot
          },
        },
        guestSession: true,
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

    // Load outlet to get property
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: cart.outletId },
    });
    if (!outlet)
      throw new NotFoundException({
        error: { code: 'OUTLET_NOT_FOUND', message: 'Outlet not found' },
      });
    if (!outlet.isAcceptingOrders) {
      throw new BadRequestException({
        error: { code: 'OUTLET_PAUSED', message: outlet.pausedReason ?? 'Ordering is paused' },
      });
    }

    // Build order items with snapshots
    const orderItems: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    for (const cartItem of cart.items) {
      const omi = await this.prisma.outletMenuItem.findFirst({
        where: { id: cartItem.outletMenuItemId, outletId: cart.outletId },
        include: {
          menuItem: { include: { translations: true } },
          availability86s: {
            where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          },
        },
      });

      if (!omi || omi.availability86s.length > 0) {
        throw new BadRequestException({
          error: {
            code: 'ITEM_86D',
            message: `Item ${cartItem.outletMenuItemId} is no longer available`,
          },
        });
      }

      const baseName = omi.menuItem.baseNameI18n as Record<string, string>;
      const translation = omi.menuItem.translations[0];

      orderItems.push({
        outletMenuItemId: cartItem.outletMenuItemId,
        menuItemSnapshot: {
          name: translation?.name ?? baseName?.en ?? 'Unknown',
          allergenTags: omi.menuItem.allergenTags,
          dietaryTags: omi.menuItem.dietaryTags,
          modifiers: cartItem.selectedModifiers,
          price: cartItem.unitPriceMinor,
        },
        quantity: cartItem.quantity,
        unitPriceMinor: cartItem.unitPriceMinor,
        linePriceMinor: cartItem.linePriceMinor,
        status: 'pending',
      });
    }

    // Compute totals
    const totals = this.pricing.computeTotals(
      orderItems.map((i) => ({ linePriceMinor: i.linePriceMinor })),
    );

    // Generate human-readable order number (per outlet/day sequence)
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const count = await this.prisma.order.count({
      where: {
        outletId: cart.outletId,
        placedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      },
    });
    const orderNumber = `${today}-${String(count + 1).padStart(4, '0')}`;

    // Create order in a transaction
    const order = await this.prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          propertyId: outlet.propertyId,
          outletId: cart.outletId,
          guestSessionId,
          roomId: cart.guestSession.roomId,
          tableId: cart.guestSession.tableId,
          number: orderNumber,
          status: 'placed',
          placedAt: new Date(),
          subtotalMinor: Number(totals.itemsSubtotal),
          taxMinor: Number(totals.ofWhichVat),
          serviceChargeMinor: Number(totals.serviceCharge),
          totalMinor: Number(totals.total),
          currency: 'NGN',
          paymentMethod: input.paymentMethod,
          deliveryEtaSeconds: outlet.leadTimeMinutes * 60,
          idempotencyKey: idempotencyKey ?? null,
          items: {
            create: orderItems,
          },
        },
        include: { items: true },
      });

      // Write initial OrderEvent
      await tx.orderEvent.create({
        data: {
          orderId: newOrder.id,
          fromStatus: null,
          toStatus: 'placed',
          actorType: 'guest',
          actorId: guestSessionId,
          revision: 1,
        },
      });

      // Mark cart as placed
      await tx.cart.update({
        where: { id: cart.id },
        data: { status: 'placed' },
      });

      return newOrder;
    });

    // Handle SMS consent if provided (FR-GS-008)
    if (input.notify?.smsOptIn && input.notify.phone) {
      await this.prisma.consentRecord.create({
        data: {
          guestSessionId,
          scope: 'sms',
          granted: true,
          version: input.notify.consentVersion,
        },
      });
      // Store encrypted phone (simplified — production uses real encryption)
      const retentionDays = 30;
      await this.prisma.guestSession.update({
        where: { id: guestSessionId },
        data: {
          notifyPhoneEnc: input.notify.phone,
          notifyPhonePurgeAt: new Date(Date.now() + retentionDays * 86400000),
        },
      });
    }

    this.logger.log(`Order ${order.number} placed for outlet ${cart.outletId}`);

    return this.formatOrderResponse(order);
  }

  /** Transition an order's status (FR-OL-002). */
  async transitionStatus(
    orderId: string,
    newStatus: string,
    actorType: string,
    actorId?: string,
    note?: string,
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order)
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });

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

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: {
          status: newStatus,
          revision: newRevision,
          ...(timestampField ? { [timestampField]: new Date() } : {}),
          ...(newStatus === 'cancelled' ? { cancelReason: note } : {}),
        },
        include: { items: true },
      });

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

      return updatedOrder;
    });

    return this.formatOrderResponse(updated);
  }

  async cancelByGuest(orderId: string, guestSessionId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, guestSessionId },
    });
    if (!order) {
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });
    }

    return this.transitionStatus(orderId, 'cancelled', 'guest', guestSessionId, 'Guest cancelled');
  }

  /** GET /orders/:id — order detail (FR-PE-001). */
  async getOrder(orderId: string, guestSessionId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, events: { orderBy: { createdAt: 'asc' } } },
    });
    if (!order || (guestSessionId && order.guestSessionId !== guestSessionId)) {
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });
    }
    return this.formatOrderResponse(order);
  }

  /** POST /orders/:id/tip — add tip post-delivery (FR-PA-006). */
  async addTip(orderId: string, tipMinor: number, guestSessionId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.guestSessionId !== guestSessionId) {
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });
    }

    if (!Number.isSafeInteger(tipMinor) || tipMinor < 0) {
      throw new BadRequestException({
        error: { code: 'INVALID_TIP', message: 'Tip must be a non-negative integer' },
      });
    }

    if (order.status !== 'delivered' && order.status !== 'completed') {
      throw new BadRequestException({
        error: { code: 'NOT_DELIVERED', message: 'Tip can only be added after delivery' },
      });
    }

    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        tipMinor,
        totalMinor: order.totalMinor + tipMinor - (order.tipMinor ?? 0),
      },
    });
  }

  /** List orders by session. */
  async listBySession(guestSessionId: string) {
    return this.prisma.order.findMany({
      where: { guestSessionId },
      include: { items: true },
      orderBy: { placedAt: 'desc' },
    });
  }

  private formatOrderResponse(order: any) {
    return {
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        revision: order.revision,
        currency: order.currency,
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          name: item.menuItemSnapshot?.name ?? 'Unknown',
          quantity: item.quantity,
          lineMinor: String(item.linePriceMinor),
          status: item.status,
        })),
        totalsMinor: {
          itemsSubtotal: String(order.subtotalMinor),
          ofWhichVat: String(order.taxMinor),
          serviceCharge: String(order.serviceChargeMinor),
          gratuity: order.tipMinor ? String(order.tipMinor) : null,
          total: String(order.totalMinor),
        },
      },
      etaSeconds: order.deliveryEtaSeconds ?? 0,
      status: order.status,
    };
  }

  private getTimestampField(status: string): string | null {
    switch (status) {
      case 'accepted':
        return 'acceptedAt';
      case 'ready':
        return 'readyAt';
      case 'out_for_delivery':
        return 'outAt';
      case 'delivered':
        return 'deliveredAt';
      case 'cancelled':
        return 'cancelledAt';
      default:
        return null;
    }
  }
}
