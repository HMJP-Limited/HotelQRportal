import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ASSISTED_ORDER_ROLES, grantCovers } from '@hotelqr/contracts';
import type { PrismaClient, Prisma } from '@prisma/client';
import { breakfastAccess, breakfastLead } from './breakfast-access.js';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const selection = z
  .array(
    z
      .object({
        id: z.uuid(),
        version: z.int().min(0).max(2147483646),
        total: z.int().nonnegative(),
      })
      .strict(),
  )
  .min(1)
  .max(100)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, 'Select each order once.');
export const transferInput = z
  .object({
    orders: selection,
    outletId: z.uuid().optional(),
    change: z
      .object({ staffId: z.uuid(), reason: z.string().trim().min(3).max(240) })
      .strict()
      .optional(),
  })
  .strict();

// Never rewrite the first event. It identifies who physically entered the order.
export function creditedOrders(staffId: string): Prisma.OrderWhereInput {
  return {
    OR: [
      { attribution: { is: { staffId } } },
      {
        attribution: null,
        events: { some: { revision: 1, actorType: 'staff', actorId: staffId, fromStatus: null } },
      },
    ],
  };
}

export const firstOperator = {
  where: { revision: 1, actorType: 'staff', fromStatus: null },
  select: { actorId: true },
  take: 1,
} as const;
export const transferable = (status: string) =>
  !['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'].includes(status);

async function recipients(
  tx: Prisma.TransactionClient,
  propertyId: string,
  outlets: string[],
  exclude: string[],
  only?: string,
) {
  // Require order entry access at EVERY selected outlet. Read-only grants do not qualify.
  return tx.$queryRaw<{ id: string; name: string; employeeNumber: string | null }[]>`
   SELECT u.id,u.name,u."employeeNumber" FROM users u
   JOIN role_assignments r ON r."userId"=u.id AND r."propertyId"=${propertyId}
   JOIN unnest(${outlets}::text[]) site(id) ON r."outletId" IS NULL OR r."outletId"=site.id
   LEFT JOIN staff_page_grants g ON g.assignment_id=r.id AND g.user_id=u.id
      AND g.role=r.role AND g.property_id=r."propertyId" AND g.outlet_id IS NOT DISTINCT FROM r."outletId"
   WHERE u.status='active' AND NOT u.id=ANY(${exclude}::text[])
      AND (${only ?? null}::text IS NULL OR u.id=${only ?? null})
      AND (r.role=ANY(${[...ASSISTED_ORDER_ROLES]}::text[]) OR (r.role='group_admin' AND r."outletId" IS NULL)
        OR 'orders.take'=ANY(g.tasks))
   GROUP BY u.id HAVING count(DISTINCT site.id)=${outlets.length} ORDER BY u.name,u.id`;
}

export async function orderAttribution(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  input: z.infer<typeof transferInput>,
) {
  const { orders, change } = input;
  if (actor.lockedStation || !actor.id || !actor.roles.some((r) => r.propertyId === propertyId))
    throw new ForbiddenException();
  const manager = (outletId: string) =>
    actor.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === outletId) &&
        (['property_admin', 'manager'].includes(r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    );
  const delegated = (outletId: string) =>
    actor.grants?.some(
      (g) => grantCovers(g, propertyId, outletId) && g.tasks.includes('orders.reassign'),
    );
  const selected = new Map(orders.map((o) => [o.id, o]));
  const ids = [...selected.keys()];
  return db.$transaction(async (tx) => {
    // A stable lock order prevents overlapping bulk moves from deadlocking.
    if (change)
      await tx.$queryRaw`SELECT id FROM orders WHERE id=ANY(${ids}::text[]) AND "propertyId"=${propertyId} ORDER BY id FOR UPDATE`;
    const rows = await tx.order.findMany({
      where: {
        propertyId,
        id: { in: ids },
        outletId: input.outletId,
        isSynthetic: false,
        outlet: { status: 'active', propertyId },
      },
      select: {
        id: true,
        number: true,
        status: true,
        totalMinor: true,
        outletId: true,
        events: firstOperator,
        attribution: true,
      },
    });
    if (rows.length !== ids.length)
      throw new NotFoundException('One or more orders are unavailable.');
    const pending = rows.map((r) => ({
      ...r,
      creator: r.events[0]?.actorId,
      current: r.attribution?.staffId ?? r.events[0]?.actorId,
      version: r.attribution?.version ?? 0,
    }));
    const special = pending.filter(
      (r) =>
        !manager(r.outletId) &&
        !(delegated(r.outletId) && r.current === actor.id) &&
        !actor.grants?.some(
          (g) => grantCovers(g, propertyId, r.outletId) && g.tasks.includes('orders.assignTeam'),
        ),
    );
    if (special.length) {
      const { managesBreakfast, rights, roomOutlet } = await breakfastAccess(
        tx,
        propertyId,
        actor.id,
        actor.roles,
      );
      const supervises = !!actor.grants?.some(
        (g) =>
          g.propertyId === propertyId && !g.outletId && g.tasks.includes('breakfast.supervise'),
      );
      if (
        !breakfastLead(managesBreakfast, rights, supervises) ||
        !roomOutlet ||
        special.some((r) => r.outletId !== roomOutlet.id)
      )
        throw new ForbiddenException();
      const linked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT DISTINCT "orderId" as id FROM breakfast_actions WHERE "propertyId"=${propertyId} AND "orderId"=ANY(${special.map((r) => r.id)}::text[])`;
      if (linked.length !== special.length) throw new ForbiddenException();
    }
    for (const r of pending) {
      const seen = selected.get(r.id)!;
      if (
        !r.creator ||
        !r.current ||
        !transferable(r.status) ||
        seen.version !== r.version ||
        seen.total !== r.totalMinor
      )
        throw new ConflictException('An order changed or is ineligible. Refresh and select again.');
    }
    const sites = [...new Set(rows.map((r) => r.outletId))];
    const current = [...new Set(pending.map((r) => r.current!))];
    const staff = await recipients(
      tx,
      propertyId,
      sites,
      current.length === 1 ? current : [],
      change?.staffId,
    );
    if (!change) return { staff };
    const recipient = staff[0];
    if (!recipient)
      throw new BadRequestException(
        'Select a different active order taker who covers every selected outlet.',
      );
    const moves = pending.filter((r) => r.current !== recipient.id);
    const batchId = randomUUID();
    await tx.$executeRaw`INSERT INTO order_attributions ("orderId","propertyId","staffId",version)
  SELECT id,${propertyId},${recipient.id},1 FROM unnest(${moves.map((r) => r.id)}::text[]) o(id)
  ON CONFLICT ("orderId") DO UPDATE SET "staffId"=excluded."staffId",version=order_attributions.version+1`;
    await tx.auditLog.createMany({
      data: moves.map((r) => ({
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        targetType: 'order',
        targetId: r.id,
        action: 'order.reassigned',
        reason: change.reason,
        before: { staffId: r.current, version: r.version },
        after: {
          batchId,
          staffId: recipient.id,
          version: r.version + 1,
          creator: r.creator,
          outletId: r.outletId,
          number: r.number,
        },
      })),
    });
    return {
      count: moves.length,
      unchanged: rows.length - moves.length,
      staffName: recipient.name,
      batchId,
    };
  });
}
