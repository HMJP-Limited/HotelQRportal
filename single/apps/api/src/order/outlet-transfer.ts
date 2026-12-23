import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { reserveOrderStock, settleStockReservation } from '../catalog/catalog-inventory.js';
import { reloadActor } from '../manager/transaction-policy.js';
import { routeItems } from '../manager/pos-operations.js';
import { parseItemDayparts, resolveOutletDaypart } from '../menu/daypart.js';
import { firstOperator, recipients } from './order-attribution.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { myTasks } from '../staff/tasks.js';
import { billNetDue, billPayments } from '../finance/bill-balance.js';

export async function outletMoveScope(
  tx: Prisma.TransactionClient,
  user: StaffUserData,
  propertyId: string,
) {
  if (user.lockedStation || !user.id) return { all: false, outlets: [] };
  const actor = await reloadActor(tx, user.id);
  const owners = actor.roles.filter((role) => role.role === 'group_admin' && !role.outletId);
  const all =
    actor.roles.some(
      (role) =>
        role.propertyId === propertyId &&
        (role.role === 'manager' || (role.role === 'property_admin' && !role.outletId)),
    ) || (await resolveStaffTenantScope(tx, owners)).propertyIds.has(propertyId);
  if (all) return { all, outlets: [] };
  const grants = (await myTasks(tx, actor)).filter(
    (grant) => grant.propertyId === propertyId && grant.tasks.includes('orders.move_outlet'),
  );
  return {
    all: grants.some((grant) => !grant.outletId),
    outlets: [
      ...new Set(
        [
          ...actor.roles
            .filter((role) => role.propertyId === propertyId && role.role === 'property_admin')
            .map((role) => role.outletId),
          ...grants.map((grant) => grant.outletId),
        ].filter((outlet): outlet is string => Boolean(outlet)),
      ),
    ],
  };
}

export const outletMoveInput = z.strictObject({
  id: z.uuid(),
  source: z.uuid(),
  destination: z.uuid().optional(),
  change: z
    .strictObject({
      revision: z.int().positive(),
      assignment: z.int().nonnegative(),
      total: z.int().positive(),
      paid: z.boolean().optional(),
      staffId: z.uuid().optional(), // Compatibility with older clients. Attribution is preserved.
      reason: z.string().trim().min(5).max(200),
    })
    .optional(),
});

function outletChoice(outlet: { id: string; nameI18n: unknown }) {
  return { id: outlet.id, name: String((outlet.nameI18n as { en?: string }).en ?? outlet.id) };
}

export async function moveOutlet(
  db: PrismaClient,
  user: StaffUserData,
  propertyId: string,
  input: z.infer<typeof outletMoveInput>,
) {
  return transferTransaction(db, async (tx) =>
    transferOrder(tx, user, propertyId, input, await outletMoveScope(tx, user, propertyId)),
  );
}

function transferTransaction<Result>(
  db: PrismaClient,
  action: (tx: Prisma.TransactionClient) => Promise<Result>,
) {
  return db
    .$transaction(action, { isolationLevel: 'Serializable', timeout: 15000 })
    .catch((error) => {
      if (
        error?.code === 'P2034' ||
        error?.code === 'P2002' ||
        (error?.code === 'P2010' && ['40001', '40P01'].includes(error.meta?.code))
      )
        throw new ConflictException('Order or outlet changed. Refresh before trying again.');
      throw error;
    });
}

