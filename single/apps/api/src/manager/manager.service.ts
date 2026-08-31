import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class ManagerService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async refundOrder(orderId: string, reason: string, staffId: string, propertyId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.propertyId !== propertyId) {
      throw new ForbiddenException('Order belongs to different property');
    }

    // Mark as voided or completed_with_comp in state machine depending on current state
    const newStatus =
      order.status === 'delivered' || order.status === 'completed'
        ? 'completed_with_comp'
        : 'voided';

    await this.prisma.order.update({
      where: { id: orderId },
      data: { status: newStatus },
    });

    await this.prisma.orderEvent.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: newStatus,
        actorType: 'staff',
        actorId: staffId,
        note: reason,
        revision: order.revision + 1,
      },
    });

    await this.audit.log({
      action: 'order.refund',
      actorType: 'staff',
      actorId: staffId,
      targetId: orderId,
      propertyId,
      reason,
    });

    return { success: true, status: newStatus };
  }

  async getLiveBoard(propertyId: string) {
    // Basic implementation of live board
    const activeOrders = await this.prisma.order.findMany({
      where: {
        propertyId,
        status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
        isSynthetic: false,
      },
      orderBy: { placedAt: 'desc' },
    });
    return { activeOrders };
  }

  async getShiftReport(outletId: string) {
    // Basic shift report implementation
    const orders = await this.prisma.order.findMany({
      where: {
        outletId,
        placedAt: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
        },
        isSynthetic: false,
      },
    });
    return {
      totalOrders: orders.length,
      revenue: orders.reduce((acc: number, curr: any) => acc + curr.totalMinor, 0),
    };
  }
}
