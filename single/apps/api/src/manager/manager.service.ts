import { timedBill, orderClock } from '../finance/bill-balance.js';
import { syncFullVoid } from '../support/completed-void.js';
import { financials, activeLine } from '../finance/order-financials.js';
import { modifiedOrders } from '../order/order-change-history.js';
import { discountLabelCredits, orderDiscountLabels } from '../order/discount-labels.js';
import { billPaymentState } from '../finance/bill-balance.js';
import { netCollected } from '../finance/bill-balance.js';
import { authorize, reloadActor, scopedRoles } from './transaction-policy.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import type { AnalyticsRange, CreateStaffShift, UpdateStaffShift } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { PaymentService } from '../payment/payment.service.js';
import { PmsService } from '../pms/pms.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';

type ManagerAction = 'refund' | 'void' | 'comp';

// A comp remains visible in gross service value. Voids remove the item
// from gross. For net sales, a refund settling a manager credit is one
// reduction even when both records exist on the bill.
async function reportOrders<
  T extends {
    id: string;
    totalMinor: number;
    paymentMethod: string;
    status: string;
    payments: { refundedAmountMinor: number | null }[];
  },
>(db: Pick<PrismaClient, '$queryRaw'>, orders: T[]) {
  const amounts = await financials(db, orders);
  return orders.map((order) => {
    const f = amounts.get(order.id);
    const grossMinor =
      order.paymentMethod === 'owner_internal'
        ? 0
        : Math.max(0, order.totalMinor - (f?.voidMinor ?? 0));
    const totalMinor =
      order.paymentMethod === 'owner_internal' ? 0 : (f?.netTotalMinor ?? grossMinor);
    const refunded = order.payments.reduce((n, r) => n + (r.refundedAmountMinor ?? 0), 0);
    const settled = Math.max(0, (f?.creditMinor ?? 0) - (f?.discountMinor ?? 0));
    return { ...order, grossMinor, totalMinor, extraRefundMinor: Math.max(0, refunded - settled) };
  });
}

