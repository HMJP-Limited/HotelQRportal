import { creditedOrders } from '../order/order-attribution.js';
import { AssistedDraftSchema, serviceUnitsSchema, waiverSchema } from '@hotelqr/contracts';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { guestDocumentScope } from './assisted-scope.js';
import { roomPricingOutlets } from '../cart/pricing.service.js';

export const editSchema = z
  .object({
    revision: z.number().int().positive(),
    serviceUnits: serviceUnitsSchema.optional(),
    waiverReason: waiverSchema.optional(),
    reductions: z
      .array(
        z.object({ id: z.string().uuid(), remaining: z.number().int().min(0).max(98) }).strict(),
      )
      .max(50),
    additions: z.array(AssistedDraftSchema.shape.items.element).max(50),
    reason: z.string().trim().min(3).max(200),
    expectedTotalMinor: z.number().int().positive().max(2147483647).optional(),
  })
  .strict()
  .refine(
    (v) => v.additions.length + v.reductions.length > 0 || !!v.serviceUnits || !!v.waiverReason,
    'Make a change first',
  );
export type Edit = z.infer<typeof editSchema>;

export async function editableOrder(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  outletId: string,
  reference: string,
) {
  const order = await db.order.findFirst({
    where: {
      ...(await guestDocumentScope(db, actor, outletId, reference)),
      AND: [{ outlet: { status: 'active' } }],
      OR: [{ id: reference }, { number: reference }],
    },
    include: {
      guestSession: { select: { deviceLanguage: true, dietaryPref: true } },
      items: {
        include: {
          outletMenuItem: {
            select: { menuItemId: true, menuItem: { select: { categoryId: true } } },
          },
        },
      },
      outlet: { include: { property: { include: { outlets: roomPricingOutlets } } } },
      diningCheck: { select: { closedAt: true } },
      promoRedemption: { select: { campaignId: true } },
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
          managerActions: { where: { status: { not: 'superseded' } } },
        },
      },
    },
  });
  if (!order) throw new NotFoundException('Order unavailable in this outlet.');
  if (
    actor.lockedStation ||
    (!actor.roles.some(
      (r) =>
        r.propertyId === order.propertyId &&
        (!r.outletId || r.outletId === outletId) &&
        ['group_admin', 'property_admin', 'manager', 'cashier', 'front_desk'].includes(r.role),
    ) &&
      !(await db.order.findFirst({
        where: { id: order.id, ...creditedOrders(actor.id) },
        select: { id: true },
      })))
  )
    throw new NotFoundException(
      'Only the assigned order taker, front desk, cashier or manager can edit this order.',
    );
  if (
    !['placed', 'accepted', 'preparing'].includes(order.status) ||
    order.diningCheck?.closedAt ||
    order.tipMinor ||
    order.loyaltyAccountId ||
    !order.totalMinor ||
    Object.values(order._count).some(Boolean) ||
    !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(order.paymentMethod)
  )
    throw new ConflictException(
      'Only open, completely unpaid orders without a settlement or adjustment can be edited.',
    );
  if (order.promoRedemption)
    throw new ConflictException(
      'This order has a campaign price. Cancel and place a new order to recalculate the offer.',
    );
  if (order.items.some((i) => i.voidReason))
    throw new ConflictException('Use the service or adjustment workflow for this order.');
  if (
    await db.businessDay.findFirst({
      where: {
        outletId: order.outletId,
        status: { not: 'open' },
        openedAt: { lte: order.placedAt },
        closedAt: { gte: order.placedAt },
      },
      select: { id: true },
    })
  )
    throw new ConflictException('This business day is closed.');
  return order;
}
export function snapshot(value: Prisma.JsonValue) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ConflictException('Cannot verify the original order item.');
  return value;
}
// Reducing a quantity creates a replacement line. Preserve a historical gap
// explicitly so the new-line trigger cannot assign today's catalogue cost.
export function retainedSnapshot(value: Prisma.JsonValue): Prisma.JsonObject {
  const original = snapshot(value);
  return { ...original, costPriceMinor: original.costPriceMinor ?? null };
}
export function canReduce(order: string, item: string) {
  return (
    (order === 'placed' || order === 'accepted') && (item === 'pending' || item === 'accepted')
  );
}
export function editView(o: Awaited<ReturnType<typeof editableOrder>>) {
  return {
    id: o.id,
    number: o.number,
    revision: o.revision,
    currency: o.currency,
    totalMinor: o.totalMinor,
    room: !!o.roomId,
    service: o.items.length ? snapshot(o.items[0]!.menuItemSnapshot).serviceCount : null,
    items: o.items.map((i) => {
      const s = snapshot(i.menuItemSnapshot);
      return {
        id: i.id,
        menuSection: s.menuSection,
        categoryId: 'categoryId' in s ? s.categoryId : i.outletMenuItem.menuItem.categoryId,
        name: s.name,
        options: s.modifierDescriptions,
        notes: s.notes,
        quantity: i.quantity,
        unitPriceMinor: i.unitPriceMinor,
        canReduce: !s.serviceType && canReduce(o.status, i.status),
      };
    }),
  };
}