async function transferOrder(
  tx: Prisma.TransactionClient,
  user: StaffUserData,
  propertyId: string,
  input: z.infer<typeof outletMoveInput>,
  scope: Awaited<ReturnType<typeof outletMoveScope>>,
  batch = false,
) {
  const { source, destination, change, id } = input;
  if (change && !destination) throw new BadRequestException('Select a receiving outlet.');
  const manages = (outlet: string) => scope.all || scope.outlets.includes(outlet);
  if (!manages(source) || (destination && !manages(destination)))
    throw new ForbiddenException('Move outlet permission is required at both outlets.');
  if (change && !batch)
    await tx.$queryRaw`select id from orders where id=${id} and "propertyId"=${propertyId} for update`;
  const order = await tx.order.findFirst({
    where: {
      id,
      propertyId,
      isSynthetic: false,
    },
    include: {
      events: firstOperator,
      attribution: true,
      ...billPayments,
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
  const [registered] = await tx.$queryRaw<{ outlet_id: string }[]>`
    SELECT outlet_id FROM paid_order_outlets WHERE order_id = ${id}
  `;
  if ((registered?.outlet_id ?? order.outletId) !== source)
    throw new NotFoundException('Order no longer available at this outlet. Refresh orders.');
  const assignment = order.attribution?.version ?? 0;
  if (
    change &&
    (order.revision !== change.revision ||
      assignment !== change.assignment ||
      order.totalMinor !== change.total)
  )
    throw new ConflictException('Order changed. Refresh and review it again.');
  const creditedStaff =
    order.attribution?.staffId ?? order.createdByStaff ?? order.events[0]?.actorId ?? null;
  const paid =
    (order.cashCollections.length > 0 || order.payments.length > 0) &&
    order.totalMinor > 0 &&
    billNetDue(order) === 0 &&
    !['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'].includes(order.status);
  if (change?.paid !== undefined && change.paid !== paid)
    throw new ConflictException('Payment status changed. Reopen Move outlet and review the order.');
  if (paid) {
    const unsettled = await tx.payment.findFirst({
      where: {
        orderId: id,
        status: {
          in: ['pending', 'authorised', 'refund_pending', 'refund_unknown', 'refund_initiating'],
        },
      },
      select: { id: true },
    });
    if (unsettled)
      throw new ConflictException(
        'Resolve the pending payment or refund before moving this order.',
      );
    const outlets = await tx.outlet.findMany({
      where: { propertyId, status: 'active', id: { not: source } },
      select: { id: true, nameI18n: true },
    });
    const choices = outlets.filter((outlet) => manages(outlet.id)).map(outletChoice);
    if (destination && !choices.some((outlet) => outlet.id === destination))
      throw new ConflictException('Choose a different active outlet at this hotel.');
    if (!change) {
      const originalStaff =
        !batch && creditedStaff
          ? await tx.user.findUnique({
              where: { id: creditedStaff },
              select: { id: true, name: true },
            })
          : null;
      return {
        outlets: choices,
        revision: order.revision,
        assignment,
        total: order.totalMinor,
        room: !!order.roomId,
        table: !!order.tableId,
        tickets: 0,
        paid,
        staff: originalStaff ? [originalStaff] : [],
      };
    }
    await tx.$executeRaw`
      INSERT INTO paid_order_outlets (order_id, outlet_id) VALUES (${id}, ${destination})
      ON CONFLICT (order_id) DO UPDATE SET outlet_id = EXCLUDED.outlet_id
    `;
    const revision = order.revision + 1;
    await tx.order.update({ where: { id }, data: { revision } });
    await tx.auditLog.create({
      data: {
        propertyId,
        actorId: user.id,
        actorType: 'staff',
        action: 'order.outlet_transferred',
        targetType: 'order',
        targetId: id,
        reason: change.reason,
        before: { outletId: source, staffId: creditedStaff, revision: order.revision },
        after: {
          outletId: destination!,
          paymentOutletId: order.outletId,
          paid,
          staffId: creditedStaff,
          number: order.number,
          totalMinor: order.totalMinor,
          revision,
        },
      },
    });
    return { moved: true, revision, paid };
  }
  if (
    registered ||
    order._count.payments ||
    order._count.cashCollections ||
    order._count.cashMovements
  )
    throw new ConflictException(
      'Finish settlement or resolve the payment before moving this order.',
    );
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
        i.status !== 'pending' || (i.menuItemSnapshot as { serviceType?: string })?.serviceType,
    )
  )
    throw new ConflictException(
      'Move only newly placed, unpaid orders without shared checks, kitchen jobs or adjustments.',
    );
  if (!(await tx.outlet.count({ where: { id: source, propertyId, status: 'active' } })))
    throw new ConflictException('The current outlet is inactive.');
  const blocked = await tx.$queryRaw`select 1 from breakfast_actions where "orderId"=${id}
   union all select 1 from order_links where "originalId"=${id} or "duplicateId"=${id}
   union all select 1 from change_tickets where "orderId"=${id}
   union all select 1 from transaction_reviews where "orderId"=${id} and status='pending'`;
  if ((blocked as unknown[]).length)
    throw new ConflictException('Breakfast, linked orders and orders under review cannot move.');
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
    tickets.some((t) => t.stage !== 'waiting' || t.print_state !== 'pending' || t.revision !== 1) ||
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
  const outlets = sites.filter((o) => manages(o.id)).map(outletChoice);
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
  if (!change) {
    const originalStaff =
      !batch && creditedStaff
        ? await tx.user.findUnique({
            where: { id: creditedStaff },
            select: { id: true, name: true },
          })
        : null;
    // Older mobile clients require a choice. The server never reassigns the order.
    const staff = originalStaff
      ? [originalStaff]
      : batch
        ? []
        : await recipients(tx, propertyId, [destination], []);
    return { ...header, staff };
  }
  // Retire only untouched tickets. Fresh IDs prevent a stale kitchen screen acting on the replacement.
  await tx.$executeRaw`delete from split_sales where order_id=${id}`;
  await tx.$executeRaw`delete from prep_tickets where order_id=${id}`;
  await tx.$executeRaw`delete from prep_orders where order_id=${id}`;
  const updated = await tx.order.update({
    where: { id },
    data: {
      outletId: destination,
      kdsNotifiedAt: null,
      revision: { increment: 1 },
      financialRevision: { increment: 1 },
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
    // Keep order line IDs stable. Free the reservation keys for the new
    // outlet while keeping the historical reservation and movement IDs.
    await tx.$executeRaw`UPDATE stock_reservations
      SET "orderItemId" = 'transfer:' || id || ':' || "orderItemId"
      WHERE "orderId" = ${id} AND status = 'released'
        AND ("orderItemId" = ${i.id} OR starts_with("orderItemId", ${i.id + '#ingredient#'}))`;
    await tx.orderItem.update({
      where: { id: i.id },
      data: { outletMenuItemId: binding.id },
    });
    mapping.push({ line: i.id, oldProduct: i.outletMenuItemId, product: binding.id });
  }
  await routeItems(tx, id, undefined, creditedStaff ?? undefined);
  const routed = await tx.$queryRaw<{ destination: string }[]>`
    SELECT destination FROM prep_tickets WHERE order_id=${id}
  `;
  if (routed.some(({ destination }) => !manages(destination)))
    throw new ForbiddenException('Move outlet permission is required at every routed outlet.');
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
        staffId: creditedStaff,
        tableId: order.tableId,
        revision: order.revision,
        tickets,
        sales,
      } as Prisma.InputJsonObject,
      after: {
        outletId: destination,
        staffId: creditedStaff,
        number: order.number,
        totalMinor: order.totalMinor,
        revision: updated.revision,
        mapping,
      },
    },
  });
  return { moved: true, revision: updated.revision, paid: false };
}

