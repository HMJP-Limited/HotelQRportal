import { collectSystemFinance } from './system-finance.js';
import { collectOperationsBoard } from './operations-board.js';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  OverviewPeriodSchema,
  type OperationsQuery,
  type SystemFinanceQuery,
  type OverviewPeriod,
} from '@hotelqr/contracts';
import { collectSystemOverview, COMPLETED, money } from './system-overview.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  async overview(actor: StaffUserData, requestedPeriod: OverviewPeriod = '24h') {
    const period = OverviewPeriodSchema.parse(requestedPeriod);
    const properties = await this.scopedProperties(actor);
    const propertyIds = properties.map((property) => property.id);
    const now = new Date();
    return this.prisma.$transaction(
      async (db) => {
        const scope = { propertyId: { in: propertyIds } };
        const [system, pendingManagerActions, recentOrders, recentAudit, completed24h] =
          await Promise.all([
            collectSystemOverview(db, properties, period, now),
            db.managerActionRequest.count({ where: { ...scope, status: 'pending' } }),
            db.order.findMany({
              where: { ...scope, isSynthetic: false },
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
              orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
              take: 20,
            }),
            db.auditLog.findMany({
              where: scope,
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
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 20,
            }),
            period === '24h'
              ? Promise.resolve(null)
              : db.order.groupBy({
                  by: ['currency'],
                  where: {
                    ...scope,
                    paymentMethod: { not: 'owner_internal' },
                    isSynthetic: false,
                    status: { in: COMPLETED },
                    deliveredAt: { gte: new Date(now.getTime() - 86_400_000), lte: now },
                  },
                  _count: { _all: true },
                  _sum: { totalMinor: true },
                }),
          ]);
        return {
          generatedAt: now,
          scope: { mode: 'single_hotel' as const, properties: properties.length },
          navigation: {
            staffPortalOrigin:
              this.config.get<string>('staff.publicOrigin')?.trim() ||
              'http://hotelqrportal-staff:3002',
          },
          metrics: {
            activeOrders: system.orders.currentOpen + system.orders.olderOpen,
            atRiskOrders: system.orders.atRiskCurrent,
            completedOrders24h: completed24h
              ? completed24h.reduce((n, r) => n + r._count._all, 0)
              : system.orders.completed,
            revenue24h: completed24h
              ? completed24h.map((r) => ({
                  currency: r.currency,
                  amountMinor: Number(money(r._sum.totalMinor)),
                }))
              : system.finance.currencies
                  .filter((r) => r.completedOrderValueMinor !== '0')
                  .map((r) => ({
                    currency: r.currency,
                    amountMinor: Number(r.completedOrderValueMinor),
                  })),
            openServiceRequests: system.service.open + system.service.claimed,
            activeStaff: system.people.active,
            pendingManagerActions,
            openBusinessDays: system.finance.openCashDays,
            failedPrintJobs: system.queues.printing.failed,
            blockedInvoices: system.queues.invoices.failed,
          },
          system,
          properties,
          recentOrders,
          recentAudit,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20_000 },
    );
  }

  async operations(actor: StaffUserData, query: OperationsQuery) {
    const properties = await this.scopedProperties(actor);
    const property = properties.find((p) => p.id === query.propertyId);
    if (!property) throw new NotFoundException('Property not found');
    return this.prisma.$transaction(
      (db) => collectOperationsBoard(db, property, query, new Date()),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 15_000,
      },
    );
  }

  async finance(actor: StaffUserData, query: SystemFinanceQuery) {
    const properties = await this.scopedProperties(actor);
    return this.prisma.$transaction(
      (db) => collectSystemFinance(db, properties, query, new Date()),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 20_000,
      },
    );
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
            status: true,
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
