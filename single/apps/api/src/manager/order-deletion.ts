import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { orderKeyHash } from '../order/order-number.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';

export const deletion = z.strictObject({
  orderId: z.string().uuid(),
  outletId: z.string().uuid(),
  number: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(5).max(200),
  version: z.string().regex(/^[a-f0-9]{64}$/),
  confirmPermanent: z.literal(true),
  acknowledgePayment: z.boolean(),
});
type Input = z.infer<typeof deletion>;

export async function ownsProperty(db: PrismaClient, user: StaffUserData, propertyId: string) {
  if (user.lockedStation) return false;
  const owners = user.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
  return (
    owners.length > 0 && (await resolveStaffTenantScope(db, owners)).propertyIds.has(propertyId)
  );
}

export async function inspect(
  tx: Prisma.TransactionClient,
  where: { id: string } | { number: string; outletId: string },
) {
  const order = await tx.order.findFirst({
    where: { ...where, isSynthetic: false },
    select: {
      id: true,
      number: true,
      dailyNumber: true,
      outletId: true,
      propertyId: true,
      placedAt: true,
      status: true,
      revision: true,
      financialRevision: true,
      currency: true,
      totalMinor: true,
      paymentMethod: true,
      diningCheckId: true,
      promoRedemption: { select: { campaignId: true } },
      idempotencyKey: true,
      payments: {
        orderBy: { id: 'asc' },
        select: {
          id: true,
          provider: true,
          providerRef: true,
          method: true,
          status: true,
          amountMinor: true,
          refundedAmountMinor: true,
        },
      },
      cashCollections: {
        orderBy: { id: 'asc' },
        select: { id: true, shiftId: true, amountMinor: true },
      },
      cashPayouts: {
        orderBy: { id: 'asc' },
        select: { id: true, shiftId: true, amountMinor: true },
      },
      managerActions: {
        orderBy: { id: 'asc' },
        select: { id: true, status: true, action: true, amountMinor: true },
      },
      _count: {
        select: {
          firsRecords: true,
          pmsPostings: true,
          cashMovements: true,
          locationEvents: true,
          loyaltyEntries: true,
        },
      },
    },
  });
  if (!order) throw new NotFoundException('Order no longer available.');
  const { idempotencyKey, placedAt, ...fields } = order;
  const before = {
    ...fields,
    placedAt: placedAt.toISOString(),
    keyHash: idempotencyKey ? orderKeyHash(idempotencyKey) : null,
  };
  const payment =
    order.cashCollections.length > 0 ||
    order.cashPayouts.length > 0 ||
    order.payments.some((p) => p.status !== 'failed') ||
    order._count.pmsPostings > 0;
  const version = createHash('sha256').update(JSON.stringify(before)).digest('hex');
  const collectedMinor =
    order.payments
      .filter((p) => p.status === 'captured')
      .reduce((n, p) => n + p.amountMinor - (p.refundedAmountMinor ?? 0), 0) +
    order.cashCollections.reduce((n, c) => n + c.amountMinor, 0) -
    order.cashPayouts.reduce((n, c) => n + c.amountMinor, 0);
  let blocked: string | null;
  const id = order.id;
  if (order.promoRedemption || Object.values(order._count).some(Boolean))
    blocked =
      'This order has protected invoice, room, loyalty or immutable ledger records. Review it with Finance.';
  else if (order.paymentMethod === 'owner_internal')
    blocked = 'Resolve this order through Executive Orders.';
  else if (
    order.payments.some((p) => !['failed', 'captured', 'refunded'].includes(p.status)) ||
    order.managerActions.some((a) => ['executing', 'approved', 'failed'].includes(a.status))
  )
    blocked = 'Resolve the payment or adjustment with Finance before deleting.';
  else {
    const [link] = await tx.$queryRaw<{ reason: string | null }[]>`select case
      when exists(select from order_item_voids where order_id=${id}) then 'Preserve this item void and its history.'
      when exists(select from manager_action_requests where "orderId"=${id} and "idempotencyKey" like 'split-void:%') then 'Keep this order for split correction history.'
      when exists(select from breakfast_actions where "orderId"=${id}) then 'This order is linked to the breakfast register.'
      when exists(select from owner_orders where order_id=${id}) then 'Resolve this order through Executive Orders.'
      when exists(select from settlement_lines s join payments p on p.id=s."paymentId" where p."orderId"=${id})
        or exists(select from moniepoint_entries m join payments p on p.id=m.payment_id where p."orderId"=${id})
        then 'This payment has a settlement or terminal match. Review it with Finance.'
      when exists(select from audit_logs a where a."targetId"=${id} and a.action='pos.amount.requested'
        and not exists(select from audit_logs f where f."targetId"=${id} and f.action='pos.terminal.final' and f.after->>'key'=a.after->>'key'))
        then 'Reconcile the outstanding terminal request first.' end as reason`;
    blocked = link.reason;
  }
  return {
    before,
    protectedReason: blocked,
    preview: {
      version,
      payment,
      collectedMinor,
      method: order.paymentMethod,
      blocked:
        blocked ??
        (payment
          ? 'Paid orders must be retained. Use Paid reversals in All Orders for a manual recording error, or contact Finance.'
          : null),
    },
  };
}

