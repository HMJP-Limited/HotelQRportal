import { executiveLinks, requestNotices } from '../order/executive-display.js';
import { timedBill, ticketClock } from '../finance/bill-balance.js';
import { personalAccess } from './my-access.js';
import { myTasks } from './tasks.js';
import { staffPageAccess } from './page-access.js';
import { authorize } from '../manager/transaction-policy.js';
import { manager as managesDepartment } from '../service/teams.js';
import { storedBrand } from '../common/hotel-identity.js';
import { reserveStockLine, settleStockReservation } from '../catalog/catalog-inventory.js';
import { Injectable, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { DeliveryExceptionInput } from '@hotelqr/contracts';
import { OrderService } from '../order/order.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { AuditService } from '../audit/audit.service.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { NotificationService } from '../notification/notification.service.js';
import { PaymentService } from '../payment/payment.service.js';
import { PmsService } from '../pms/pms.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export function isService(snapshot: unknown) {
  return Boolean((snapshot as { serviceType?: string } | null)?.serviceType);
}
const prepLines: Prisma.OrderItemWhereInput = {
  menuItemSnapshot: { path: ['serviceType'], equals: Prisma.AnyNull },
};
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

  async workspaceTheme(user: StaffUserData, theme?: 'accounts' | 'stores', _propertyId?: string) {
    if (theme || user.lockedStation || !user.roles.length)
      throw new ForbiddenException('Themes are managed in QR Admin.');
    return { theme: null };
  }

  myAccess(user: StaffUserData) {
    return personalAccess(this.prisma, user);
  }

  async myPageAccess(user: StaffUserData) {
    const grants = await myTasks(this.prisma, user);
    const properties = grants.length
      ? await this.prisma.property.findMany({
          where: { id: { in: grants.map((g) => g.propertyId) } },
          select: {
            id: true,
            name: true,
            baseCurrency: true,
            timeZone: true,
            locale: true,
            allergenStandard: true,
            allergensEnabled: true,
            allergenTags: true,
          },
        })
      : [];
    return { grants, properties };
  }
  pageAccess(user: StaffUserData, propertyId: string, view?: string, path?: string) {
    return staffPageAccess(this.prisma, user, propertyId, view, path);
  }

  async hotelInformation(user: StaffUserData, propertyId: string) {
    if (!user.roles.some((r) => r.propertyId === propertyId)) throw new ForbiddenException();
    const property = await this.prisma.property.findUniqueOrThrow({
      where: { id: propertyId },
      select: { name: true, branding: true },
    });
    return storedBrand(property).identity;
  }

  async getAccessibleOutlets(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    const groupWide = user.roleAssignments.some(
      (assignment) => assignment.role === 'group_admin' && !assignment.outletId,
    );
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
        daypartOverride: true,
        daypartOverrideUntil: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Mobile waiter board: only operational data required to serve and settle active tables. */
  async getWaiterBoard(outletId: string, actor: StaffUserData) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: {
        id: true,
        propertyId: true,
        nameI18n: true,
        isAcceptingOrders: true,
        property: { select: { allergensEnabled: true } },
      },
    });
    if (!outlet) throw new BadRequestException('Outlet not found');
    const excluded = managesDepartment(actor, outletId, outlet.propertyId)
      ? []
      : await this.prisma.$queryRaw<
          { id: string }[]
        >`select r.id from service_requests r join service_teams t on t."outletId"=r."outletId" and t.team=r."serviceTeam" where r."outletId"=${outletId} and r.status in ('open','claimed') and cardinality(t.members)>0 and not (${actor.id}=any(t.members))`;
    const [orders, tables, requests] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          outletId,
          isSynthetic: false,
          status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
        },
        select: {
          id: true,
          number: true,
          status: true,
          revision: true,
          totalMinor: true,
          currency: true,
          paymentMethod: true,
          claimedByStaff: true,
          placedAt: true,
          table: { select: { id: true, label: true, section: true, seats: true } },
          room: { select: { id: true, number: true, floor: true, wing: true } },
          items: {
            select: {
              id: true,
              menuItemSnapshot: true,
              quantity: true,
              status: true,
              linePriceMinor: true,
            },
          },
          payments: {
            select: { id: true, status: true, amountMinor: true, refundedAmountMinor: true },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { placedAt: 'asc' },
      }),
      this.prisma.table.findMany({
        where: { outletId },
        select: { id: true, label: true, section: true, seats: true },
        orderBy: { label: 'asc' },
      }),
      this.prisma.serviceRequest.findMany({
        where: {
          outletId,
          id: { notIn: excluded.map((r) => r.id) },
          status: { in: ['open', 'claimed'] },
        },
        select: {
          id: true,
          type: true,
          details: true,
          status: true,
          createdAt: true,
          assignedStaffId: true,
          guestSession: {
            select: {
              table: { select: { id: true, label: true, section: true } },
              room: { select: { id: true, number: true, floor: true, wing: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      outlet,
      orders: orders.map((order) =>
        this.allergenView(order, outlet.property?.allergensEnabled !== false),
      ),
      tables,
      requests,
      generatedAt: new Date().toISOString(),
    };
  }

  // ─── Kitchen KDS (FR-KT-001..010) ───

  async kitchenOps(id: string, actor: StaffUserData, input: unknown, write = false) {
    const site = await this.prisma.outlet.findUniqueOrThrow({
      where: { id },
      select: { propertyId: true },
    });
    const lock = this.kdsStation(actor, site.propertyId, id);
    const ops = await import('./kitchen-ops.js');
    return write
      ? ops.kitchenWrite(this.prisma, id, actor, lock, input)
      : ops.kitchenDesk(this.prisma, id, actor, lock, input);
  }
  async dailyKitchen(id: string, actor: StaffUserData, query: unknown) {
    const site = await this.prisma.outlet.findUniqueOrThrow({
      where: { id },
      select: { propertyId: true },
    });
    const station = await this.dutyStation(actor, site.propertyId, id);
    const { dailyKitchen } = await import('./kitchen-report.js');
    return dailyKitchen(this.prisma, id, station, query, actor);
  }

  async kitchenRequests(outletId: string, user: StaffUserData) {
    const outlet = await this.prisma.outlet.findUniqueOrThrow({
      where: { id: outletId },
      select: { propertyId: true },
    });
    const station = await this.dutyStation(user, outlet.propertyId, outletId);
    return requestNotices(this.prisma, outlet.propertyId, [outletId], { station });
  }

  async kitchenPrinting(outletId: string, user: StaffUserData) {
    const outlet = await this.prisma.outlet.findUniqueOrThrow({
      where: { id: outletId },
      select: { propertyId: true },
    });
    const duty = await this.dutyStation(user, outlet.propertyId, outletId);
    const { kitchenPolicy } = await import('../printer/kitchen-policy.js');
    return {
      enabled: !duty && (await kitchenPolicy(this.prisma, outletId)),
      now: Date.now(),
    };
  }
  async kitchens(outletId: string, actor: StaffUserData) {
    const outlet = await this.prisma.outlet.findUniqueOrThrow({
      where: { id: outletId },
      select: { propertyId: true, printRoutes: true },
    });
    const station = await this.dutyStation(actor, outlet.propertyId, outletId);
    const { readRoutes } = await import('../printer/routes.js');
    return (readRoutes(outlet.printRoutes).kitchens ?? [])
      .map(({ id, name, stations }) => ({
        id,
        name,
        stations: stations.filter((s) => !station || s === station),
      }))
      .filter((k) => k.stations.length);
  }
  /** GET /staff/outlet/:id/kds — active tickets excluding synthetic (FR-KT-010). */
  async getKdsTickets(outletId: string, actor?: StaffUserData, unified = false) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true, property: { select: { allergensEnabled: true } } },
    });
    if (!outlet) throw new BadRequestException('Outlet not found');
    const station = actor ? await this.dutyStation(actor, outlet.propertyId, outletId) : undefined;
    const routed = await this.prisma.$queryRaw<
      { id: string }[]
    >`select distinct o.id from active_orders o join prep_tickets t on t.order_id=o.id where o."outletId"=${outletId} and o.status in ('placed','accepted','preparing')
      union
      select order_id from active_owner_orders where outlet_id=${outletId} and order_id is not null
        and snapshot ? 'draft' and state not in ('approved','personal')
      union
      select a."targetId" as id from audit_logs a
      join active_orders o on o.id=a."targetId" and o."outletId"=${outletId}
      where a."propertyId"=o."propertyId" and a.action='kitchen.queue_hidden'
        and a."targetType"='kds_ticket' and a.after->>'outletId'=${outletId}
        and o.status='placed' and not exists (
          select 1 from audit_logs undo where undo.action='kitchen.queue_restored'
          and undo."targetType"='kds_ticket' and undo."targetId"=a."targetId"
          and undo."propertyId"=a."propertyId" and undo."createdAt">a."createdAt"
        )`;
    const rawTickets = await this.prisma.order.findMany({
      where: {
        outletId,
        id: { notIn: routed.map((t) => t.id) },
        isSynthetic: false,
        status: { in: ['placed', 'accepted', 'preparing'] },
        OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
        ...(station ? { items: { some: { outletMenuItem: { kitchenStation: station } } } } : {}),
      },
      include: {
        ...timedBill,
        items: {
          ...(station ? { where: { outletMenuItem: { kitchenStation: station } } } : {}),
          include: {
            outletMenuItem: {
              select: {
                availability86s: {
                  where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
                  select: { id: true, reason: true, expiresAt: true },
                },
                kitchenStation: true,
              },
            },
          },
        },
        events: { orderBy: { createdAt: 'desc' }, take: 1 },
        printJob: {
          select: { status: true, attempts: true, lastError: true, printedAt: true },
        },
      },
      orderBy: { placedAt: 'asc' },
    });
    const routes =
      unified && actor
        ? await (
            await import('../manager/pos-operations.js')
          ).kitchenRoutes(this.prisma, outlet.propertyId, actor, outletId)
        : [];
    const ids = [...rawTickets.map((t) => t.id), ...routes.map((t) => t.order_id)];
    const links = unified
      ? await (
          await import('./kitchen-labels.js')
        ).kitchenLabels(this.prisma, outlet.propertyId, ids)
      : await executiveLinks(this.prisma, outlet.propertyId, ids);
    const parents = routes.length
      ? await this.prisma.order.findMany({
          where: { propertyId: outlet.propertyId, id: { in: routes.map((r) => r.order_id) } },
          select: {
            id: true,
            number: true,
            dailyNumber: true,
            placedAt: true,
            scheduledFor: true,
            releaseAt: true,
            items: {
              where: { id: { in: routes.flatMap((r) => r.lines.map((l) => l.id)) } },
              select: {
                id: true,
                outletMenuItemId: true,
                outletMenuItem: { select: { kitchenStation: true } },
              },
            },
          },
        })
      : [];
    const portions = routes.flatMap((r) => {
      const order = parents.find((o) => o.id === r.order_id);
      if (!order) return [];
      const tags = links.get(order.id);
      const items = r.lines.flatMap((l) => {
        const i = order.items.find((item) => item.id === l.id);
        if (!i) return [];
        const kitchenStation = r.section === 'drinks' ? 'bar' : i.outletMenuItem.kitchenStation;
        if (station && kitchenStation !== station) return [];
        return [
          {
            ...i,
            quantity: l.qty,
            status: r.stage === 'preparing' ? 'preparing' : 'pending',
            outletMenuItem: { ...i.outletMenuItem, kitchenStation, availability86s: [] },
            menuItemSnapshot: {
              name: l.name,
              notes: [...l.options, l.notes].filter(Boolean).join(' · '),
              allergenTags: l.allergens,
            },
          },
        ];
      });
      if (!items.length) return [];
      return [
        this.allergenView(
          {
            ...order,
            ...tags,
            placedAt: tags?.executiveRequestedAt ?? order.placedAt,
            id: r.id,
            status: r.stage === 'waiting' ? 'placed' : r.stage,
            revision: r.revision,
            acceptedAt: r.accepted_at,
            notes: r.location,
            items,
            mixedStation: items.length !== r.lines.length,
            printJob: null,
            route: {
              property: outlet.propertyId,
              destination: outletId,
              origin: r.origin,
              section: r.section,
              printState: r.print_state,
            },
          },
          outlet.property.allergensEnabled !== false,
        ),
      ];
    });
    const combine = <T extends { placedAt: Date }>(local: T[]) =>
      [...local, ...portions].sort((a, b) => +a.placedAt - +b.placedAt);
    const tickets = rawTickets
      .map((t) => ({
        ...ticketClock(t),
        ...links.get(t.id),
        placedAt: links.get(t.id)?.executiveRequestedAt ?? t.placedAt,
      }))
      .filter((t) => !t.items.length || t.items.some((i) => !isService(i.menuItemSnapshot)))
      .map((t) => ({ ...t, items: t.items.filter((i) => !isService(i.menuItemSnapshot)) }));
    if (station && (actor?.lockedStation || actor?.roles.some((r) => r.role === 'kitchen'))) {
      const mixed = await this.prisma.order.findMany({
        where: {
          outletId,
          id: { in: tickets.map((t) => t.id) },
          items: { some: { ...prepLines, outletMenuItem: { kitchenStation: { not: station } } } },
        },
        select: { id: true },
      });
      const shared = new Set(mixed.map((t) => t.id));
      return combine(
        tickets.map((ticket) => ({
          ...this.allergenView(ticket, outlet.property?.allergensEnabled !== false),
          mixedStation: shared.has(ticket.id),
        })),
      );
    }
    return combine(
      tickets.map((ticket) =>
        this.allergenView(ticket, outlet.property?.allergensEnabled !== false),
      ),
    );
  }

  async setDaypartOverride(outletId: string, daypart: string, expiresAtValue: string) {
    const allowed = ['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'];
    const expiresAt = new Date(expiresAtValue);
    if (!allowed.includes(daypart) || !Number.isFinite(expiresAt.getTime())) {
      throw new BadRequestException('A valid daypart and expiry are required');
    }
    const now = Date.now();
    if (expiresAt.getTime() <= now || expiresAt.getTime() > now + 7 * 86_400_000) {
      throw new BadRequestException('Daypart override expiry must be within the next 7 days');
    }
    return this.prisma.outlet.update({
      where: { id: outletId },
      data: { daypartOverride: daypart, daypartOverrideUntil: expiresAt },
      select: { id: true, daypartOverride: true, daypartOverrideUntil: true },
    });
  }

  clearDaypartOverride(outletId: string) {
    return this.prisma.outlet.update({
      where: { id: outletId },
      data: { daypartOverride: null, daypartOverrideUntil: null },
      select: { id: true, daypartOverride: true, daypartOverrideUntil: true },
    });
  }

  /** POST /staff/orders/:id/accept — accept ticket (FR-KT-003). */
  private async requireLocalTicket(orderId: string) {
    if (
      (
        await this.prisma.$queryRaw<unknown[]>`select 1 from prep_tickets where order_id=${orderId}
          union all select 1 from active_owner_orders where order_id=${orderId} and snapshot ? 'draft'
            and state not in ('approved','personal') limit 1`
      ).length
    )
      throw new BadRequestException(
        'Check approval or use Preparation tickets for a routed order.',
      );
  }
  async acceptOrder(orderId: string, actorId: string) {
    await this.requireLocalTicket(orderId);
    const current = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (
      current &&
      ['accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered'].includes(current.status)
    ) {
      return this.orderService.getOrder(orderId);
    }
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
    }

    if (dbOrder) this.realtime.emitOrderUpdated(dbOrder.outletId, order);

    return order;
  }

  /** POST /staff/orders/:id/reject — reject with mandatory reason (FR-KT-009). */
  async checkTransaction(
    user: import('../common/decorators/request.decorators.js').StaffUserData,
    id: string,
    reason: string,
    items?: string[],
  ) {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 500)
      throw new BadRequestException('A reason is required.');
    const o = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: { items: true, payments: true, cashCollections: true, pmsPostings: true },
    });
    if (o.paymentMethod === 'owner_internal')
      throw new BadRequestException('Use Executive Orders.');
    const amount = items
      ? o.items
          .filter((i) => items.includes(i.id) || i.status === 'missing')
          .reduce((a, i) => a + i.linePriceMinor, 0)
      : o.totalMinor;
    const r = await authorize(
      this.prisma,
      user,
      o,
      items ? 'partial_void' : 'cancel',
      amount,
      !!items,
    );
    if (r.review)
      throw new BadRequestException('Independent approval required. Use Home → Transactions.');
    if (
      o.payments.some((p) => p.status === 'captured' || p.status === 'authorised') ||
      o.cashCollections.length ||
      o.pmsPostings.length
    ) {
      const refund = await authorize(this.prisma, user, o, 'refund', amount);
      if (refund.review) throw new BadRequestException('Use the refund approval workflow.');
    }
  }
  async rejectOrder(orderId: string, actorId: string, reason: string) {
    if (!reason || reason.trim().length === 0) {
      throw new BadRequestException({
        error: { code: 'REASON_REQUIRED', message: 'Mandatory reason required for rejection' },
      });
    }

    const financial = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: { where: { status: { in: ['authorised', 'captured'] } } } },
    });
    if (!financial || financial.status !== 'placed') {
      throw new BadRequestException('Only a newly placed ticket can be rejected');
    }
    for (const payment of financial.payments) {
      if (payment.status === 'authorised') {
        await this.payments.voidAuthorization(payment.id, `kds-reject:${orderId}:${payment.id}`);
      } else {
        await this.payments.refund(payment.id, undefined, `kds-reject:${orderId}:${payment.id}`);
      }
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
    await this.requireLocalTicket(orderId);
    if (!['preparing', 'ready'].includes(newStatus)) {
      throw new BadRequestException({
        error: { code: 'INVALID_KDS_STATUS', message: 'Kitchen may advance to preparing or ready' },
      });
    }
    const current = await this.prisma.order.findUnique({ where: { id: orderId } });
    const completedStates =
      newStatus === 'preparing'
        ? ['preparing', 'ready', 'out_for_delivery', 'delivered']
        : ['ready', 'out_for_delivery', 'delivered'];
    if (current && completedStates.includes(current.status)) {
      return this.orderService.getOrder(orderId);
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
        where: { orderId, id: { in: uniqueIds }, ...prepLines },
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

  async updateItemStatus(orderId: string, itemId: string, status: string, actor: StaffUserData) {
    await this.requireLocalTicket(orderId);
    if (!['pending', 'preparing', 'done'].includes(status)) {
      throw new BadRequestException('Invalid item status');
    }
    const existing = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId },
      include: { order: true, outletMenuItem: { select: { kitchenStation: true } } },
    });
    if (!existing) throw new BadRequestException('Order item not found');
    if (isService(existing.menuItemSnapshot)) throw new ForbiddenException('Use Service Centre');
    const station = await this.dutyStation(
      actor,
      existing.order.propertyId,
      existing.order.outletId,
    );
    if (station && existing.outletMenuItem.kitchenStation !== station) {
      throw new ForbiddenException('This item belongs to another preparation station');
    }
    if (
      existing?.status === status ||
      (existing && ['ready', 'out_for_delivery', 'delivered'].includes(existing.order.status))
    ) {
      return this.orderService.getOrder(orderId);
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
          actorId: actor.id,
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
  async mark86(outletMenuItemId: string, reason: string, actor: StaffUserData, expiresAt?: string) {
    if (!reason?.trim()) throw new BadRequestException('86 reason is required');
    const omi = await this.prisma.outletMenuItem.findUnique({
      where: { id: outletMenuItemId },
      include: { outlet: { select: { propertyId: true } } },
    });
    if (!omi) throw new BadRequestException('Outlet menu item not found');
    const station = await this.dutyStation(actor, omi.outlet.propertyId, omi.outletId);
    if (station && omi.kitchenStation !== station) {
      throw new ForbiddenException('This item belongs to another preparation station');
    }
    await this.prisma.availability86.deleteMany({ where: { outletMenuItemId } });
    await this.prisma.availability86.create({
      data: {
        outletMenuItemId,
        reason,
        createdBy: actor.id,
        expiresAt: expiresAt ? new Date(expiresAt) : undefined,
      },
    });

    this.realtime.emitMenu86(omi.outletId, { outletMenuItemId, is86d: true });

    await this.audit.log({
      actorId: actor.id,
      actorType: 'kitchen',
      action: 'menu_item.86d',
      targetType: 'outlet_menu_item',
      targetId: outletMenuItemId,
      after: { reason, expiresAt: expiresAt ?? null },
    });

    return { outletMenuItemId, is86d: true };
  }

  /** DELETE /staff/outlet-menu/:id/86 — re-enable item (FR-KT-006). */
  async unmark86(outletMenuItemId: string, actor: StaffUserData) {
    const omi = await this.prisma.outletMenuItem.findUnique({
      where: { id: outletMenuItemId },
      include: { outlet: { select: { propertyId: true } } },
    });
    if (!omi) throw new BadRequestException('Outlet menu item not found');
    const station = await this.dutyStation(actor, omi.outlet.propertyId, omi.outletId);
    if (station && omi.kitchenStation !== station) {
      throw new ForbiddenException('This item belongs to another preparation station');
    }
    await this.prisma.availability86.deleteMany({ where: { outletMenuItemId } });

    this.realtime.emitMenu86(omi.outletId, { outletMenuItemId, is86d: false });
    await this.audit.log({
      actorId: actor.id,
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
    const now = new Date();
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true, property: { select: { allergensEnabled: true } } },
    });
    if (!outlet) throw new BadRequestException('Outlet not found');
    const [tickets, shifts] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          outletId,
          isSynthetic: false,
          OR: [
            { status: 'ready' },
            { status: { in: ['out_for_delivery', 'partial_void'] }, claimedByStaff: runnerId },
          ],
        },
        include: {
          ...timedBill,
          items: true,
          room: true,
          table: true,
          deliveryExceptions: true,
          deliveryProof: true,
        },
        orderBy: { readyAt: 'asc' },
      }),
      this.prisma.staffShift.findMany({
        where: {
          propertyId: outlet.propertyId,
          OR: [{ outletId }, { outletId: null }],
          role: 'runner',
          status: 'scheduled',
          startsAt: { lte: now },
          endsAt: { gt: now },
          user: { status: 'active' },
        },
        select: { userId: true },
        orderBy: { userId: 'asc' },
      }),
    ]);
    const runnerIds = [...new Set([runnerId, ...shifts.map((shift) => shift.userId)])].sort();
    const loads = new Map(runnerIds.map((id) => [id, 0]));
    for (const ticket of tickets) {
      if (ticket.claimedByStaff && loads.has(ticket.claimedByStaff)) {
        loads.set(ticket.claimedByStaff, (loads.get(ticket.claimedByStaff) ?? 0) + 1);
      }
    }
    const recommendations = new Map<string, string>();
    const unclaimed = tickets
      .filter((ticket) => ticket.status === 'ready' && !ticket.claimedByStaff)
      .sort(
        (left, right) =>
          this.routeKey(left).localeCompare(this.routeKey(right)) ||
          (left.readyAt?.getTime() ?? 0) - (right.readyAt?.getTime() ?? 0),
      );
    for (const ticket of unclaimed) {
      const recommended = runnerIds.reduce((best, candidate) => {
        const candidateLoad = loads.get(candidate) ?? 0;
        const bestLoad = loads.get(best) ?? 0;
        return candidateLoad < bestLoad ? candidate : best;
      }, runnerIds[0]!);
      recommendations.set(ticket.id, recommended);
      loads.set(recommended, (loads.get(recommended) ?? 0) + 1);
    }

    return tickets
      .map(ticketClock)
      .map((ticket) => this.allergenView(ticket, outlet.property?.allergensEnabled !== false))
      .map((ticket) => ({
        ...ticket,
        routeGroup: this.routeKey(ticket),
        recommendedRunnerId: ticket.claimedByStaff ?? recommendations.get(ticket.id) ?? runnerId,
        recommendedForCurrentRunner:
          (ticket.claimedByStaff ?? recommendations.get(ticket.id) ?? runnerId) === runnerId,
      }))
      .sort((left, right) => {
        const leftPriority =
          left.claimedByStaff === runnerId ? 0 : left.recommendedForCurrentRunner ? 1 : 2;
        const rightPriority =
          right.claimedByStaff === runnerId ? 0 : right.recommendedForCurrentRunner ? 1 : 2;
        return (
          leftPriority - rightPriority ||
          left.routeGroup.localeCompare(right.routeGroup) ||
          (left.readyAt?.getTime() ?? 0) - (right.readyAt?.getTime() ?? 0)
        );
      })
      .map((ticket, index) => ({ ...ticket, routeRank: index + 1 }));
  }

  private allergenView<T extends { items: Array<{ menuItemSnapshot: Prisma.JsonValue }> }>(
    ticket: T,
    enabled: boolean,
  ) {
    return {
      ...ticket,
      allergensEnabled: enabled,
      items: enabled
        ? ticket.items
        : ticket.items.map((item) => ({
            ...item,
            menuItemSnapshot: {
              ...(item.menuItemSnapshot as Prisma.JsonObject),
              allergenTags: [],
              allergenAcknowledgements: [],
            },
          })),
    };
  }

  private routeKey(ticket: {
    room: { floor: string | null; section: string | null } | null;
    table: { section: string | null } | null;
  }) {
    const floor = ticket.room?.floor?.trim() ?? '';
    const numericFloor = Number.parseInt(floor, 10);
    const sortableFloor = Number.isFinite(numericFloor)
      ? String(numericFloor).padStart(5, '0')
      : `99999-${floor}`;
    const section = ticket.room?.section ?? ticket.table?.section ?? 'unassigned';
    return `${sortableFloor}:${section.toLowerCase()}`;
  }

  async getReplacementItems(outletId: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { property: { select: { allergensEnabled: true } } },
    });
    const items = await this.prisma.outletMenuItem.findMany({
      where: {
        outletId,
        isAvailable: true,
        menuItem: { isActive: true },
        availability86s: { none: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } },
      },
      include: { menuItem: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return items.map((item) => {
      const names = item.menuItem.baseNameI18n as Record<string, string>;
      return {
        id: item.id,
        name: names.en ?? Object.values(names)[0] ?? 'Menu item',
        allergenTags: outlet?.property.allergensEnabled === false ? [] : item.menuItem.allergenTags,
      };
    });
  }

  /** POST /staff/orders/:id/claim — runner claims ticket (FR-RN-002). */
  async claimOrder(orderId: string, runnerId: string) {
    const current = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (
      current?.claimedByStaff === runnerId &&
      ['ready', 'partial_void'].includes(current.status)
    ) {
      return this.orderService.getOrder(orderId);
    }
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
    }
    return result;
  }

  /** POST /staff/orders/:id/delivered — mark delivered (FR-RN-004). */
  async markDelivered(orderId: string, runnerId: string) {
    const current = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (current?.status === 'delivered') {
      await this.payments.captureAuthorisedForOrder(orderId, 'delivered');
      return this.orderService.getOrder(orderId);
    }
    const result = await this.orderService.transitionStatus(
      orderId,
      'delivered',
      'runner',
      runnerId,
    );
    await this.payments.captureAuthorisedForOrder(orderId, 'delivered');

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (order?.guestSessionId) {
      this.realtime.emitOrderStatus(order.guestSessionId, order.propertyId, order.outletId, {
        orderId,
        status: 'delivered',
        revision: order.revision,
      });
    }

    return result;
  }

  /** POST /staff/orders/:id/partial-void — void specific line items (FR-RN-005). */
  async partialVoid(
    orderId: string,
    itemIds: string[],
    reason: string,
    actorId: string,
    canOverrideClaim = false,
  ) {
    if (!itemIds.length || new Set(itemIds).size !== itemIds.length) {
      throw new BadRequestException('At least one unique order item is required');
    }
    let result;
    for (const itemId of itemIds) {
      result = await this.markDeliveryException(
        orderId,
        {
          itemId,
          type: 'missing',
          reason,
          substituteOutletMenuItemId: null,
          allergenAcknowledgements: [],
        },
        actorId,
        canOverrideClaim,
      );
    }
    return result ?? this.orderService.getOrder(orderId);
  }

  async markDeliveryException(
    orderId: string,
    input: DeliveryExceptionInput,
    actorId: string,
    canOverrideClaim: boolean,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, property: { select: { allergensEnabled: true } } },
    });
    if (!order || !['ready', 'out_for_delivery', 'partial_void'].includes(order.status)) {
      throw new BadRequestException('Delivery exceptions require an active runner ticket');
    }
    if (!canOverrideClaim && order.claimedByStaff !== actorId) {
      throw new BadRequestException('Only the runner who claimed this ticket may resolve an item');
    }

    const prior = await this.prisma.deliveryException.findUnique({
      where: { orderItemId: input.itemId },
    });
    if (prior) {
      if (prior.orderId !== orderId || prior.type !== input.type) {
        throw new BadRequestException('This item already has a different delivery resolution');
      }
      await this.executeDeliveryException(prior.id);
      return this.orderService.getOrder(orderId);
    }
    const item = order.items.find((candidate) => candidate.id === input.itemId);
    if (!item || ['missing', 'substituted', 'void'].includes(item.status)) {
      throw new BadRequestException('Order item is unavailable for delivery resolution');
    }

    let substituteSnapshot: Prisma.InputJsonValue | undefined;
    if (input.type === 'substituted') {
      const substitute = await this.prisma.outletMenuItem.findFirst({
        where: {
          id: input.substituteOutletMenuItemId!,
          outletId: order.outletId,
          isAvailable: true,
          menuItem: { isActive: true },
          availability86s: {
            none: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          },
        },
        include: { menuItem: true },
      });
      if (!substitute || substitute.id === item.outletMenuItemId) {
        throw new BadRequestException('Choose a different available replacement from this outlet');
      }
      const acknowledgements = new Set(input.allergenAcknowledgements);
      const unacknowledged = substitute.menuItem.allergenTags.filter(
        (allergen) =>
          order.property?.allergensEnabled !== false && !acknowledgements.has(allergen as never),
      );
      if (unacknowledged.length) {
        throw new BadRequestException({
          error: {
            code: 'SUBSTITUTE_ALLERGEN_ACK_REQUIRED',
            message: 'Confirm allergen disclosure before recording this replacement',
            details: { allergens: unacknowledged },
          },
        });
      }
      const names = substitute.menuItem.baseNameI18n as Record<string, string>;
      substituteSnapshot = {
        outletMenuItemId: substitute.id,
        name: names.en ?? Object.values(names)[0] ?? 'Replacement item',
        priceMinor: substitute.priceMinor,
        currency: substitute.currency,
        allergenTags:
          order.property?.allergensEnabled === false ? [] : substitute.menuItem.allergenTags,
        dietaryTags: substitute.menuItem.dietaryTags,
        allergenAcknowledgements:
          order.property?.allergensEnabled === false ? [] : input.allergenAcknowledgements,
      };
    }

    let exception;
    try {
      exception = await this.prisma.$transaction(async (tx) => {
        const fresh = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
        const adjustment = input.type === 'missing' ? this.missingAdjustment(fresh, item) : null;
        await settleStockReservation(
          tx,
          item.id,
          'fulfill',
          actorId,
          `Delivery ${input.type}: ${input.reason}. Record a physical return separately if recovered.`,
        );
        if (input.type === 'substituted')
          await reserveStockLine(
            tx,
            fresh,
            input.substituteOutletMenuItemId!,
            `${item.id}:substitute`,
            item.quantity,
          );
        const created = await tx.deliveryException.create({
          data: {
            orderId,
            orderItemId: item.id,
            type: input.type,
            reason: input.reason,
            substituteOutletMenuItemId: input.substituteOutletMenuItemId,
            substituteSnapshot,
            adjustmentMinor: adjustment?.adjustmentMinor ?? 0,
            createdBy: actorId,
          },
        });
        await tx.orderItem.update({
          where: { id: item.id },
          data: { status: input.type, voidReason: input.reason },
        });
        const nextStatus = input.type === 'missing' ? 'partial_void' : fresh.status;
        const updated = await tx.order.updateMany({
          where: { id: orderId, revision: fresh.revision },
          data: {
            status: nextStatus,
            revision: { increment: 1 },
            ...(adjustment
              ? {
                  subtotalMinor: adjustment.subtotalMinor,
                  taxMinor: adjustment.taxMinor,
                  serviceChargeMinor: adjustment.serviceChargeMinor,
                  totalMinor: adjustment.totalMinor,
                  financialRevision: { increment: 1 },
                }
              : {}),
          },
        });
        if (updated.count !== 1) throw new BadRequestException('Ticket changed; refresh and retry');
        await tx.orderEvent.create({
          data: {
            orderId,
            fromStatus: fresh.status,
            toStatus: nextStatus,
            actorType: 'runner',
            actorId,
            note: `${input.type}: ${input.reason}`,
            revision: fresh.revision + 1,
          },
        });
        return created;
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      exception = await this.prisma.deliveryException.findUniqueOrThrow({
        where: { orderItemId: item.id },
      });
    }

    await this.executeDeliveryException(exception.id);
    const updatedOrder = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    this.realtime.emitOrderUpdated(
      updatedOrder.outletId,
      await this.orderService.getOrder(orderId),
    );
    if (updatedOrder.guestSessionId) {
      this.realtime.emitOrderStatus(
        updatedOrder.guestSessionId,
        updatedOrder.propertyId,
        updatedOrder.outletId,
        { orderId, status: updatedOrder.status, revision: updatedOrder.revision },
      );
    }
    await this.audit.log({
      actorId,
      actorType: 'runner',
      action: `order.delivery_${input.type}`,
      targetType: 'order_item',
      targetId: item.id,
      after: { orderId, exceptionId: exception.id, reason: input.reason },
    });
    return this.orderService.getOrder(orderId);
  }

  private missingAdjustment(
    order: {
      subtotalMinor: number;
      taxMinor: number;
      serviceChargeMinor: number;
      serviceChargeIsFixed?: boolean;
      tipMinor: number | null;
      totalMinor: number;
    },
    item: { linePriceMinor: number },
  ) {
    const subtotalMinor = Math.max(0, order.subtotalMinor - item.linePriceMinor);
    const ratio = order.subtotalMinor > 0 ? subtotalMinor / order.subtotalMinor : 0;
    const taxMinor = Math.round(order.taxMinor * ratio);
    const serviceChargeMinor =
      order.serviceChargeIsFixed && subtotalMinor > 0
        ? order.serviceChargeMinor
        : Math.round(order.serviceChargeMinor * ratio);
    const totalMinor = subtotalMinor + serviceChargeMinor + (order.tipMinor ?? 0);
    return {
      subtotalMinor,
      taxMinor,
      serviceChargeMinor,
      totalMinor,
      adjustmentMinor: Math.max(0, order.totalMinor - totalMinor),
    };
  }

  async assertWholeTicket(id: string, actor: StaffUserData) {
    if (actor.roles.some((r) => r.role === 'kitchen')) {
      const site = await this.prisma.order.findUniqueOrThrow({
        where: { id },
        select: { outletId: true, propertyId: true },
      });
      const duty = await this.dutyStation(actor, site.propertyId, site.outletId);
      if (
        duty &&
        (await this.prisma.orderItem.findFirst({
          where: { orderId: id, ...prepLines, outletMenuItem: { kitchenStation: { not: duty } } },
          select: { id: true },
        }))
      )
        throw new ForbiddenException('A supervisor must handle mixed station tickets.');
    }
    if (!actor.lockedStation) {
      const match = await this.prisma.orderItem.findFirst({
        where: { orderId: id, ...prepLines },
        select: { id: true },
      });
      if (!match) throw new ForbiddenException('No preparation items on this order');
      return;
    }
    if (!actor.propertyId) throw new ForbiddenException();
    const ticket = await this.prisma.order.findFirst({
      where: {
        id,
        propertyId: actor.propertyId,
        outletId: { in: actor.roles.flatMap((r) => (r.outletId ? [r.outletId] : [])) },
        items: {
          some: prepLines,
          none: { ...prepLines, outletMenuItem: { kitchenStation: { not: actor.lockedStation } } },
        },
      },
      select: { id: true },
    });
    if (!ticket) throw new ForbiddenException('A supervisor must handle mixed station tickets.');
  }

  private async dutyStation(actor: StaffUserData, propertyId: string, outletId: string) {
    const pin = this.kdsStation(actor, propertyId, outletId);
    if (
      !actor.roles.some(
        (r) =>
          r.role === 'kitchen' &&
          r.propertyId === propertyId &&
          (!r.outletId || r.outletId === outletId),
      )
    )
      return pin;
    const [profile] = await this.prisma.$queryRaw<
      { station: StaffUserData['lockedStation'] }[]
    >`select detail->>'station' station from kitchen_log where site=${outletId} and subject=${actor.id} and action='profile' order by created desc limit 1`;
    if (pin && profile?.station && pin !== profile.station)
      throw new ForbiddenException('Check kitchen station assignment.');
    return pin || profile?.station || undefined;
  }
  private kdsStation(actor: StaffUserData, propertyId: string, outletId: string) {
    if (
      actor.grants?.some(
        (g) =>
          g.propertyId === propertyId &&
          (!g.outletId || g.outletId === outletId) &&
          g.tasks.some((t) => t.startsWith('kitchen.')),
      )
    )
      return actor.lockedStation;
    const assignments = actor.roles.filter(
      (role) => role.propertyId === propertyId && (!role.outletId || role.outletId === outletId),
    );
    if (
      assignments.some((role) =>
        ['kitchen', 'manager', 'property_admin', 'group_admin'].includes(role.role),
      )
    ) {
      return actor.lockedStation;
    }
    if (
      (!actor.lockedStation || actor.lockedStation === 'bar') &&
      assignments.some((role) => role.role === 'bar')
    )
      return 'bar';
    throw new ForbiddenException('No preparation-station access for this outlet');
  }

  private async executeDeliveryException(id: string) {
    const exception = await this.prisma.deliveryException.findUnique({
      where: { id },
      include: { order: { include: { payments: { orderBy: { createdAt: 'asc' } } } } },
    });
    if (!exception || exception.status === 'completed') return exception;
    try {
      if (exception.type === 'missing' && exception.adjustmentMinor > 0) {
        if (exception.order.paymentMethod === 'card') {
          let remaining = exception.adjustmentMinor;
          for (const payment of exception.order.payments) {
            const available = payment.amountMinor - (payment.refundedAmountMinor ?? 0);
            if (
              ['captured', 'refund_pending', 'refund_unknown', 'refunded'].includes(
                payment.status,
              ) &&
              available > 0 &&
              remaining > 0
            ) {
              const amount = Math.min(available, remaining);
              await this.payments.refund(
                payment.id,
                amount,
                `delivery-exception:${exception.id}:${payment.id}`,
              );
              remaining -= amount;
            }
          }
          if (remaining > 0) throw new BadRequestException('Captured funds are insufficient');
        } else if (exception.order.paymentMethod === 'room_charge') {
          await this.pms.reverseFolio(exception.orderId);
          await this.pms.postFolio(exception.orderId);
        }
      }
      return await this.prisma.$transaction(async (tx) => {
        const result = await tx.deliveryException.update({
          where: { id },
          data: { status: 'completed', executionError: null, completedAt: new Date() },
        });
        await enqueueOrderNotification(
          tx,
          exception.order,
          'delivery-exception:' + exception.id,
          exception.type === 'missing' ? 'delivery.missing' : 'delivery.substituted',
        );
        return result;
      });
    } catch (error) {
      await this.prisma.deliveryException.update({
        where: { id },
        data: { status: 'failed', executionError: (error as Error).message.slice(0, 1000) },
      });
      throw error;
    }
  }
}
