import { creditedOrders } from '../order/order-attribution.js';
import { ConflictException, NotFoundException, ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import {
  timedBill,
  orderClock,
  billNetDue,
  assertNoPendingCorrection,
} from '../finance/bill-balance.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { assistedOutletScope, guestDocumentScope } from './assisted-scope.js';
import { canWaive } from './service-count.js';
import { editableOrder, canReduce, snapshot } from './unpaid-edit.js';

const reference = z.string().trim().min(1).max(80);
const link = { reference, original: reference, reason: z.string().trim().min(5).max(300) };
export const notesSchema = z.discriminatedUnion('action', [
  z.object({ reference, action: z.literal('read') }).strict(),
  z
    .object({ reference, action: z.literal('comment'), message: z.string().trim().min(1).max(500) })
    .strict(),
  z.object({ ...link, action: z.literal('preview') }).strict(),
  z
    .object({ ...link, action: z.literal('confirm'), review: z.string().regex(/^[a-f0-9]{64}$/) })
    .strict(),
]);
type Line = Awaited<ReturnType<typeof editableOrder>>['items'][number];
function itemKey(i: Line) {
  const s = snapshot(i.menuItemSnapshot);
  const modifiers = s.modifiers ?? s.selectedModifiers;
  const options =
    Array.isArray(modifiers) && modifiers.length
      ? modifiers
          .map((value) => {
            const m = snapshot(value);
            return JSON.stringify([m.groupId, m.optionId, m.qty]);
          })
          .sort()
      : (s.modifierDescriptions ?? []);
  return JSON.stringify([i.outletMenuItem.menuItemId, options, s.variationId ?? null]);
}
function brief(i: Line) {
  const s = snapshot(i.menuItemSnapshot);
  return {
    name: String(s.name),
    quantity: i.quantity,
    options: Array.isArray(s.modifierDescriptions) ? s.modifierDescriptions.join(', ') : '',
    notes: String(s.notes ?? ''),
  };
}

export function orderNotes(
  db: PrismaClient,
  actor: StaffUserData,
  outletId: string,
  input: z.infer<typeof notesSchema>,
) {
  if (actor.lockedStation) throw new ForbiddenException();
  return db.$transaction(
    async (tx) => {
      const scope = { ...assistedOutletScope(actor), status: 'active' };
      const order = await tx.order.findFirst({
        where: {
          ...(['read', 'comment'].includes(input.action)
            ? await guestDocumentScope(tx, actor, outletId, input.reference)
            : { outletId, outlet: scope, isSynthetic: false }),
          OR: [{ id: input.reference }, { number: input.reference }],
        },
        include: {
          ...timedBill,
          outlet: { select: { nameI18n: true, property: { select: { timeZone: true } } } },
        },
      });
      if (!order) throw new NotFoundException('Order unavailable at this outlet.');
      const manager = canWaive(actor, order.propertyId, outletId);
      if (
        !manager &&
        !actor.roles.some(
          (r) =>
            r.propertyId === order.propertyId &&
            (!r.outletId || r.outletId === outletId) &&
            ['cashier', 'front_desk'].includes(r.role),
        ) &&
        !(await tx.order.findFirst({
          where: { id: order.id, ...creditedOrders(actor.id) },
          select: { id: true },
        }))
      )
        throw new ForbiddenException(
          'Only the order taker, front desk, cashier or manager can see these notes.',
        );
      const audit = {
        actorId: actor.id,
        actorType: 'staff',
        propertyId: order.propertyId,
        targetType: 'order',
        targetId: order.id,
      };
      if (input.action === 'comment') {
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO order_comments (id,"orderId","authorId",author,message)
        VALUES(${id},${order.id},${actor.id},${actor.name},${input.message})`;
        await tx.auditLog.create({
          data: { ...audit, action: 'order.comment.added', after: { commentId: id } },
        });
      }
      if (input.action === 'preview' || input.action === 'confirm') {
        if (!manager) throw new ForbiddenException('Manager approval required at both outlets.');
        const candidates = await tx.order.findMany({
          where: {
            number: input.original,
            propertyId: order.propertyId,
            isSynthetic: false,
            outlet: scope,
          },
          select: { id: true, outletId: true },
          take: 2,
        });
        const other = candidates[0];
        if (!other || candidates.length !== 1 || !canWaive(actor, order.propertyId, other.outletId))
          throw new NotFoundException(
            'Check the original order number and manager access at both outlets.',
          );
        if (other.id === order.id)
          throw new ConflictException('Choose a different original order.');
        await tx.$queryRaw`SELECT id FROM active_orders WHERE id IN (${order.id},${other.id}) ORDER BY id FOR UPDATE`;
        const existing = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "duplicateId" AS id FROM order_links
        WHERE "duplicateId" IN (${order.id},${other.id}) OR "originalId"=${order.id} LIMIT 1`;
        if (existing.length)
          throw new ConflictException('Orders already linked. Review the existing links.');
        const dupe = await editableOrder(tx, actor, outletId, order.id);
        const original = await tx.order.findUniqueOrThrow({
          where: { id: other.id },
          include: {
            ...timedBill,
            outlet: { select: { nameI18n: true } },
            items: {
              include: {
                outletMenuItem: {
                  select: { menuItemId: true, menuItem: { select: { categoryId: true } } },
                },
              },
            },
          },
        });
        await assertNoPendingCorrection(tx, original.id);
        if (
          ['cancelled', 'voided', 'expired'].includes(original.status) ||
          !original.totalMinor ||
          original.currency !== dupe.currency ||
          original.managerActions.length ||
          original.cashPayouts.length ||
          (await tx.payment.count({
            where: {
              orderId: original.id,
              status: { notIn: ['captured', 'failed', 'cancelled', 'expired'] },
            },
          })) ||
          original.payments.some((p) => p.refundedAmountMinor) ||
          billNetDue(original) !== 0 ||
          Math.abs(+original.placedAt - +dupe.placedAt) > 86400000
        )
          throw new ConflictException(
            'Choose a fully paid original within 24 hours, without refunds or adjustments.',
          );
        if (
          !dupe.items.length ||
          dupe.items.some(
            (i) => !canReduce(dupe.status, i.status) || snapshot(i.menuItemSnapshot).serviceType,
          )
        )
          throw new ConflictException(
            'Preparation has started or service work exists. Ask Finance to review.',
          );
        const available = new Map<string, number>();
        for (const i of original.items.filter((i) => !i.voidReason))
          available.set(itemKey(i), (available.get(itemKey(i)) ?? 0) + i.quantity);
        // Previously linked entries consume the corresponding paid quantities.
        const prior = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "duplicateId" AS id FROM order_links WHERE "originalId"=${original.id}`;
        const previous = await tx.orderItem.findMany({
          where: { orderId: { in: prior.map((p) => p.id) } },
          include: {
            outletMenuItem: {
              select: { menuItemId: true, menuItem: { select: { categoryId: true } } },
            },
          },
        });
        for (const i of [...previous, ...dupe.items]) {
          const key = itemKey(i),
            left = (available.get(key) ?? 0) - i.quantity;
          if (left < 0)
            throw new ConflictException(
              'Items, options or quantities do not match the available paid items.',
            );
          available.set(key, left);
        }
        const summary = (o: typeof dupe | typeof original) => ({
          number: o.number,
          outlet: String(snapshot(o.outlet.nameI18n).en ?? 'Outlet'),
          placedAt: o.placedAt,
          ...orderClock(o.id === order.id ? order : original),
          currency: o.currency,
          totalMinor: o.totalMinor,
          revision: o.revision,
          items: o.items
            .filter((i) => !i.voidReason)
            .sort((a, b) => a.id.localeCompare(b.id))
            .map(brief),
        });
        const comparison = { original: summary(original), duplicate: summary(dupe) };
        const review = createHash('sha256')
          .update(JSON.stringify([actor.id, dupe.id, original.id, comparison, input.reason]))
          .digest('hex');
        if (input.action === 'preview') return { comparison, review };
        if (review !== input.review) throw new ConflictException('Orders changed. Review again.');
        const revision = dupe.revision + 1;
        const note = 'Duplicate entry cancelled by supervisor';
        const updated = await tx.order.updateMany({
          where: { id: dupe.id, revision: dupe.revision, status: dupe.status },
          data: { revision, status: 'cancelled', cancelledAt: new Date(), cancelReason: note },
        });
        if (updated.count !== 1) throw new ConflictException('Order changed. Review again.');
        await tx.$executeRaw`INSERT INTO order_links ("duplicateId","originalId","authorId",reason)
        VALUES (${dupe.id},${original.id},${actor.id},${input.reason})`;
        await tx.orderEvent.create({
          data: {
            orderId: dupe.id,
            actorType: 'staff',
            actorId: actor.id,
            fromStatus: dupe.status,
            toStatus: 'cancelled',
            revision,
            note,
          },
        });
        await settleOrderStock(tx, dupe.id, 'release', actor.id);
        await enqueueOrderNotification(tx, { ...dupe, status: 'cancelled', revision });
        await tx.auditLog.create({
          data: {
            ...audit,
            action: 'order.duplicate.linked',
            reason: input.reason,
            after: { originalId: original.id, revision },
          },
        });
      }
      const notes = await tx.$queryRaw<
        { author: string; message: string; createdAt: Date }[]
      >`SELECT author,message,"createdAt" FROM order_comments WHERE "orderId"=${order.id} ORDER BY "createdAt" DESC LIMIT 100`;
      const linked = await tx.$queryRaw<
        { originalId: string; duplicateId: string; reason: string }[]
      >`SELECT "originalId","duplicateId",reason FROM order_links WHERE "originalId"=${order.id} OR "duplicateId"=${order.id}`;
      const visible = await tx.order.findMany({
        where: {
          id: {
            in: linked
              .flatMap((l) => [l.originalId, l.duplicateId])
              .filter((id) => id !== order.id),
          },
          propertyId: order.propertyId,
          outlet: scope,
        },
        select: { id: true, number: true, outlet: { select: { nameI18n: true } } },
      });
      const links = visible.map((o) => {
        const l = linked.find((l) => l.originalId === o.id || l.duplicateId === o.id)!;
        return {
          number: o.number,
          outlet: String(snapshot(o.outlet.nameI18n).en ?? 'Outlet'),
          kind: l.originalId === o.id ? 'Paid original' : 'Cancelled duplicate',
          reason:
            manager &&
            actor.roles.some(
              (r) =>
                r.propertyId === order.propertyId &&
                !r.outletId &&
                ['manager', 'group_admin', 'property_admin'].includes(r.role),
            )
              ? l.reason
              : undefined,
        };
      });
      return {
        placedAt: order.placedAt,
        ...orderClock(order),
        timeZone: order.outlet.property.timeZone,
        notes,
        links,
        number: order.number,
        outlet: String(snapshot(order.outlet.nameI18n).en ?? 'Outlet'),
        canLink:
          manager &&
          !linked.length &&
          ['placed', 'accepted'].includes(order.status) &&
          input.action !== 'confirm',
      };
    },
    { isolationLevel: 'Serializable' },
  );
}