export async function deletionPreview(
  tx: Prisma.TransactionClient,
  outletId: string,
  number: string,
) {
  const { before, preview } = await inspect(tx, { outletId, number });
  const { id, financialRevision, totalMinor, currency, status } = before;
  return {
    order: { id, number, financialRevision, totalMinor, currency, status },
    deletion: preview,
  };
}

export async function removeOrder(
  db: PrismaClient,
  user: StaffUserData,
  b: Input,
  verified: boolean,
) {
  const site = await db.outlet.findFirst({
    where: { id: b.outletId, status: 'active' },
    select: { propertyId: true },
  });
  if (!site || !(await ownsProperty(db, user, site.propertyId))) throw new ForbiddenException();
  if (!verified)
    throw new ForbiddenException({
      error: {
        code: 'STEP_UP_REQUIRED',
        message: 'Verify your identity before deleting an order.',
      },
    });
  const id = b.orderId;
  return db.$transaction(
    async (tx) => {
      // A stale token must not keep a revoked or narrowed assignment alive.
      const anchors = user.roles
        .filter((r) => r.role === 'group_admin' && !r.outletId)
        .map((r) => r.propertyId);
      const live = await tx.$queryRaw<
        { id: string }[]
      >`select r.id from role_assignments r join users u on u.id=r."userId"
      join properties origin on origin.id=r."propertyId" join properties destination on destination.id=${site.propertyId}
      where r."userId"=${user.id} and u.status='active' and r.role='group_admin' and r."outletId" is null
      and origin.id=any(${anchors}::text[]) and (origin.id=destination.id or origin."groupId"=destination."groupId") for share of r,u,origin,destination`;
      if (!live.length) throw new ForbiddenException();
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${id}))`;
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`select id from active_orders where id=${id} and "outletId"=${b.outletId} and "propertyId"=${site.propertyId} and not "isSynthetic" for update`;
      if (!locked.length) throw new NotFoundException('Order no longer available at this outlet.');
      await tx.$queryRaw`select id from payments where "orderId"=${id} for update`;
      await tx.$queryRaw`select id from manager_action_requests where "orderId"=${id} for update`;
      const { before, preview } = await inspect(tx, { id });
      if (
        !b.confirmPermanent ||
        b.number !== before.number ||
        b.version !== preview.version ||
        (preview.payment && !b.acknowledgePayment)
      )
        throw new ConflictException(
          'Refresh the order and confirm its number and payment details again.',
        );
      if (preview.blocked) throw new ConflictException(preview.blocked);
      const where = { orderId: id };
      await settleOrderStock(tx, id, 'release', user.id);
      await tx.stockReservation.deleteMany({ where });
      await tx.notificationDelivery.deleteMany({ where });
      await tx.notificationEvent.deleteMany({ where });
      await tx.webhookEvent.deleteMany({
        where: {
          propertyId: before.propertyId,
          OR: [
            { aggregateType: 'order', aggregateId: id },
            { aggregateType: 'payment', aggregateId: { in: before.payments.map((p) => p.id) } },
          ],
        },
      });
      await tx.$executeRaw`delete from prep_tickets where order_id=${id}`;
      await tx.$executeRaw`delete from prep_orders where order_id=${id}`;
      await tx.$executeRaw`delete from transaction_reviews where "orderId"=${id}`;
      await tx.managerActionRequest.deleteMany({ where });
      await tx.cashPayout.deleteMany({ where });
      await tx.cashCollection.deleteMany({ where });
      await tx.payment.deleteMany({ where });
      await tx.orderEvent.deleteMany({ where });
      await tx.orderItem.deleteMany({ where });
      await tx.order.delete({ where: { id } });
      if (before.diningCheckId)
        await tx.diningCheck.updateMany({
          where: {
            id: before.diningCheckId,
            outletId: b.outletId,
            closedAt: null,
            orders: { none: {} },
          },
          data: { closedAt: new Date(), closedBy: user.id },
        });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorType: 'staff',
          propertyId: before.propertyId,
          action: 'order.deleted',
          targetType: 'order',
          targetId: id,
          reason: b.reason,
          before,
          after: { paymentAcknowledged: b.acknowledgePayment, refundIssued: false },
        },
      });
      return { status: 'deleted' };
    },
    { isolationLevel: 'Serializable' },
  );
}
