import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { reserveOrderStock, settleStockReservation } from '../catalog/catalog-inventory.js';
import { reloadActor } from '../manager/transaction-policy.js';
import { routeItems } from '../manager/pos-operations.js';
import { parseItemDayparts, resolveOutletDaypart } from '../menu/daypart.js';
import { firstOperator, recipients } from './order-attribution.js';

export const outletMoveInput = z.strictObject({
  id: z.uuid(),
  source: z.uuid(),
  destination: z.uuid().optional(),
  change: z
    .strictObject({
      revision: z.int().positive(),
      assignment: z.int().nonnegative(),
      total: z.int().positive(),
      staffId: z.uuid(),
      reason: z.string().trim().min(5).max(200),
    })
    .optional(),
});

export async function moveOutlet(
  db: PrismaClient,
  user: StaffUserData,
  propertyId: string,
  input: z.infer<typeof outletMoveInput>,
) {
  if (user.lockedStation || !user.id) throw new ForbiddenException();
  const { source, destination, change, id } = input;
  if (change && !destination) throw new BadRequestException('Select a receiving outlet.');
  return db
    .$transaction(
      async (tx) => {
        const actor = await reloadActor(tx, user.id);
        const manages = (outlet: string) =>
          actor.roles.some(
            (r) =>
              r.propertyId === propertyId &&
              (!r.outletId || r.outletId === outlet) &&
              (['manager', 'property_admin'].includes(r.role) ||
                (r.role === 'group_admin' && !r.outletId)),
          );
        if (!manages(source) || (destination && !manages(destination)))
          throw new ForbiddenException('Management access is required at both outlets.');
        if (change)
          await tx.$queryRaw`select id from orders where id=${id} and "propertyId"=${propertyId} and "outletId"=${source} for update`;
        const order = await tx.order.findFirst({
          where: {
            id,
            propertyId,
            outletId: source,
            outlet: { propertyId, status: 'active' },
            isSynthetic: false,
          },
          include: {
            events: firstOperator,
            attribution: true,
            items: { include: { outletMenuItem: { select: { menuItemId: true } } } },
            printJob: { select: { id: true } },
            _count: {
              select: {
                payments: true,
                cashCollections: true,
                cashMovements: true,
                cashPayouts: true,
                pmsPostings: true,
                firsRecords: true,
                deliveryExceptions: true,
                loyaltyEntries: true,
                managerActions: true,
              },
            },
          },
        });
        if (!order)
          throw new NotFoundException('Order no longer available at this outlet. Refresh orders.');
        const assignment = order.attribution?.version ?? 0;
        if (
          change &&
          (order.revision !== change.revision ||
            assignment !== change.assignment ||
            order.totalMinor !== change.total)
        )
          throw new ConflictException('Order changed. Refresh and review it again.');
        if (
          order.status !== 'placed' ||
          order.acceptedAt ||
          order.claimedByStaff ||
          order.scheduledFor ||
          order.diningCheckId ||
          order.loyaltyAccountId ||
          order.tipMinor ||
          order.printJob ||
          !order.totalMinor ||
          !order.items.length ||
          !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(order.paymentMethod) ||
          Object.values(order._count).some(Boolean) ||
          order.items.some(
            (i) =>
              i.status !== 'pending' ||
              (i.menuItemSnapshot as { serviceType?: string })?.serviceType,
          )
        )
          throw new ConflictException(
            'Move only newly placed, unpaid orders without shared checks, kitchen jobs or adjustments.',
          );
        const blocked = await tx.$queryRaw`select 1 from breakfast_actions where "orderId"=${id}
   union all select 1 from order_links where "originalId"=${id} or "duplicateId"=${id}
   union all select 1 from change_tickets where "orderId"=${id}
   union all select 1 from transaction_reviews where "orderId"=${id} and status='pending'`;
        if ((blocked as unknown[]).length)
          throw new ConflictException(
            'Breakfast, linked orders and orders under review cannot move.',
          );
        const tickets = await tx.$queryRaw<
          {
            id: string;
            stage: string;
            print_state: string;
            destination: string;
            revision: number;
          }[]
        >`select id,stage,print_state,destination,revision from prep_tickets where order_id=${id} for update`;
        const sales = await tx.$queryRaw<
          { id: string; staff_id: string | null; version: number; destination: string }[]
        >`select id,staff_id,version,destination from split_sales where order_id=${id} for update`;
        if (
          tickets.some(
            (t) => t.stage !== 'waiting' || t.print_state !== 'pending' || t.revision !== 1,
          ) ||
          sales.some((s) => s.version !== 1)
        )
          throw new ConflictException(
            'A kitchen ticket was handled or a split was reassigned. Review Split orders.',
          );
        if ([...sales, ...tickets].some((t) => !manages(t.destination)))
          throw new ForbiddenException('Access to every routed outlet is required.');
        const sites = await tx.outlet.findMany({
          where: { propertyId, status: 'active', isAcceptingOrders: true, id: { not: source } },
          include: { property: { select: { timeZone: true } } },
        });
        const outlets = sites
          .filter((o) => manages(o.id))
          .map((o) => ({ id: o.id, name: String((o.nameI18n as { en?: string }).en ?? o.id) }));
        const header = {
          outlets,
          revision: order.revision,
          assignment,
          total: order.totalMinor,
          room: !!order.roomId,
          table: !!order.tableId,
          tickets: tickets.length,
        };
        if (!destination) return { ...header, staff: [] };
        const site = sites.find((s) => s.id === destination);
        if (!site) throw new ConflictException('Choose a different open outlet at this hotel.');
        if (
          await tx.businessDay.findFirst({
            where: {
              outletId: { in: [source, destination, ...tickets.map((t) => t.destination)] },
              status: { not: 'open' },
              openedAt: { lte: order.placedAt },
              closedAt: { gte: order.placedAt },
            },
          })
        )
          throw new ConflictException('The order belongs to a closed business day.');
        const bindings = await tx.outletMenuItem.findMany({
          where: {
            outletId: destination,
            menuItemId: { in: order.items.map((i) => i.outletMenuItem.menuItemId) },
            isAvailable: true,
            currency: order.currency,
            menuItem: { propertyId, isActive: true },
            availability86s: {
              none: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            },
          },
        });
        const part = resolveOutletDaypart(site, site.property.timeZone, new Date());
        const lines = order.items.map((i) => {
          const binding = bindings.find(
            (b) =>
              b.menuItemId === i.outletMenuItem.menuItemId &&
              parseItemDayparts(b.availabilityWindows).some((d) => d === 'all_day' || d === part),
          );
          if (!binding)
            throw new ConflictException(
              'An item is unavailable at the receiving outlet. Check its menu and service hours.',
            );
          return { i, binding };
        });
        const staff = await recipients(tx, propertyId, [destination], [], change?.staffId);
        if (!change) return { ...header, staff };
        if (!staff.length)
          throw new ForbiddenException('Choose an active order taker at the receiving outlet.');
        // Retire only untouched tickets. Fresh IDs prevent a stale kitchen screen acting on the replacement.
        await tx.$executeRaw`delete from split_sales where order_id=${id}`;
        await tx.$executeRaw`delete from prep_tickets where order_id=${id}`;
        await tx.$executeRaw`delete from prep_orders where order_id=${id}`;
        const updated = await tx.order.update({
          where: { id },
          data: {
            outletId: destination,
            tableId: null,
            kdsNotifiedAt: null,
            revision: { increment: 1 },
            financialRevision: { increment: 1 },
            attribution: {
              upsert: {
                create: { staffId: change.staffId, propertyId, version: 1 },
                update: { staffId: change.staffId, version: { increment: 1 } },
              },
            },
            events: {
              create: {
                fromStatus: 'placed',
                toStatus: 'placed',
                actorType: 'staff',
                actorId: user.id,
                revision: order.revision + 1,
                note: 'Outlet transferred',
              },
            },
          },
        });
        const mapping = [];
        for (const { i, binding } of lines) {
          await settleStockReservation(tx, i.id, 'release', user.id, change.reason);
          const next = randomUUID();
          await tx.orderItem.delete({ where: { id: i.id } });
          await tx.orderItem.create({
            data: {
              id: next,
              orderId: id,
              outletMenuItemId: binding.id,
              menuItemSnapshot: i.menuItemSnapshot as Prisma.InputJsonValue,
              quantity: i.quantity,
              unitPriceMinor: i.unitPriceMinor,
              linePriceMinor: i.linePriceMinor,
              status: i.status,
            },
          });
          mapping.push({
            from: i.id,
            to: next,
            oldProduct: i.outletMenuItemId,
            product: binding.id,
          });
        }
        await routeItems(tx, id, undefined, change.staffId);
        await reserveOrderStock(tx, id);
        await tx.auditLog.create({
          data: {
            propertyId,
            actorId: user.id,
            actorType: 'staff',
            action: 'order.outlet_transferred',
            targetType: 'order',
            targetId: id,
            reason: change.reason,
            before: {
              outletId: source,
              staffId: order.attribution?.staffId ?? order.events[0]?.actorId ?? null,
              tableId: order.tableId,
              revision: order.revision,
              tickets,
              sales,
            } as Prisma.InputJsonObject,
            after: {
              outletId: destination,
              staffId: change.staffId,
              number: order.number,
              totalMinor: order.totalMinor,
              revision: updated.revision,
              mapping,
            },
          },
        });
        return { moved: true, revision: updated.revision };
      },
      { isolationLevel: 'Serializable', timeout: 15000 },
    )
    .catch((e) => {
      if (e?.code === 'P2034' || e?.code === 'P2002')
        throw new ConflictException('Order or outlet changed. Refresh before trying again.');
      throw e;
    });
}