@Injectable()
export class ManagerService {
  readonly approvalThresholdMinor: number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly payments: PaymentService,
    private readonly pms: PmsService,
    private readonly realtime: RealtimeGateway,
    config: ConfigService,
    @Optional() private readonly loyalty?: LoyaltyService,
  ) {
    const configured = config.get<number>('managerApprovalThresholdMinor') ?? 500_000;
    this.approvalThresholdMinor =
      Number.isSafeInteger(configured) && configured >= 0 ? configured : 500_000;
  }

  async requestAction(
    orderId: string,
    input: {
      action: ManagerAction;
      reason: string;
      amountMinor?: number;
      correctionLineId?: string;
      financialRevision?: number;
      stockDisposition?: string;
    },
    idempotencyKey: string,
    user: StaffUserData,
    stepUpVerified = false,
    paidOnly = false,
  ) {
    const action = input.action;
    const reason = input.reason?.trim();
    if (!['refund', 'void', 'comp'].includes(action)) {
      throw new BadRequestException({
        error: { code: 'INVALID_ACTION', message: 'Invalid action' },
      });
    }
    if (!reason || reason.length < 3 || reason.length > 500) {
      throw new BadRequestException({
        error: { code: 'REASON_REQUIRED', message: 'A reason of 3 to 500 characters is required' },
      });
    }
    if (!idempotencyKey?.trim() || idempotencyKey.length > 200) {
      throw new BadRequestException({
        error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Idempotency-Key is required' },
      });
    }

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (
      input.financialRevision !== undefined &&
      order.financialRevision !== input.financialRevision
    )
      throw new ConflictException('The bill has changed. Check the balance again.');
    if (order.paymentMethod === 'owner_internal')
      throw new ConflictException('Resolve this order through Executive Orders.');
    if (
      order.paymentMethod.startsWith('manual_') &&
      (await this.prisma.payment.count({
        where: { orderId, provider: 'hotel_manual', status: 'captured' },
      }))
    )
      throw new ConflictException(
        'This payment was confirmed manually. Finance must reconcile any bank or terminal reversal before correcting the bill.',
      );
    const line = input.correctionLineId
      ? await this.prisma.orderItem.findFirst({ where: { id: input.correctionLineId, orderId } })
      : null;
    if (
      input.correctionLineId &&
      (!line ||
        !['return', 'discard', 'none'].includes(input.stockDisposition ?? '') ||
        !['delivered', 'completed', 'completed_with_comp'].includes(order.status))
    )
      throw new BadRequestException(
        'Select a served item on this receipt and a stock disposition.',
      );
    if (input.stockDisposition && !line) throw new BadRequestException('Select a receipt item.');
    if (line && input.amountMinor !== undefined && input.amountMinor !== line.linePriceMinor)
      throw new BadRequestException('The item amount has changed.');
    const discount = await this.prisma.managerActionRequest.aggregate({
      where: { orderId, action: 'discount', status: 'completed' },
      _sum: { amountMinor: true },
    });
    const billAmount = order.totalMinor - (discount._sum.amountMinor ?? 0);
    const amountMinor = line?.linePriceMinor ?? input.amountMinor ?? billAmount;
    if (
      action === 'void' &&
      amountMinor < billAmount &&
      !line &&
      ['placed', 'partial_void'].includes(order.status)
    )
      throw new ConflictException(
        'Select the items and quantities in Manage order to void an open bill.',
      );
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > billAmount) {
      throw new BadRequestException({
        error: { code: 'INVALID_AMOUNT', message: 'Amount must be a positive order amount' },
      });
    }
    if (order.diningCheckId && order.paymentMethod === 'cash_on_delivery') {
      const [cards, rooms] = await Promise.all([
        this.prisma.payment.count({
          where: { orderId, provider: { not: 'internal_loyalty' }, status: { not: 'failed' } },
        }),
        this.prisma.pmsPosting.count({ where: { orderId, status: 'posted' } }),
      ]);
      if ((cards || rooms) && amountMinor !== order.totalMinor)
        throw new ConflictException(
          'Mixed-tender bills require a full refund to their original payment methods.',
        );
    }
    if (order.paymentMethod === 'room_charge' && amountMinor !== order.totalMinor) {
      throw new BadRequestException({
        error: {
          code: 'PARTIAL_FOLIO_REVERSAL_UNSUPPORTED',
          message: 'Room charges require a full reversal',
        },
      });
    }
    if (amountMinor >= this.approvalThresholdMinor && !stepUpVerified) {
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Fresh MFA verification is required' },
      });
    }

    const kind = action === 'void' && amountMinor < billAmount ? 'partial_void' : action;
    await authorize(this.prisma, user, order, kind, amountMinor, false, paidOnly);
    const prior = await this.prisma.managerActionRequest.findUnique({
      where: { idempotencyKey },
    });
    if (prior) {
      if (
        prior.orderId !== orderId ||
        prior.action !== action ||
        prior.reason !== reason ||
        prior.amountMinor !== amountMinor ||
        prior.correctionLineId !== (input.correctionLineId ?? null) ||
        prior.stockDisposition !== (input.stockDisposition ?? null)
      ) {
        throw new ConflictException({
          error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Key was used for a different request' },
        });
      }
      return prior;
    }

    const request = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${orderId} FOR UPDATE`;
      const fresh = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (
        fresh.financialRevision !== order.financialRevision ||
        fresh.totalMinor !== order.totalMinor ||
        fresh.status === 'cancelled' ||
        fresh.isSynthetic
      )
        throw new ConflictException('Check the current order before continuing.');
      if (paidOnly) {
        const bill = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          include: timedBill,
        });
        if (
          !stepUpVerified ||
          action !== 'void' ||
          input.correctionLineId ||
          billPaymentState(bill) !== 'paid' ||
          amountMinor !== netCollected(bill) ||
          amountMinor !== billAmount ||
          bill.payments.some((p) => p.provider === 'hotel_manual') ||
          (
            await tx.$queryRaw<
              unknown[]
            >`select 1 from split_sales where order_id=${orderId} limit 1`
          ).length
        )
          throw new ConflictException(
            'Check the full payment and use the appropriate reversal or split workflow.',
          );
      }
      const permission = await authorize(tx, user, fresh, kind, amountMinor, false, paidOnly);
      let needsSecondApproval =
        paidOnly ||
        permission.review ||
        (amountMinor >= this.approvalThresholdMinor && !permission.direct);
      const replay = await tx.managerActionRequest.findUnique({ where: { idempotencyKey } });
      if (replay) {
        if (
          replay.orderId === orderId &&
          replay.action === action &&
          replay.reason === reason &&
          replay.amountMinor === amountMinor &&
          replay.correctionLineId === (input.correctionLineId ?? null) &&
          replay.stockDisposition === (input.stockDisposition ?? null)
        )
          return replay;
        throw new ConflictException('Request reference already used.');
      }
      const active = {
        orderId,
        status: { in: ['pending', 'approved', 'executing', 'completed', 'failed'] },
      };
      if (
        line &&
        (await tx.managerActionRequest.count({ where: { ...active, correctionLineId: line.id } }))
      )
        throw new ConflictException('A correction already exists for this item.');
      const allocated = await tx.managerActionRequest.aggregate({
        where: active,
        _sum: { amountMinor: true },
      });
      if (amountMinor + (allocated._sum.amountMinor ?? 0) > order.totalMinor)
        throw new ConflictException('Correction exceeds the remaining bill value.');
      const total =
        amountMinor + (allocated._sum.amountMinor ?? 0) - (discount._sum.amountMinor ?? 0);
      if (permission.limit !== null && total > permission.limit)
        throw new ForbiddenException('Cumulative adjustments exceed your limit.');
      if (total >= this.approvalThresholdMinor && !permission.direct) needsSecondApproval = true;
      const collected =
        (await tx.payment.count({ where: { orderId, status: 'captured' } })) ||
        (await tx.cashCollection.count({ where: { orderId } })) ||
        (await tx.pmsPosting.count({ where: { orderId, status: 'posted' } }));
      if (action === 'refund' && !collected)
        throw new ConflictException(
          'No confirmed collection to refund. Use cancellation or void for an unpaid order.',
        );
      if (
        action !== 'refund' &&
        (collected || (await tx.payment.count({ where: { orderId, status: 'authorised' } })))
      ) {
        const refund = await authorize(tx, user, fresh, 'refund', total, false, paidOnly);
        needsSecondApproval ||= refund.review;
      }
      return tx.managerActionRequest.create({
        data: {
          orderId,
          propertyId: order.propertyId,
          action,
          amountMinor,
          correctionLineId: line?.id,
          stockDisposition: line ? input.stockDisposition : undefined,
          reason,
          status: needsSecondApproval ? 'pending' : 'approved',
          requestedBy: user.id,
          approvedBy: needsSecondApproval ? null : user.id,
          approvalReason: needsSecondApproval ? null : 'Within delegated authority',
          decidedAt: needsSecondApproval ? null : new Date(),
          idempotencyKey,
        },
      });
    });
    await this.audit.log({
      actorId: user.id,
      actorType: 'manager',
      propertyId: order.propertyId,
      action: 'manager_action.requested',
      targetType: 'manager_action_request',
      targetId: request.id,
      after: request,
      reason,
    });
    return request.status === 'approved' ? this.execute(request.id) : request;
  }

  async approve(
    requestId: string,
    reason: string | undefined,
    user: StaffUserData,
    stepUpVerified = false,
  ) {
    const request = await this.requireRequest(requestId);
    if (
      !(await this.hasPropertyRole(user, request.propertyId, ['property_admin', 'group_admin']))
    ) {
      throw new ForbiddenException({
        error: {
          code: 'APPROVER_ROLE_REQUIRED',
          message: 'Property administrator approval required',
        },
      });
    }
    if (request.status !== 'pending') return request;
    if (request.amountMinor >= this.approvalThresholdMinor && !stepUpVerified) {
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Fresh MFA verification is required' },
      });
    }
    if (request.requestedBy === user.id) {
      throw new ForbiddenException({
        error: { code: 'DUAL_CONTROL_REQUIRED', message: 'Requester cannot approve this action' },
      });
    }
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: request.orderId } });
    const approver = await scopedRoles(this.prisma, user, order.propertyId, order.outletId);
    if (!approver.some((r) => ['property_admin', 'group_admin'].includes(r)))
      throw new ForbiddenException();
    const actor = await reloadActor(this.prisma, request.requestedBy);
    const action = request.action as ManagerAction;
    const [allocation, discount] = await Promise.all([
      this.prisma.managerActionRequest.aggregate({
        where: { orderId: order.id, status: { notIn: ['rejected', 'superseded'] } },
        _sum: { amountMinor: true },
      }),
      this.prisma.managerActionRequest.aggregate({
        where: { orderId: order.id, action: 'discount', status: 'completed' },
        _sum: { amountMinor: true },
      }),
    ]);
    const total = allocation._sum.amountMinor ?? 0;
    const discountAmount = discount._sum.amountMinor ?? 0;
    if (total > order.totalMinor || order.status === 'cancelled')
      throw new ConflictException('Order changed. Reject this request.');
    const paidVoid =
      action === 'void' &&
      request.idempotencyKey.startsWith('paid-void/') &&
      request.amountMinor === order.totalMinor - discountAmount;
    if (paidVoid) {
      const bill = await this.prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: timedBill,
      });
      if (billPaymentState(bill) !== 'paid' || netCollected(bill) !== request.amountMinor)
        throw new ConflictException('Recheck the payment before approval.');
    }
    await authorize(
      this.prisma,
      actor,
      order,
      action === 'void' && request.amountMinor < order.totalMinor - discountAmount
        ? 'partial_void'
        : action,
      total - discountAmount,
      false,
      paidVoid,
    );
    if (
      action !== 'refund' &&
      ((await this.prisma.payment.count({
        where: { orderId: order.id, status: { in: ['captured', 'authorised'] } },
      })) ||
        (await this.prisma.cashCollection.count({ where: { orderId: order.id } })) ||
        (await this.prisma.pmsPosting.count({ where: { orderId: order.id, status: 'posted' } })))
    )
      await authorize(this.prisma, actor, order, 'refund', total, false, paidVoid);
    const decided = await this.prisma.managerActionRequest.updateMany({
      where: { id: requestId, status: 'pending' },
      data: {
        status: 'approved',
        approvedBy: user.id,
        approvalReason: reason?.trim() || 'Approved',
        decidedAt: new Date(),
      },
    });
    if (decided.count !== 1) return this.requireRequest(requestId);
    await this.audit.log({
      actorId: user.id,
      actorType: 'property_admin',
      propertyId: request.propertyId,
      action: 'manager_action.approved',
      targetType: 'manager_action_request',
      targetId: requestId,
      before: request,
      reason: reason?.trim() || 'Approved',
    });
    return this.execute(requestId);
  }

  async reject(requestId: string, reason: string, user: StaffUserData) {
    const request = await this.requireRequest(requestId);
    if (
      !(await this.hasPropertyRole(user, request.propertyId, ['property_admin', 'group_admin']))
    ) {
      throw new ForbiddenException({
        error: {
          code: 'APPROVER_ROLE_REQUIRED',
          message: 'Property administrator approval required',
        },
      });
    }
    const cleanReason = reason?.trim();
    if (!cleanReason) {
      throw new BadRequestException({
        error: { code: 'REASON_REQUIRED', message: 'A rejection reason is required' },
      });
    }
    if (request.status !== 'pending') return request;
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: request.orderId } });
    if (
      !(await scopedRoles(this.prisma, user, order.propertyId, order.outletId)).some((r) =>
        ['property_admin', 'group_admin'].includes(r),
      )
    )
      throw new ForbiddenException();
    const rejected = await this.prisma.managerActionRequest.updateMany({
      where: { id: requestId, status: 'pending' },
      data: {
        status: 'rejected',
        approvedBy: user.id,
        approvalReason: cleanReason,
        decidedAt: new Date(),
      },
    });
    if (rejected.count !== 1) return this.requireRequest(requestId);
    const result = await this.requireRequest(requestId);
    await this.audit.log({
      actorId: user.id,
      actorType: 'property_admin',
      propertyId: request.propertyId,
      action: 'manager_action.rejected',
      targetType: 'manager_action_request',
      targetId: requestId,
      before: request,
      after: result,
      reason: cleanReason,
    });
    return result;
  }

  async listActions(propertyId: string, status?: string) {
    return this.prisma.managerActionRequest.findMany({
      where: { propertyId, ...(status ? { status } : {}) },
      include: {
        order: { select: { number: true, status: true, currency: true, outletId: true } },
      },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
  }

  async getLiveBoard(propertyId: string, actor?: StaffUserData) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { timeZone: true },
    });
    if (!property) throw new NotFoundException('Property not found');
    const today = this.dateInZone(new Date(), property.timeZone);
    const { start, end } = this.dayRange(today, property.timeZone);
    const [activeOrders, completedToday] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          propertyId,
          status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
          isSynthetic: false,
        },
        include: {
          outlet: { select: { id: true, nameI18n: true, leadTimeMinutes: true } },
          ...timedBill,
          managerActions: discountLabelCredits,
          room: { select: { number: true } },
          table: { select: { label: true } },
          events: {
            where: { revision: 1, actorType: 'staff', fromStatus: null },
            select: { note: true },
            take: 1,
          },
          items: true,
        },
        orderBy: { placedAt: 'asc' },
      }),
      this.prisma.order.count({
        where: {
          propertyId,
          status: 'delivered',
          isSynthetic: false,
          deliveredAt: { gte: start, lt: end },
        },
      }),
    ]);
    const scope = [
      ...(actor?.roles ?? []).filter(
        (role) =>
          role.propertyId === propertyId &&
          ['manager', 'property_admin', 'group_admin'].includes(role.role),
      ),
      ...(actor?.grants ?? []).filter(
        (grant) => grant.propertyId === propertyId && grant.tasks.includes('manager.review'),
      ),
    ];
    const maySeeLabels = (id: string) =>
      !actor ||
      (!actor.lockedStation && scope.some((role) => !role.outletId || role.outletId === id));
    const ids = activeOrders.filter((o) => maySeeLabels(o.outletId)).map((o) => o.id);
    const [modified, tags] = await Promise.all([
      modifiedOrders(this.prisma, propertyId, ids),
      ids.length
        ? this.prisma.$queryRaw<{ id: string; split: boolean; breakfast: boolean }[]>`
        SELECT o.id,
          EXISTS(SELECT 1 FROM prep_tickets t WHERE t.order_id=o.id AND t.destination<>o."outletId" AND t.stage<>'cancelled') AS split,
          EXISTS(SELECT 1 FROM breakfast_actions a WHERE a."orderId"=o.id AND a."propertyId"=o."propertyId") AS breakfast
        FROM active_orders o WHERE o."propertyId"=${propertyId} AND o.id=ANY(${ids}::text[])
      `
        : [],
    ]);
    const flagged = new Map(tags.map(({ id, ...orderTags }) => [id, orderTags]));
    const now = Date.now();
    return {
      propertyId,
      totalInFlight: activeOrders.length,
      completedToday,
      activeOrders: activeOrders.map(
        ({
          events,
          cashPayouts,
          cashCollections,
          payments,
          managerActions,
          pmsPostings,
          ...order
        }) => {
          const ageSeconds = Math.max(0, Math.floor((now - order.placedAt.getTime()) / 1000));
          const targetSeconds = Math.max(60, order.outlet.leadTimeMinutes * 60);
          return {
            ...order,
            ...(maySeeLabels(order.outletId) && {
              ...flagged.get(order.id),
              modified: modified.has(order.id),
              ...orderDiscountLabels({ ...order, managerActions }),
              ...orderClock({
                ...order,
                cashPayouts,
                cashCollections,
                payments,
                managerActions,
                pmsPostings,
              }),
              paymentState: billPaymentState({
                ...order,
                cashPayouts,
                cashCollections,
                payments,
                managerActions,
                pmsPostings,
              }),
            }),
            placementNote: events?.[0]?.note ?? null,
            ageSeconds,
            sla:
              ageSeconds >= targetSeconds
                ? 'breached'
                : ageSeconds >= targetSeconds * 0.8
                  ? 'at_risk'
                  : 'on_track',
          };
        },
      ),
    };
  }

  async getShiftReport(outletId: string, dateString?: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      include: { property: { select: { timeZone: true } } },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    const date = dateString ?? this.dateInZone(new Date(), outlet.property.timeZone);
    if (!this.isCalendarDate(date)) {
      throw new BadRequestException({ error: { code: 'INVALID_DATE', message: 'Use YYYY-MM-DD' } });
    }
    const { start, end } = this.dayRange(date, outlet.property.timeZone);
    const rawOrders = await this.prisma.order.findMany({
      where: { outletId, isSynthetic: false, placedAt: { gte: start, lt: end } },
      include: { items: true, payments: true },
      orderBy: { placedAt: 'asc' },
    });
    const orders = await reportOrders(this.prisma, rawOrders);
    const completed = orders.filter((order) =>
      ['delivered', 'completed', 'completed_with_comp'].includes(order.status),
    );
    const voided = orders.filter((order) =>
      ['voided', 'partial_void', 'cancelled'].includes(order.status),
    );
    const comped = orders.filter((order) => order.status === 'completed_with_comp');
    const grossRevenueMinor = completed.reduce((sum, order) => sum + order.grossMinor, 0);
    const netRevenueMinor =
      completed.reduce((sum, order) => sum + order.totalMinor, 0) -
      orders.reduce((sum, order) => sum + order.extraRefundMinor, 0);
    const refundMinor = orders.reduce(
      (sum, order) =>
        sum +
        order.payments.reduce(
          (paymentSum, payment) => paymentSum + (payment.refundedAmountMinor ?? 0),
          0,
        ),
      0,
    );
    const deliveryTimes = completed
      .filter((order) => order.deliveredAt)
      .map((order) => Math.max(0, (order.deliveredAt!.getTime() - order.placedAt.getTime()) / 1000))
      .sort((a, b) => a - b);
    const itemCounts = new Map<string, { name: string; quantity: number }>();
    for (const order of orders) {
      for (const item of order.items.filter(activeLine)) {
        const snapshot = item.menuItemSnapshot as Record<string, unknown>;
        const name = String(snapshot.name ?? snapshot.baseName ?? 'Menu item');
        const value = itemCounts.get(item.outletMenuItemId) ?? { name, quantity: 0 };
        value.quantity += item.quantity;
        itemCounts.set(item.outletMenuItemId, value);
      }
    }
    const peakHours = new Map<string, number>();
    for (const order of orders) {
      const hour = new Intl.DateTimeFormat('en-GB', {
        timeZone: outlet.property.timeZone,
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(order.placedAt);
      peakHours.set(hour, (peakHours.get(hour) ?? 0) + 1);
    }
    return {
      outletId,
      date,
      timeZone: outlet.property.timeZone,
      totalOrders: orders.length,
      completedOrders: completed.length,
      voidedOrders: voided.length,
      compedOrders: comped.length,
      grossRevenueMinor,
      refundMinor,
      netRevenueMinor,
      averageOrderMinor: completed.length ? Math.round(grossRevenueMinor / completed.length) : 0,
      voidRate: orders.length ? voided.length / orders.length : 0,
      compRate: orders.length ? comped.length / orders.length : 0,
      deliveryTimeP50Seconds: this.percentile(deliveryTimes, 0.5),
      deliveryTimeP95Seconds: this.percentile(deliveryTimes, 0.95),
      topItems: [...itemCounts.entries()]
        .map(([outletMenuItemId, value]) => ({ outletMenuItemId, ...value }))
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 10),
      peakHours: [...peakHours.entries()]
        .map(([hour, orderCount]) => ({ hour: `${hour}:00`, orderCount }))
        .sort((a, b) => b.orderCount - a.orderCount),
    };
  }

  async listPropertyStaff(propertyId: string) {
    return this.prisma.user.findMany({
      where: {
        status: 'active',
        roleAssignments: {
          some: {
            propertyId,
            role: {
              in: [
                'supervisor',
                'hotel_manager',
                'security',
                'kitchen',
                'bar',
                'waiter',
                'runner',
                'front_desk',
              ],
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        roleAssignments: {
          where: {
            propertyId,
            role: {
              in: [
                'supervisor',
                'hotel_manager',
                'security',
                'kitchen',
                'bar',
                'waiter',
                'runner',
                'front_desk',
              ],
            },
          },
          select: { role: true, outletId: true },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async listShifts(propertyId: string, from: string, to: string) {
    const { property, start, end } = await this.propertyDateRange(propertyId, { from, to });
    return this.prisma.staffShift
      .findMany({
        where: { propertyId, startsAt: { lt: end }, endsAt: { gt: start } },
        include: {
          user: { select: { id: true, name: true, email: true } },
          outlet: { select: { id: true, nameI18n: true } },
        },
        orderBy: [{ startsAt: 'asc' }, { userId: 'asc' }],
      })
      .then((shifts) => ({ timeZone: property.timeZone, shifts }));
  }

  async createShift(propertyId: string, input: CreateStaffShift, actor: StaffUserData) {
    const validated = await this.validateShiftTarget(propertyId, input);
    const created = await this.withShiftConflictRetry(async (tx) => {
      await this.assertNoShiftOverlap(
        tx,
        input.userId,
        new Date(input.startsAt),
        new Date(input.endsAt),
      );
      return tx.staffShift.create({
        data: {
          propertyId,
          ...input,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          createdBy: actor.id,
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          outlet: { select: { id: true, nameI18n: true } },
        },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'manager',
      propertyId,
      action: 'staff_shift.created',
      targetType: 'staff_shift',
      targetId: created.id,
      after: { ...validated, ...input },
    });
    return created;
  }

  async updateShift(id: string, input: UpdateStaffShift, actor: StaffUserData) {
    const existing = await this.prisma.staffShift.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Staff shift not found');
    if (existing.status === 'cancelled') {
      throw new ConflictException('Cancelled shifts cannot be edited');
    }
    const merged = {
      userId: input.userId ?? existing.userId,
      outletId: input.outletId === undefined ? existing.outletId : input.outletId,
      role: input.role ?? existing.role,
      section: input.section === undefined ? existing.section : input.section,
      floor: input.floor === undefined ? existing.floor : input.floor,
      startsAt: input.startsAt ?? existing.startsAt.toISOString(),
      endsAt: input.endsAt ?? existing.endsAt.toISOString(),
      notes: input.notes === undefined ? existing.notes : input.notes,
    } as CreateStaffShift;
    await this.validateShiftTarget(existing.propertyId, merged);
    const updated = await this.withShiftConflictRetry(async (tx) => {
      await this.assertNoShiftOverlap(
        tx,
        merged.userId,
        new Date(merged.startsAt),
        new Date(merged.endsAt),
        id,
      );
      return tx.staffShift.update({
        where: { id },
        data: {
          ...merged,
          startsAt: new Date(merged.startsAt),
          endsAt: new Date(merged.endsAt),
          ...(input.status ? { status: input.status } : {}),
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          outlet: { select: { id: true, nameI18n: true } },
        },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'manager',
      propertyId: existing.propertyId,
      action: 'staff_shift.updated',
      targetType: 'staff_shift',
      targetId: id,
      before: existing,
      after: updated,
    });
    return updated;
  }

  async cancelShift(id: string, actor: StaffUserData) {
    const existing = await this.prisma.staffShift.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Staff shift not found');
    if (existing.status === 'cancelled') return existing;
    if (existing.status !== 'scheduled') {
      throw new ConflictException('Only scheduled shifts can be cancelled');
    }
    const cancelled = await this.prisma.staffShift.update({
      where: { id },
      data: { status: 'cancelled' },
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'manager',
      propertyId: existing.propertyId,
      action: 'staff_shift.cancelled',
      targetType: 'staff_shift',
      targetId: id,
      before: existing,
      after: cancelled,
    });
    return cancelled;
  }

  async getAnalytics(propertyId: string, range: AnalyticsRange) {
    const { property, start, end } = await this.propertyDateRange(propertyId, range);
    if (range.outletId) {
      const outlet = await this.prisma.outlet.findUnique({ where: { id: range.outletId } });
      if (!outlet || outlet.propertyId !== propertyId) {
        throw new BadRequestException('Analytics outlet must belong to the property');
      }
    }
    const outletFilter = range.outletId ? { outletId: range.outletId } : {};
    const [rawOrders, carts, recommendations, reservationHandoffSources] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          propertyId,
          ...outletFilter,
          isSynthetic: false,
          placedAt: { gte: start, lt: end },
        },
        include: {
          items: true,
          payments: true,
          review: true,
          outlet: { select: { id: true, nameI18n: true } },
        },
        orderBy: { placedAt: 'asc' },
      }),
      this.prisma.cart.findMany({
        where: {
          ...outletFilter,
          outlet: { propertyId },
          createdAt: { gte: start, lt: end },
          items: { some: {} },
        },
        select: { status: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.menuRecommendation.findMany({
        where: {
          source: { outlet: { propertyId, ...(range.outletId ? { id: range.outletId } : {}) } },
        },
        select: {
          sourceOutletMenuItemId: true,
          targetOutletMenuItemId: true,
          type: true,
        },
      }),
      this.prisma.reservationHandoff.groupBy({
        by: ['source'],
        where: { propertyId, createdAt: { gte: start, lt: end } },
        _count: { _all: true },
      }),
    ]);

    const orders = await reportOrders(this.prisma, rawOrders);
    const completedStatuses = new Set(['delivered', 'completed', 'completed_with_comp']);
    const completed = orders.filter((order) => completedStatuses.has(order.status));
    const cancelled = orders.filter((order) => ['cancelled', 'voided'].includes(order.status));
    const grossRevenueMinor = completed.reduce((sum, order) => sum + order.grossMinor, 0);
    const netRevenueMinor =
      completed.reduce((sum, order) => sum + order.totalMinor, 0) -
      orders.reduce((sum, order) => sum + order.extraRefundMinor, 0);
    const refundMinor = orders.reduce(
      (sum, order) =>
        sum +
        order.payments.reduce(
          (paymentSum, payment) => paymentSum + (payment.refundedAmountMinor ?? 0),
          0,
        ),
      0,
    );
    const items = new Map<
      string,
      { name: string; quantity: number; revenueMinor: number; orders: Set<string> }
    >();
    const days = new Map<string, { orders: number; revenueMinor: number }>();
    const hours = new Map<string, number>();
    const outlets = new Map<string, { name: string; orders: number; revenueMinor: number }>();
    const paymentMethods = new Map<string, number>();
    let attachedRecommendations = 0;
    let recommendationOpportunities = 0;
    for (const order of orders) {
      const day = this.dateInZone(order.placedAt, property.timeZone);
      const dayValue = days.get(day) ?? { orders: 0, revenueMinor: 0 };
      dayValue.orders += 1;
      if (completedStatuses.has(order.status)) dayValue.revenueMinor += order.totalMinor;
      days.set(day, dayValue);
      const hour = new Intl.DateTimeFormat('en-GB', {
        timeZone: property.timeZone,
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(order.placedAt);
      hours.set(`${hour}:00`, (hours.get(`${hour}:00`) ?? 0) + 1);
      const outletName = this.localisedName(order.outlet.nameI18n);
      const outletValue = outlets.get(order.outlet.id) ?? {
        name: outletName,
        orders: 0,
        revenueMinor: 0,
      };
      outletValue.orders += 1;
      if (completedStatuses.has(order.status)) outletValue.revenueMinor += order.totalMinor;
      outlets.set(order.outlet.id, outletValue);
      paymentMethods.set(order.paymentMethod, (paymentMethods.get(order.paymentMethod) ?? 0) + 1);
      const orderItemIds = new Set(order.items.map((item) => item.outletMenuItemId));
      for (const recommendation of recommendations) {
        if (orderItemIds.has(recommendation.sourceOutletMenuItemId)) {
          recommendationOpportunities += 1;
          if (orderItemIds.has(recommendation.targetOutletMenuItemId)) {
            attachedRecommendations += 1;
          }
        }
      }
      if (!completedStatuses.has(order.status)) continue;
      for (const item of order.items.filter(activeLine)) {
        const snapshot = item.menuItemSnapshot as Record<string, unknown>;
        const value = items.get(item.outletMenuItemId) ?? {
          name: String(snapshot.name ?? 'Menu item'),
          quantity: 0,
          revenueMinor: 0,
          orders: new Set<string>(),
        };
        value.quantity += item.quantity;
        value.revenueMinor += item.linePriceMinor;
        value.orders.add(order.id);
        items.set(item.outletMenuItemId, value);
      }
    }
    const staleBefore = new Date(Date.now() - 30 * 60_000);
    const abandonedCarts = carts.filter(
      (cart) => cart.status === 'open' && cart.updatedAt < staleBefore,
    ).length;
    const placedCarts = carts.filter((cart) => cart.status === 'placed').length;
    const ratings = orders.flatMap((order) => (order.review ? [order.review.rating] : []));
    return {
      propertyId,
      currency: property.baseCurrency,
      timeZone: property.timeZone,
      from: range.from,
      to: range.to,
      totalOrders: orders.length,
      completedOrders: completed.length,
      cancelledOrders: cancelled.length,
      grossRevenueMinor,
      refundMinor,
      netRevenueMinor,
      averageOrderMinor: completed.length ? Math.round(grossRevenueMinor / completed.length) : 0,
      cartStarts: carts.length,
      placedCarts,
      abandonedCarts,
      conversionRate: carts.length ? placedCarts / carts.length : 0,
      averageRating: ratings.length
        ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length
        : null,
      ratingCount: ratings.length,
      recommendationOpportunities,
      recommendationAttachments: attachedRecommendations,
      recommendationAttachmentRate: recommendationOpportunities
        ? attachedRecommendations / recommendationOpportunities
        : 0,
      reservationHandoffs: reservationHandoffSources.reduce(
        (sum, item) => sum + item._count._all,
        0,
      ),
      reservationHandoffSources: reservationHandoffSources.map((item) => ({
        source: item.source as 'guest_qr' | 'native_app',
        count: item._count._all,
      })),
      daily: [...days.entries()].map(([date, value]) => ({ date, ...value })),
      peakHours: [...hours.entries()]
        .map(([hour, orderCount]) => ({ hour, orderCount }))
        .sort((a, b) => b.orderCount - a.orderCount),
      outlets: [...outlets.entries()]
        .map(([outletId, value]) => ({ outletId, ...value }))
        .sort((a, b) => b.revenueMinor - a.revenueMinor),
      paymentMethods: [...paymentMethods.entries()].map(([method, orderCount]) => ({
        method,
        orderCount,
      })),
      items: [...items.entries()]
        .map(([outletMenuItemId, value]) => ({
          outletMenuItemId,
          name: value.name,
          quantity: value.quantity,
          revenueMinor: value.revenueMinor,
          orderCount: value.orders.size,
        }))
        .sort((a, b) => b.revenueMinor - a.revenueMinor)
        .slice(0, 50),
    };
  }

  private async propertyDateRange(propertyId: string, range: { from: string; to: string }) {
    if (!this.isCalendarDate(range.from) || !this.isCalendarDate(range.to)) {
      throw new BadRequestException('Date range must use YYYY-MM-DD');
    }
    if (range.from > range.to) throw new BadRequestException('End date must follow start date');
    const calendarDays =
      (Date.parse(`${range.to}T00:00:00.000Z`) - Date.parse(`${range.from}T00:00:00.000Z`)) /
        86_400_000 +
      1;
    if (calendarDays > 366) throw new BadRequestException('Date range cannot exceed 366 days');
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    const start = this.dayRange(range.from, property.timeZone).start;
    const end = this.dayRange(range.to, property.timeZone).end;
    return { property, start, end };
  }

  private async validateShiftTarget(propertyId: string, input: CreateStaffShift) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const duration = endsAt.getTime() - startsAt.getTime();
    if (!Number.isFinite(duration) || duration < 15 * 60_000 || duration > 24 * 60 * 60_000) {
      throw new BadRequestException('A shift must last between 15 minutes and 24 hours');
    }
    const [user, outlet] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: input.userId },
        include: { roleAssignments: { where: { propertyId, role: input.role } } },
      }),
      input.outletId
        ? this.prisma.outlet.findUnique({ where: { id: input.outletId } })
        : Promise.resolve(null),
    ]);
    if (!user || user.status !== 'active') throw new BadRequestException('Select active staff');
    if (input.outletId && (!outlet || outlet.propertyId !== propertyId)) {
      throw new BadRequestException('Shift outlet must belong to the property');
    }
    const assignment = user.roleAssignments.find(
      (role) =>
        role.outletId === null || (input.outletId !== null && role.outletId === input.outletId),
    );
    if (!assignment || (!input.outletId && assignment.outletId)) {
      throw new BadRequestException('Staff member is not assigned to this role and outlet scope');
    }
    return { userId: user.id, outletId: outlet?.id ?? null, role: input.role };
  }

  private async assertNoShiftOverlap(
    tx: Prisma.TransactionClient,
    userId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ) {
    const overlap = await tx.staffShift.findFirst({
      where: {
        userId,
        status: { not: 'cancelled' },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (overlap) throw new ConflictException('Staff member already has an overlapping shift');
  }

  private async withShiftConflictRetry<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2034' ||
          attempt === 2
        ) {
          throw error;
        }
      }
    }
    throw new ConflictException('Shift schedule changed; refresh and retry');
  }

  private localisedName(value: unknown) {
    const names = value as Record<string, string>;
    return names.en ?? names['en-NG'] ?? Object.values(names)[0] ?? 'Outlet';
  }

  private async execute(requestId: string) {
    const claimed = await this.prisma.managerActionRequest.updateMany({
      where: { id: requestId, status: 'approved' },
      data: { status: 'executing', executionError: null },
    });
    if (claimed.count !== 1) return this.requireRequest(requestId);
    const request = await this.requireRequest(requestId);
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: request.orderId },
        include: { payments: { orderBy: { createdAt: 'asc' } } },
      });
      if (!order) throw new NotFoundException('Order not found');

      if (order.payments.some((p) => p.provider === 'hotel_manual' && p.status === 'captured'))
        throw new ConflictException('Reconcile the manual payment reversal with Finance.');
      const mixed = order.paymentMethod === 'cash_on_delivery' && !!order.diningCheckId;
      if (
        mixed &&
        order.payments.some((p) =>
          [
            'pending',
            'initializing',
            'authorised',
            'refund_unknown',
            'refund_initiating',
            'refund_pending',
          ].includes(p.status),
        )
      )
        throw new ConflictException('Resolve pending payments before refunding the check.');
      if (order.paymentMethod === 'card' || mixed) {
        let remaining = request.amountMinor;
        for (const payment of order.payments.filter(
          (entry) => entry.provider !== 'internal_loyalty',
        )) {
          const available = payment.amountMinor - (payment.refundedAmountMinor ?? 0);
          if (payment.status === 'captured' && available > 0 && remaining > 0) {
            const amount = Math.min(available, remaining);
            await this.payments.refund(
              payment.id,
              amount,
              `manager-action:${request.id}:${payment.id}`,
            );
            remaining -= amount;
          }
        }
        const loyaltyAvailable = order.payments
          .filter(
            (payment) => payment.provider === 'internal_loyalty' && payment.status === 'captured',
          )
          .reduce(
            (sum, payment) => sum + payment.amountMinor - (payment.refundedAmountMinor ?? 0),
            0,
          );
        if (remaining > 0 && remaining === loyaltyAvailable && this.loyalty) {
          await this.prisma.$transaction((tx) =>
            this.loyalty!.reverseOrderRedemption(
              tx,
              order.id,
              request.reason,
              request.approvedBy ?? request.requestedBy,
            ),
          );
          remaining = 0;
        }
        if (remaining > 0 && !mixed) {
          throw new ConflictException({
            error: {
              code: 'CAPTURED_FUNDS_INSUFFICIENT',
              message: 'Captured card funds are insufficient',
            },
          });
        }
      }
      if (
        order.paymentMethod === 'room_charge' ||
        (mixed &&
          (await this.prisma.pmsPosting.count({ where: { orderId: order.id, status: 'posted' } })))
      ) {
        const reversal = await this.pms.reverseFolio(order.id);
        if ('reversed' in reversal && reversal.reversed === 0) {
          throw new ConflictException({
            error: { code: 'FOLIO_REVERSAL_FAILED', message: 'No posted folio was reversed' },
          });
        }
      }

      const discount = await this.prisma.managerActionRequest.aggregate({
        where: { orderId: order.id, action: 'discount', status: 'completed' },
        _sum: { amountMinor: true },
      });
      const full = request.amountMinor === order.totalMinor - (discount._sum.amountMinor ?? 0);
      if (full && order.paymentMethod !== 'card' && this.loyalty) {
        await this.prisma.$transaction((tx) =>
          this.loyalty!.reverseOrderRedemption(
            tx,
            order.id,
            request.reason,
            request.approvedBy ?? request.requestedBy,
          ),
        );
      }

      const postDelivery = ['delivered', 'completed', 'completed_with_comp'].includes(order.status);
      const newStatus = postDelivery ? 'completed_with_comp' : full ? 'voided' : 'partial_void';
      const completed = await this.prisma.$transaction(async (tx) => {
        if (newStatus === 'voided')
          await settleOrderStock(
            tx,
            order.id,
            'release',
            request.approvedBy ?? request.requestedBy,
          );
        if (request.correctionLineId && request.stockDisposition === 'return') {
          const sold = await tx.stockReservation.findFirst({
            where: {
              orderItemId: request.correctionLineId,
              orderId: order.id,
              status: 'fulfilled',
            },
          });
          if (sold) {
            await tx.stockBalance.update({
              where: { id: sold.balanceId },
              data: { onHand: { increment: sold.quantity }, revision: { increment: 1 } },
            });
            await tx.stockMovement.create({
              data: {
                propertyId: order.propertyId,
                balanceId: sold.balanceId,
                kind: 'return',
                quantity: sold.quantity,
                reason: request.reason,
                actorId: request.approvedBy ?? request.requestedBy,
                eventKey: 'receipt-return:' + request.id,
              },
            });
          }
        }
        const updated = await tx.order.updateMany({
          where: { id: order.id, revision: order.revision },
          data: {
            status: newStatus,
            revision: { increment: 1 },
            ...(newStatus === 'voided'
              ? { cancelledAt: new Date(), cancelReason: request.reason }
              : {}),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException({
            error: {
              code: 'ORDER_CHANGED',
              message: 'Order changed while the action was executing',
            },
          });
        }
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: newStatus,
            actorType: 'manager',
            actorId: request.approvedBy ?? request.requestedBy,
            note: `${request.action}: ${request.reason}`,
            revision: order.revision + 1,
          },
        });
        const result = await tx.managerActionRequest.update({
          where: { id: request.id },
          data: { status: 'completed', executedAt: new Date() },
        });
        if (full && request.action === 'void')
          await syncFullVoid(
            tx,
            order.propertyId,
            order.id,
            request.approvedBy ?? request.requestedBy,
            request.id,
          );
        return result;
      });
      if (order.guestSessionId) {
        this.realtime.emitOrderStatus(order.guestSessionId, order.propertyId, order.outletId, {
          orderId: order.id,
          status: newStatus,
          revision: order.revision + 1,
        });
      }
      this.realtime.emitOrderCancelled(order.outletId, {
        orderId: order.id,
        status: newStatus,
        revision: order.revision + 1,
      });
      await this.audit.log({
        actorId: request.approvedBy ?? request.requestedBy,
        actorType: 'manager',
        propertyId: request.propertyId,
        action: `manager_action.${request.action}.completed`,
        targetType: 'order',
        targetId: order.id,
        before: { status: order.status, revision: order.revision },
        after: {
          status: newStatus,
          revision: order.revision + 1,
          amountMinor: request.amountMinor,
          correctionLineId: request.correctionLineId,
          stockDisposition: request.stockDisposition,
        },
        reason: request.reason,
      });
      return completed;
    } catch (error) {
      await this.prisma.managerActionRequest.updateMany({
        where: { id: requestId, status: 'executing' },
        data: {
          status: 'failed',
          executionError: error instanceof Error ? error.message.slice(0, 500) : 'Execution failed',
        },
      });
      throw error;
    }
  }

  private async requireRequest(id: string) {
    const request = await this.prisma.managerActionRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Manager action request not found');
    return request;
  }

  private async hasPropertyRole(user: StaffUserData, propertyId: string, roles: string[]) {
    const direct = user.roles.some(
      (assignment) => roles.includes(assignment.role) && assignment.propertyId === propertyId,
    );
    if (direct) return true;
    if (!roles.includes('group_admin')) return false;
    const anchors = user.roles
      .filter((assignment) => assignment.role === 'group_admin' && !assignment.outletId)
      .map((assignment) => assignment.propertyId);
    if (!anchors.length) return false;
    const properties = await this.prisma.property.findMany({
      where: { id: { in: [...anchors, propertyId] } },
      select: { id: true, groupId: true },
    });
    const target = properties.find((property) => property.id === propertyId);
    return Boolean(
      target?.groupId &&
      properties.some(
        (property) => anchors.includes(property.id) && property.groupId === target.groupId,
      ),
    );
  }

  private percentile(values: number[], fraction: number) {
    if (!values.length) return 0;
    return Math.round(values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)]);
  }

  private dateInZone(date: Date, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
  }

  private isCalendarDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  private dayRange(date: string, timeZone: string) {
    const [year, month, day] = date.split('-').map(Number);
    const anchor = Date.UTC(year, month - 1, day, 12);
    const start = new Date(
      anchor - 12 * 60 * 60 * 1000 - this.zoneOffset(new Date(anchor), timeZone),
    );
    const nextAnchor = Date.UTC(year, month - 1, day + 1, 12);
    const end = new Date(
      nextAnchor - 12 * 60 * 60 * 1000 - this.zoneOffset(new Date(nextAnchor), timeZone),
    );
    return { start, end };
  }

  private zoneOffset(date: Date, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const localAsUtc = Date.UTC(
      Number(value.year),
      Number(value.month) - 1,
      Number(value.day),
      Number(value.hour),
      Number(value.minute),
      Number(value.second),
    );
    return localAsUtc - date.getTime();
  }
}