const batchOrders = z
  .array(z.uuid())
  .min(1)
  .max(25)
  .refine((ids) => new Set(ids).size === ids.length, 'Select each order once.');
const batchSelection = {
  source: z.uuid(),
  destination: z.uuid(),
};
export const bulkOutletMoveInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('preview'), ...batchSelection, ids: batchOrders }),
  z.strictObject({
    action: z.literal('move'),
    ...batchSelection,
    reason: z.string().trim().min(5).max(200),
    orders: z
      .array(
        z.strictObject({
          id: z.uuid(),
          revision: z.int().positive(),
          assignment: z.int().nonnegative(),
          total: z.int().positive(),
          paid: z.boolean(),
        }),
      )
      .min(1)
      .max(25)
      .refine(
        (orders) => new Set(orders.map(({ id }) => id)).size === orders.length,
        'Select each order once.',
      ),
  }),
]);

export async function bulkMoveOutlet(
  db: PrismaClient,
  user: StaffUserData,
  propertyId: string,
  input: z.infer<typeof bulkOutletMoveInput>,
) {
  if (input.source === input.destination)
    throw new BadRequestException('Choose a different receiving outlet.');
  const { source, destination } = input;
  return transferTransaction(db, async (tx) => {
    const scope = await outletMoveScope(tx, user, propertyId);
    if (!scope.all && (!scope.outlets.includes(source) || !scope.outlets.includes(destination)))
      throw new ForbiddenException('Move outlet permission is required at both outlets.');
    const ids = input.action === 'preview' ? input.ids : input.orders.map((order) => order.id);
    if (input.action === 'move') {
      await tx.$queryRaw`
        SELECT id FROM orders WHERE "propertyId"=${propertyId} AND id=ANY(${ids}::text[])
        ORDER BY id FOR UPDATE
      `;
      const moved = [];
      for (const { id, ...change } of input.orders) {
        const outcome = await transferOrder(
          tx,
          user,
          propertyId,
          { id, source, destination, change: { ...change, reason: input.reason } },
          scope,
          true,
        );
        if (!('moved' in outcome)) throw new ConflictException('Review the selected orders again.');
        moved.push({ id, paid: outcome.paid, revision: outcome.revision });
      }
      return { moved };
    }
    const orders = [];
    for (const id of ids) {
      try {
        const outcome = await transferOrder(
          tx,
          user,
          propertyId,
          { id, source, destination },
          scope,
          true,
        );
        if ('moved' in outcome) throw new ConflictException('Review the selected orders again.');
        orders.push({
          id,
          revision: outcome.revision,
          assignment: outcome.assignment,
          total: outcome.total,
          paid: 'paid' in outcome && outcome.paid === true,
        });
      } catch (error) {
        if (!(
          error instanceof ConflictException ||
          error instanceof NotFoundException ||
          error instanceof ForbiddenException ||
          error instanceof BadRequestException
        ))
          throw error;
        orders.push({ id, error: error.message });
      }
    }
    return { orders };
  });
}
