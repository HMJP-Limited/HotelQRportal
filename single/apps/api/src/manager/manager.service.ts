import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { PaymentService } from '../payment/payment.service.js';
import { PmsService } from '../pms/pms.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

type ManagerAction = 'refund' | 'void' | 'comp';

@Injectable()
export class ManagerService {
  private readonly approvalThresholdMinor: number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly payments: PaymentService,
    private readonly pms: PmsService,
    private readonly realtime: RealtimeGateway,
    config: ConfigService,
  ) {
    const configured = config.get<number>('managerApprovalThresholdMinor') ?? 500_000;
    this.approvalThresholdMinor =
      Number.isSafeInteger(configured) && configured >= 0 ? configured : 500_000;
  }

  async requestAction(
    orderId: string,
    input: { action: ManagerAction; reason: string; amountMinor?: number },
    idempotencyKey: string,
    user: StaffUserData,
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
    const amountMinor = input.amountMinor ?? order.totalMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > order.totalMinor) {
      throw new BadRequestException({
        error: { code: 'INVALID_AMOUNT', message: 'Amount must be a positive order amount' },
      });
    }
    if (order.paymentMethod === 'room_charge' && amountMinor !== order.totalMinor) {
      throw new BadRequestException({
        error: {
          code: 'PARTIAL_FOLIO_REVERSAL_UNSUPPORTED',
          message: 'Room charges require a full reversal',
        },
      });
    }

    const prior = await this.prisma.managerActionRequest.findUnique({
      where: { idempotencyKey },
    });
    if (prior) {
      if (
        prior.orderId !== orderId ||
        prior.action !== action ||
        prior.reason !== reason ||
        prior.amountMinor !== amountMinor
      ) {
        throw new ConflictException({
          error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Key was used for a different request' },
        });
      }
      return prior;
    }

    const canSelfAuthorize = this.hasPropertyRole(user, order.propertyId, [
      'property_admin',
      'group_admin',
    ]);
    const needsSecondApproval = amountMinor >= this.approvalThresholdMinor && !canSelfAuthorize;
    const request = await this.prisma.managerActionRequest.create({
      data: {
        orderId,
        propertyId: order.propertyId,
        action,
        amountMinor,
        reason,
        status: needsSecondApproval ? 'pending' : 'approved',
        requestedBy: user.id,
        approvedBy: needsSecondApproval ? null : user.id,
        approvalReason: needsSecondApproval ? null : 'Within delegated authority',
        decidedAt: needsSecondApproval ? null : new Date(),
        idempotencyKey,
      },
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

  async approve(requestId: string, reason: string | undefined, user: StaffUserData) {
    const request = await this.requireRequest(requestId);
    if (!this.hasPropertyRole(user, request.propertyId, ['property_admin', 'group_admin'])) {
      throw new ForbiddenException({
        error: {
          code: 'APPROVER_ROLE_REQUIRED',
          message: 'Property administrator approval required',
        },
      });
    }
    if (request.status !== 'pending') return request;
    if (request.requestedBy === user.id && request.amountMinor >= this.approvalThresholdMinor) {
      throw new ForbiddenException({
        error: { code: 'DUAL_CONTROL_REQUIRED', message: 'Requester cannot approve this action' },
      });
    }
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
    if (!this.hasPropertyRole(user, request.propertyId, ['property_admin', 'group_admin'])) {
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

  async getLiveBoard(propertyId: string) {
    const activeOrders = await this.prisma.order.findMany({
      where: {
        propertyId,
        status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
        isSynthetic: false,
      },
      include: {
        outlet: { select: { id: true, nameI18n: true, leadTimeMinutes: true } },
        items: true,
      },
      orderBy: { placedAt: 'asc' },
    });
    const now = Date.now();
    return {
      propertyId,
      totalInFlight: activeOrders.length,
      activeOrders: activeOrders.map((order) => {
        const ageSeconds = Math.max(0, Math.floor((now - order.placedAt.getTime()) / 1000));
        const targetSeconds = Math.max(60, order.outlet.leadTimeMinutes * 60);
        return {
          ...order,
          ageSeconds,
          sla:
            ageSeconds >= targetSeconds
              ? 'breached'
              : ageSeconds >= targetSeconds * 0.8
                ? 'at_risk'
                : 'on_track',
        };
      }),
    };
  }

  async getShiftReport(outletId: string, dateString?: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      include: { property: { select: { timeZone: true } } },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    const date = dateString ?? this.dateInZone(new Date(), outlet.property.timeZone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException({ error: { code: 'INVALID_DATE', message: 'Use YYYY-MM-DD' } });
    }
    const { start, end } = this.dayRange(date, outlet.property.timeZone);
    const orders = await this.prisma.order.findMany({
      where: { outletId, isSynthetic: false, placedAt: { gte: start, lt: end } },
      include: { items: true, payments: true },
      orderBy: { placedAt: 'asc' },
    });
    const completed = orders.filter((order) =>
      ['delivered', 'completed', 'completed_with_comp'].includes(order.status),
    );
    const voided = orders.filter((order) =>
      ['voided', 'partial_void', 'cancelled'].includes(order.status),
    );
    const comped = orders.filter((order) => order.status === 'completed_with_comp');
    const grossRevenueMinor = completed.reduce((sum, order) => sum + order.totalMinor, 0);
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
      for (const item of order.items) {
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
      netRevenueMinor: grossRevenueMinor - refundMinor,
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

      if (order.paymentMethod === 'card') {
        let remaining = request.amountMinor;
        for (const payment of order.payments) {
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
        if (remaining > 0) {
          throw new ConflictException({
            error: {
              code: 'CAPTURED_FUNDS_INSUFFICIENT',
              message: 'Captured card funds are insufficient',
            },
          });
        }
      }
      if (order.paymentMethod === 'room_charge') {
        const reversal = await this.pms.reverseFolio(order.id);
        if ('reversed' in reversal && reversal.reversed === 0) {
          throw new ConflictException({
            error: { code: 'FOLIO_REVERSAL_FAILED', message: 'No posted folio was reversed' },
          });
        }
      }

      const full = request.amountMinor === order.totalMinor;
      const postDelivery = ['delivered', 'completed', 'completed_with_comp'].includes(order.status);
      const newStatus = postDelivery ? 'completed_with_comp' : full ? 'voided' : 'partial_void';
      const completed = await this.prisma.$transaction(async (tx) => {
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
        return tx.managerActionRequest.update({
          where: { id: request.id },
          data: { status: 'completed', executedAt: new Date() },
        });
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

  private hasPropertyRole(user: StaffUserData, propertyId: string, roles: string[]) {
    return user.roles.some(
      (assignment) => roles.includes(assignment.role) && assignment.propertyId === propertyId,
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
