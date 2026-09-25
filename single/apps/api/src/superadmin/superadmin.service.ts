import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const ACTIVE_ORDER_STATUSES = ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'];
const COMPLETED_ORDER_STATUSES = ['delivered', 'completed', 'completed_with_comp'];

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  async overview(actor: StaffUserData) {
    const properties = await this.scopedProperties(actor);
    const propertyIds = properties.map((property) => property.id);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      activeOrders,
      completedOrders,
      openServiceRequests,
      activeStaff,
      pendingManagerActions,
      openBusinessDays,
      recentOrders,
      recentAudit,
      failedPrintJobs,
      blockedInvoices,
    ] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          propertyId: { in: propertyIds },
          status: { in: ACTIVE_ORDER_STATUSES },
          isSynthetic: false,
        },
        select: {
          id: true,
          placedAt: true,
          outlet: { select: { leadTimeMinutes: true } },
        },
      }),
      this.prisma.order.findMany({
        where: {
          propertyId: { in: propertyIds },
          status: { in: COMPLETED_ORDER_STATUSES },
          isSynthetic: false,
          deliveredAt: { gte: since },
        },
        select: { totalMinor: true, currency: true },
      }),
      this.prisma.serviceRequest.count({
        where: { propertyId: { in: propertyIds }, status: { in: ['open', 'claimed'] } },
      }),
      this.prisma.user.findMany({
        where: {
          status: 'active',
          roleAssignments: { some: { propertyId: { in: propertyIds } } },
        },
        select: { id: true },
        distinct: ['id'],
      }),
      this.prisma.managerActionRequest.count({
        where: { propertyId: { in: propertyIds }, status: 'pending' },
      }),
      this.prisma.businessDay.count({
        where: { propertyId: { in: propertyIds }, status: 'open' },
      }),
      this.prisma.order.findMany({
        where: { propertyId: { in: propertyIds }, isSynthetic: false },
        select: {
          id: true,
          number: true,
          status: true,
          totalMinor: true,
          currency: true,
          paymentMethod: true,
          placedAt: true,
          outlet: { select: { id: true, nameI18n: true } },
          room: { select: { number: true } },
          table: { select: { label: true } },
        },
        orderBy: { placedAt: 'desc' },
        take: 20,
      }),
      this.prisma.auditLog.findMany({
        where: { propertyId: { in: propertyIds } },
        select: {
          id: true,
          action: true,
          actorType: true,
          targetType: true,
          targetId: true,
          reason: true,
          propertyId: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.printJob.count({
        where: { propertyId: { in: propertyIds }, status: { in: ['failed', 'dead_letter'] } },
      }),
      this.prisma.firsInvoiceRecord.count({
        where: {
          order: { propertyId: { in: propertyIds } },
          status: { in: ['blocked', 'failed', 'dead_letter'] },
        },
      }),
    ]);

    const now = Date.now();
    const atRiskOrders = activeOrders.filter((order) => {
      const age = now - order.placedAt.getTime();
      return age >= Math.max(60_000, order.outlet.leadTimeMinutes * 60_000) * 0.8;
    }).length;
    const revenueByCurrency = Object.entries(
      completedOrders.reduce<Record<string, number>>((totals, order) => {
        totals[order.currency] = (totals[order.currency] ?? 0) + order.totalMinor;
        return totals;
      }, {}),
    ).map(([currency, amountMinor]) => ({ currency, amountMinor }));

    return {
      generatedAt: new Date(),
      scope: { mode: 'single_hotel' as const, properties: properties.length },
      navigation: {
        staffPortalOrigin:
          this.config.get<string>('staff.publicOrigin')?.trim() ||
          'http://hotelqrportal-staff:3002',
      },
      metrics: {
        activeOrders: activeOrders.length,
        atRiskOrders,
        completedOrders24h: completedOrders.length,
        revenue24h: revenueByCurrency,
        openServiceRequests,
        activeStaff: activeStaff.length,
        pendingManagerActions,
        openBusinessDays,
        failedPrintJobs,
        blockedInvoices,
      },
      properties,
      recentOrders,
      recentAudit,
    };
  }

  private async scopedProperties(actor: StaffUserData) {
    const anchors = actor.roles
      .filter((assignment) => assignment.role === 'group_admin' && !assignment.outletId)
      .map((assignment) => assignment.propertyId);
    if (!anchors.length) {
      throw new ForbiddenException({
        error: { code: 'SUPER_ADMIN_REQUIRED', message: 'Hotel Super Admin access is required' },
      });
    }
    const anchorProperties = await this.prisma.property.findMany({
      where: { id: { in: anchors } },
      select: { groupId: true },
    });
    const groupIds = anchorProperties.flatMap((property) =>
      property.groupId ? [property.groupId] : [],
    );
    return this.prisma.property.findMany({
      where: {
        OR: [{ id: { in: anchors } }, ...(groupIds.length ? [{ groupId: { in: groupIds } }] : [])],
      },
      select: {
        id: true,
        name: true,
        baseCurrency: true,
        timeZone: true,
        locale: true,
        status: true,
        _count: { select: { rooms: true, menuItems: true, users: true } },
        outlets: {
          select: {
            id: true,
            nameI18n: true,
            type: true,
            isAcceptingOrders: true,
            pausedReason: true,
            leadTimeMinutes: true,
            _count: { select: { tables: true, outletMenuItems: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}
