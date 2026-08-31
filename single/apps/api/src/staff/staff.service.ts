import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { OrderService } from '../order/order.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { PaymentService } from '../payment/payment.service.js';
import { PmsService } from '../pms/pms.service.js';

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly orderService: OrderService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly payments: PaymentService,
    private readonly pms: PmsService,
  ) {}

  async getAccessibleOutlets(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    const groupWide = user.roleAssignments.some((assignment) => assignment.role === 'group_admin');
    const propertyWideIds = user.roleAssignments
      .filter((assignment) => !assignment.outletId)
      .map((assignment) => assignment.propertyId);
    const outletIds = user.roleAssignments
      .map((assignment) => assignment.outletId)
      .filter((id): id is string => Boolean(id));
    return this.prisma.outlet.findMany({
      where: groupWide
        ? undefined
        : { OR: [{ id: { in: outletIds } }, { propertyId: { in: propertyWideIds } }] },
      select: {
        id: true,
        propertyId: true,
        nameI18n: true,
        isAcceptingOrders: true,
        pausedReason: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  // ─── Kitchen KDS (FR-KT-001..010) ───

  /** GET /staff/outlet/:id/kds — active tickets excluding synthetic (FR-KT-010). */
  async getKdsTickets(outletId: string) {
    return this.prisma.order.findMany({
      where: {
        outletId,
        isSynthetic: false,
        status: { in: ['placed', 'accepted', 'preparing'] },
      },
      include: {
        items: {
          include: {
            outletMenuItem: {
              select: {
                availability86s: {
                  where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
                  select: { id: true, reason: true, expiresAt: true },
                },
              },
            },
          },
        },
        events: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { placedAt: 'asc' },
    });
  }

  /** POST /staff/orders/:id/accept — accept ticket (FR-KT-003). */
  async acceptOrder(orderId: string, actorId: string) {
    const order = await this.orderService.transitionStatus(orderId, 'accepted', 'kitchen', actorId);

    // Compute ETA from outlet lead time
    const dbOrder = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (dbOrder?.guestSessionId) {
      this.realtime.emitOrderStatus(dbOrder.guestSessionId, dbOrder.propertyId, dbOrder.outletId, {
        orderId,
        status: 'accepted',
        revision: dbOrder.revision,
        etaSeconds: dbOrder.deliveryEtaSeconds ?? 0,
      });
      this.realtime.emitEtaUpdate(dbOrder.guestSessionId, {
        orderId,
        etaSeconds: dbOrder.deliveryEtaSeconds ?? 0,
      });
      void this.notifications.sendSmsToGuest(
        dbOrder.guestSessionId,
        `Order ${dbOrder.number} confirmed. Estimated time ${Math.ceil((dbOrder.deliveryEtaSeconds ?? 0) / 60)} minutes.`,
      );
    }

    if (dbOrder) this.realtime.emitOrderUpdated(dbOrder.outletId, order);

    return order;
  }

  /** POST /staff/orders/:id/reject — reject with mandatory reason (FR-KT-009). */
  async rejectOrder(orderId: string, actorId: string, reason: string) {
    if (!reason || reason.trim().length === 0) {
      throw new BadRequestException({
        error: { code: 'REASON_REQUIRED', message: 'Mandatory reason required for rejection' },
      });
    }

    const financial = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: { where: { status: 'captured' } } },
    });
    if (!financial || financial.status !== 'placed') {
      throw new BadRequestException('Only a newly placed ticket can be rejected');
    }
    for (const payment of financial.payments) {
      await this.payments.refund(payment.id, undefined, `kds-reject:${orderId}:${payment.id}`);
    }
    const folioReversal = await this.pms.reverseFolio(orderId);

    const order = await this.orderService.transitionStatus(
      orderId,
      'cancelled',
      'kitchen',
      actorId,
      reason,
    );

    await this.audit.log({
      actorId,
      actorType: 'kitchen',
      action: 'order.rejected',
      targetType: 'order',
      targetId: orderId,
      after: {
        reason,
        paymentRefunds: financial.payments.length,
        folioReversal,
      },
    });

    const dbOrder = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (dbOrder) {
      this.realtime.emitOrderCancelled(dbOrder.outletId, { orderId, reason });
      if (dbOrder.guestSessionId) {
        this.realtime.emitOrderStatus(
          dbOrder.guestSessionId,
          dbOrder.propertyId,
          dbOrder.outletId,
          { orderId, status: 'cancelled', revision: dbOrder.revision },
        );
        void this.notifications.sendSmsToGuest(
          dbOrder.guestSessionId,
          `Order ${dbOrder.number} could not be fulfilled: ${reason}`,
        );
      }
    }

    return order;
  }

  /** PATCH /staff/orders/:id/status — advance status (FR-KT-003). */
  async advanceStatus(
    orderId: string,
    newStatus: string,
    actorId: string,
    items: Array<{ id: string; status: string }> = [],
  ) {
    if (!['preparing', 'ready'].includes(newStatus)) {
      throw new BadRequestException({
        error: { code: 'INVALID_KDS_STATUS', message: 'Kitchen may advance to preparing or ready' },
      });
    }
    if (items.length) {
      const uniqueIds = [...new Set(items.map((item) => item.id))];
      if (
        uniqueIds.length !== items.length ||
        items.some((item) => !['pending', 'preparing', 'done'].includes(item.status))
      ) {
        throw new BadRequestException({
          error: { code: 'INVALID_ITEM_STATUS', message: 'Invalid per-item status update' },
        });
      }
      const owned = await this.prisma.orderItem.count({
        where: { orderId, id: { in: uniqueIds } },
      });
      if (owned !== uniqueIds.length)
        throw new BadRequestException('Order item does not belong to ticket');
      await this.prisma.$transaction(
        items.map((item) =>
          this.prisma.orderItem.update({ where: { id: item.id }, data: { status: item.status } }),
        ),
      );
    }
    const result = await this.orderService.transitionStatus(orderId, newStatus, 'kitchen', actorId);

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (order?.guestSessionId) {
      this.realtime.emitOrderStatus(order.guestSessionId, order.propertyId, order.outletId, {
        orderId,
        status: newStatus,
        revision: order.revision,
      });
    }

    // If ready, notify runners
    if (newStatus === 'ready' && order) {
      const readyTicket = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      this.realtime.emitTicketReady(order.outletId, readyTicket);
    }
    if (order) this.realtime.emitOrderUpdated(order.outletId, result);

    return result;
  }

  async updateItemStatus(orderId: string, itemId: string, status: string, actorId: string) {
    if (!['pending', 'preparing', 'done'].includes(status)) {
      throw new BadRequestException('Invalid item status');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || !['accepted', 'preparing'].includes(order.status)) {
        throw new BadRequestException('Ticket is not active in the kitchen');
      }
      const item = await tx.orderItem.updateMany({
        where: { id: itemId, orderId },
        data: { status },
      });
      if (item.count !== 1) throw new BadRequestException('Order item not found');
      const revision = order.revision + 1;
      const changed = await tx.order.updateMany({
        where: { id: orderId, revision: order.revision },
        data: { revision },
      });
      if (changed.count !== 1) throw new BadRequestException('Ticket changed; refresh and retry');
      await tx.orderEvent.create({
        data: {
          orderId,
          fromStatus: order.status,
          toStatus: order.status,
          actorType: 'kitchen',
          actorId,
          note: `Item ${itemId} marked ${status}`,
          revision,
        },
      });
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    });
    this.realtime.emitOrderUpdated(updated.outletId, updated);
    if (updated.guestSessionId) {
      this.realtime.emitOrderStatus(updated.guestSessionId, updated.propertyId, updated.outletId, {
        orderId,
        status: updated.status,
        revision: updated.revision,
      });
    }
    return updated;
  }

  /** POST /staff/outlet-menu/:id/86 — mark item sold out (FR-KT-006). */
  async mark86(outletMenuItemId: string, reason: string, actorId: string, expiresAt?: string) {
    if (!reason?.trim()) throw new BadRequestException('86 reason is required');
    await this.prisma.availability86.deleteMany({ where: { outletMenuItemId } });
    await this.prisma.availability86.create({
      data: {
        outletMenuItemId,
        reason,
        createdBy: actorId,
        expiresAt: expiresAt ? new Date(expiresAt) : undefined,
      },
    });

    const omi = await this.prisma.outletMenuItem.findUnique({ where: { id: outletMenuItemId } });
    if (omi) {
      this.realtime.emitMenu86(omi.outletId, { outletMenuItemId, is86d: true });
    }

    await this.audit.log({
      actorId,
      actorType: 'kitchen',
      action: 'menu_item.86d',
      targetType: 'outlet_menu_item',
      targetId: outletMenuItemId,
      after: { reason, expiresAt: expiresAt ?? null },
    });

    return { outletMenuItemId, is86d: true };
  }

  /** DELETE /staff/outlet-menu/:id/86 — re-enable item (FR-KT-006). */
  async unmark86(outletMenuItemId: string, actorId?: string) {
    await this.prisma.availability86.deleteMany({ where: { outletMenuItemId } });

    const omi = await this.prisma.outletMenuItem.findUnique({ where: { id: outletMenuItemId } });
    if (omi) {
      this.realtime.emitMenu86(omi.outletId, { outletMenuItemId, is86d: false });
    }
    await this.audit.log({
      actorId,
      actorType: 'kitchen',
      action: 'menu_item.reenabled',
      targetType: 'outlet_menu_item',
      targetId: outletMenuItemId,
    });

    return { outletMenuItemId, is86d: false };
  }

  /** POST /staff/outlet/:id/pause — pause ordering (FR-MO-002). */
  async pauseOutlet(outletId: string, reason: string, actorId: string) {
    if (!reason?.trim()) throw new BadRequestException('Pause reason is required');
    await this.prisma.outlet.update({
      where: { id: outletId },
      data: { isAcceptingOrders: false, pausedReason: reason },
    });
    this.realtime.emitOutletPaused(outletId, true, reason);

    await this.audit.log({
      actorId,
      actorType: 'manager',
      action: 'outlet.paused',
      targetType: 'outlet',
      targetId: outletId,
      after: { reason },
    });

    return { outletId, paused: true, reason };
  }

  /** DELETE /staff/outlet/:id/pause — resume ordering. */
  async resumeOutlet(outletId: string, actorId: string) {
    await this.prisma.outlet.update({
      where: { id: outletId },
      data: { isAcceptingOrders: true, pausedReason: null },
    });
    this.realtime.emitOutletPaused(outletId, false);

    await this.audit.log({
      actorId,
      actorType: 'manager',
      action: 'outlet.resumed',
      targetType: 'outlet',
      targetId: outletId,
    });

    return { outletId, paused: false };
  }

  // ─── Runner (FR-RN-001..007) ───

  /** GET /staff/outlet/:id/ready-queue — tickets ready to deliver (FR-RN-001). */
  async getReadyQueue(outletId: string, runnerId: string) {
    return this.prisma.order.findMany({
      where: {
        outletId,
        isSynthetic: false,
        OR: [{ status: 'ready' }, { status: 'out_for_delivery', claimedByStaff: runnerId }],
      },
      include: { items: true },
      orderBy: { readyAt: 'asc' },
    });
  }

  /** POST /staff/orders/:id/claim — runner claims ticket (FR-RN-002). */
  async claimOrder(orderId: string, runnerId: string) {
    const claimed = await this.prisma.order.updateMany({
      where: { id: orderId, status: 'ready', claimedByStaff: null },
      data: { claimedByStaff: runnerId, claimedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new BadRequestException({
        error: { code: 'ALREADY_CLAIMED', message: 'Order is not available to claim' },
      });
    }
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    this.realtime.emitTicketClaimed(order.outletId, { orderId, runnerId });
    return this.orderService.getOrder(orderId);
  }

  /** POST /staff/orders/:id/out — mark "on the way" (FR-RN-003). */
  async markOutForDelivery(orderId: string, runnerId: string) {
    const claim = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { claimedByStaff: true },
    });
    if (claim?.claimedByStaff !== runnerId) {
      throw new BadRequestException({
        error: { code: 'RUNNER_CLAIM_REQUIRED', message: 'Claim this ticket before dispatch' },
      });
    }
    const result = await this.orderService.transitionStatus(
      orderId,
      'out_for_delivery',
      'runner',
      runnerId,
    );
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (order?.guestSessionId) {
      this.realtime.emitOrderStatus(order.guestSessionId, order.propertyId, order.outletId, {
        orderId,
        status: 'out_for_delivery',
        revision: order.revision,
      });
      this.realtime.emitRunnerAtDoor(order.guestSessionId, { orderId });
      void this.notifications.sendSmsToGuest(
        order.guestSessionId,
        `Order ${order.number} is on the way. Your runner is approaching.`,
      );
      void this.notifications.sendPushNotification(order.guestSessionId, {
        title: 'Your order is on the way',
        body: 'Your runner is approaching.',
        orderId,
        type: 'runner.at_door',
      });
    }
    return result;
  }

  /** POST /staff/orders/:id/delivered — mark delivered (FR-RN-004). */
  async markDelivered(orderId: string, runnerId: string) {
    const result = await this.orderService.transitionStatus(
      orderId,
      'delivered',
      'runner',
      runnerId,
    );

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (order?.guestSessionId) {
      this.realtime.emitOrderStatus(order.guestSessionId, order.propertyId, order.outletId, {
        orderId,
        status: 'delivered',
        revision: order.revision,
      });
      void this.notifications.sendPushNotification(order.guestSessionId, {
        title: 'Order delivered',
        body: 'Thank you. You can now add a tip from your order tracker.',
        orderId,
        type: 'tip.prompt',
      });
    }

    return result;
  }

  /** POST /staff/orders/:id/partial-void — void specific line items (FR-RN-005). */
  async partialVoid(orderId: string, itemIds: string[], reason: string, actorId: string) {
    for (const itemId of itemIds) {
      await this.prisma.orderItem.update({
        where: { id: itemId },
        data: { status: 'void', voidReason: reason },
      });
    }

    await this.audit.log({
      actorId,
      actorType: 'runner',
      action: 'order.partial_void',
      targetType: 'order',
      targetId: orderId,
      after: { voidedItems: itemIds, reason },
    });

    return this.orderService.getOrder(orderId);
  }

  // ─── Manager Ops (FR-MO-001..006) ───

  /** POST /staff/orders/:id/refund — refund/void/comp with reason (FR-MO-004). */
  async refundOrder(orderId: string, reason: string, actorId: string, amountMinor?: number) {
    if (!reason?.trim()) {
      throw new BadRequestException({
        error: { code: 'REASON_REQUIRED', message: 'Reason required for refund' },
      });
    }

    const result = await this.orderService.transitionStatus(
      orderId,
      'voided',
      'manager',
      actorId,
      reason,
    );

    await this.audit.log({
      actorId,
      actorType: 'manager',
      action: 'order.refunded',
      targetType: 'order',
      targetId: orderId,
      after: { reason, amountMinor },
    });

    return result;
  }

  /** GET /staff/property/:id/live — live overview across outlets (FR-MO-001). */
  async getLiveOverview(propertyId: string) {
    const orders = await this.prisma.order.findMany({
      where: {
        propertyId,
        isSynthetic: false,
        status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
      },
      include: { items: true },
      orderBy: { placedAt: 'asc' },
    });

    const byOutlet = new Map<string, any[]>();
    for (const o of orders) {
      const key = o.outletId;
      if (!byOutlet.has(key)) byOutlet.set(key, []);
      byOutlet.get(key)!.push(o);
    }

    return {
      propertyId,
      totalInFlight: orders.length,
      outlets: Array.from(byOutlet.entries()).map(([outletId, os]) => ({
        outletId,
        count: os.length,
        byStatus: {
          placed: os.filter((o) => o.status === 'placed').length,
          accepted: os.filter((o) => o.status === 'accepted').length,
          preparing: os.filter((o) => o.status === 'preparing').length,
          ready: os.filter((o) => o.status === 'ready').length,
          out_for_delivery: os.filter((o) => o.status === 'out_for_delivery').length,
        },
      })),
    };
  }

  /** GET /staff/outlet/:id/shift-report — end-of-shift report (FR-MO-005). */
  async getShiftReport(outletId: string, dateStr?: string) {
    const date = dateStr ? new Date(dateStr) : new Date();
    const startOfDay = new Date(date.setHours(0, 0, 0, 0));
    const endOfDay = new Date(date.setHours(23, 59, 59, 999));

    const orders = await this.prisma.order.findMany({
      where: {
        outletId,
        isSynthetic: false,
        placedAt: { gte: startOfDay, lte: endOfDay },
      },
    });

    const completed = orders.filter((o) => ['delivered', 'completed'].includes(o.status));
    const voided = orders.filter((o) => ['voided', 'cancelled'].includes(o.status));
    const totalRevenue = completed.reduce((sum, o) => sum + o.totalMinor, 0);

    // Delivery times
    const deliveryTimes = completed
      .filter((o) => o.deliveredAt && o.placedAt)
      .map((o) => (o.deliveredAt!.getTime() - o.placedAt.getTime()) / 1000);

    deliveryTimes.sort((a, b) => a - b);
    const p50 = deliveryTimes[Math.floor(deliveryTimes.length * 0.5)] ?? 0;
    const p95 = deliveryTimes[Math.floor(deliveryTimes.length * 0.95)] ?? 0;

    return {
      outletId,
      date: startOfDay.toISOString().slice(0, 10),
      totalOrders: orders.length,
      completedOrders: completed.length,
      voidedOrders: voided.length,
      totalRevenueMinor: String(totalRevenue),
      averageOrderMinor:
        completed.length > 0 ? String(Math.round(totalRevenue / completed.length)) : '0',
      voidRate: orders.length > 0 ? ((voided.length / orders.length) * 100).toFixed(1) + '%' : '0%',
      deliveryTimeP50Seconds: Math.round(p50),
      deliveryTimeP95Seconds: Math.round(p95),
    };
  }
}
