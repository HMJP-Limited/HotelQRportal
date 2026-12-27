import { syncFullVoid } from '../support/completed-void.js';
import { itemOffer } from './item-void.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { settleStockReservation } from '../catalog/catalog-inventory.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { ownsProperty } from './order-deletion.js';
import { balances } from './settlement.js';

export const splitCorrection = z.strictObject({
  orderId: z.uuid(),
  sale: z.uuid(),
  revision: z.int().positive(),
  version: z.int().positive(),
  amountMinor: z.int().positive(),
  remaining: z.int().nonnegative(),
  paymentId: z.uuid().optional(),
  reason: z.string().trim().min(5).max(200),
  confirm: z.literal(true),
});

export async function correctSplit(
  db: PrismaClient,
  user: StaffUserData,
  b: z.infer<typeof splitCorrection>,
  stepUp: boolean,
) {
  const id = b.orderId;
  const ref = await db.order.findUnique({ where: { id }, select: { propertyId: true } });
  if (!ref || !user.mfaAt || !(await ownsProperty(db, user, ref.propertyId)))
    throw new ForbiddenException();
  if (!stepUp)
    throw new ForbiddenException({
      error: { code: 'STEP_UP_REQUIRED', message: 'Fresh MFA verification is required' },
    });
  const p = ref.propertyId;
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`select id from active_orders where id=${id} and "propertyId"=${p} for update`;
      await tx.$queryRaw`select id from split_sales where order_id=${id} order by id for update`;
      await tx.$queryRaw`select id from payments where "orderId"=${id} order by id for update`;
      const parts = await balances(tx, [id]);
      const s = parts.find((x) => x.id === b.sale);
      const o = await tx.order.findFirst({
        where: { id, propertyId: p, isSynthetic: false },
        include: {
          payments: true,
          managerActions: { where: { status: { notIn: ['rejected', 'superseded'] } } },
          _count: {
            select: {
              cashCollections: true,
              cashPayouts: true,
              cashMovements: true,
              firsRecords: true,
              pmsPostings: true,
              loyaltyEntries: true,
            },
          },
          promoRedemption: true,
        },
      });
      if (
        !s ||
        !o ||
        s.version !== b.version ||
        s.revision !== b.revision ||
        s.remaining !== b.remaining ||
        !s.active ||
        s.shared ||
        o.paymentMethod === 'owner_internal'
      )
        throw new ConflictException(
          'Split bill changed or is inactive. Refresh before continuing.',
        );
      const finance = 'Protected or reconciled bill. Refer to Finance for an adjustment or refund.';
      if (
        o.idempotencyKey?.startsWith('breakfast:') ||
        o.promoRedemption ||
        Object.values(o._count).some(Boolean) ||
        o.managerActions.some(
          (a) => a.status !== 'completed' || !a.idempotencyKey.startsWith('split-void:'),
        ) ||
        o.payments.some(
          (t) =>
            !['failed', 'voided'].includes(t.status) &&
            (t.provider !== 'hotel_manual' || t.status !== 'captured' || !!t.refundedAmountMinor),
        )
      )
        throw new ConflictException(finance);
      const [linked] = await tx.$queryRaw<unknown[]>`select 1 where
    exists(select from settlement_lines l join payments t on t.id=l."paymentId" where t."orderId"=${id})
    or exists(select from moniepoint_entries m join payments t on t.id=m.payment_id where t."orderId"=${id})
    or exists(select from ps_plans where order_id=${id})
    or exists(select from transaction_reviews where "orderId"=${id} and status='pending')
    or exists(select from audit_logs where "targetType"='order' and "targetId"=${id} and action='pos.amount.requested')`;
      if (linked) throw new ConflictException(finance);
      const sites = [o.outletId, ...parts.map((x) => x.destination)];
      await tx.$queryRaw`select id from business_days where "outletId"=any(${sites}::text[]) and status='open' order by id for update`;
      const closed = (at: Date) =>
        tx.businessDay.findFirst({
          where: {
            propertyId: p,
            outletId: { in: sites },
            status: { not: 'open' },
            openedAt: { lte: at },
            OR: [{ closedAt: null }, { closedAt: { gte: at } }],
          },
          select: { id: true },
        });
      if (await closed(o.placedAt))
        throw new ConflictException('Business day closed. Refer to Finance.');
      let last = false;
      if (b.paymentId) {
        const payment = o.payments.find((t) => t.id === b.paymentId);
        if (
          !payment ||
          !payment.capturedAt ||
          payment.status !== 'captured' ||
          payment.currency !== o.currency ||
          payment.amountMinor !== b.amountMinor ||
          !['manual_pos', 'manual_transfer'].includes(payment.method)
        )
          throw new ConflictException(finance);
        const original = await tx.auditLog.findFirst({
          where: {
            propertyId: p,
            targetId: id,
            targetType: 'order',
            action: 'manual.payment.confirmed',
            after: { path: ['paymentId'], equals: payment.id },
          },
        });
        const evidence = original?.after as {
          batchId?: string;
          verifiedBy?: string;
          offlineShift?: string;
          allocation?: Record<string, number>;
        } | null;
        const at = payment.paidAt ?? payment.capturedAt;
        if (
          !original?.actorId ||
          !evidence ||
          evidence.batchId ||
          evidence.verifiedBy ||
          evidence.offlineShift ||
          (evidence.allocation && !evidence.allocation[s.id]) ||
          (await closed(at)) ||
          (await tx.tillShift.count({
            where: {
              cashierId: original.actorId,
              businessDay: { propertyId: p, outletId: { in: sites } },
              openedAt: { lte: at },
              closedAt: { gte: at },
            },
          }))
        )
          throw new ConflictException(finance);
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'voided' } });
      } else {
        if (
          o.status !== 'placed' ||
          s.paid ||
          s.credit ||
          s.gross !== b.amountMinor ||
          s.due !== s.gross ||
          !s.line_ids.length
        )
          throw new ConflictException(
            'Only an unpaid, waiting portion can be voided. Review paid or prepared orders in Manage order.',
          );
        // Capture tax and service weights before the portion stops participating.
        const { offer } = await itemOffer(tx, id, true);
        const allocation = offer.lines
          .filter((l) => l.sale === s.id)
          .map((l) => ({ ...l, before: l.qty }));
        if (
          allocation.length !== s.line_ids.length ||
          allocation.reduce((n, l) => n + l.amount, 0) !== b.amountMinor
        )
          throw new ConflictException('Sale amounts changed. Refresh the order.');
        const ticket =
          await tx.$executeRaw`update prep_tickets set stage='cancelled',change='CANCEL',revision=revision+1,print_state='pending',printed_by=null,updated=now()
    where order_id=${id} and section=${s.section} and stage='waiting' and archived_at is null`;
        if (ticket !== 1)
          throw new ConflictException('Preparation has changed. Review the order before voiding.');
        const lines = await tx.orderItem.updateMany({
          where: { id: { in: s.line_ids }, orderId: id, status: 'pending' },
          data: { status: 'voided', voidReason: b.reason },
        });
        if (lines.count !== s.line_ids.length)
          throw new ConflictException('Items have changed. Refresh the order.');
        for (const line of s.line_ids)
          await settleStockReservation(tx, line, 'release', user.id, b.reason);
        last = parts.every((part) => part.id === s.id || !part.net);
        const now = new Date();
        const credit = await tx.managerActionRequest.create({
          data: {
            orderId: id,
            propertyId: p,
            requestedBy: user.id,
            amountMinor: b.amountMinor,
            reason: b.reason,
            action: last ? 'void' : 'partial_void',
            status: 'completed',
            idempotencyKey: 'split-void:' + s.id,
            decidedAt: now,
            executedAt: now,
          },
        });
        if (last) await syncFullVoid(tx, p, id, user.id, credit.id);
        await tx.$executeRaw`insert into order_item_voids(action_id,order_id,recorded_by,lines) values(${credit.id},${id},${user.id},${JSON.stringify(allocation)}::jsonb)`;
      }
      const revision = o.revision + 1;
      const updated = await tx.order.update({
        where: { id },
        data: {
          revision,
          financialRevision: { increment: 1 },
          ...(last && { status: 'voided', cancelReason: b.reason, cancelledAt: new Date() }),
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: id,
          actorId: user.id,
          actorType: 'staff',
          revision,
          fromStatus: o.status,
          toStatus: updated.status,
          note: b.reason,
        },
      });
      const revised = await balances(tx, [id]);
      const remaining = revised[0]!.remaining;
      if (
        remaining !== s.remaining + (b.paymentId ? 1 : -1) * b.amountMinor ||
        (!b.paymentId &&
          revised.some((x) => x.id !== s.id && parts.find((y) => y.id === x.id)?.due !== x.due))
      )
        throw new ConflictException('Cannot make this correction without changing other balances.');
      await tx.auditLog.create({
        data: {
          action: b.paymentId ? 'split.payment.voided' : 'split.portion.voided',
          actorId: user.id,
          actorType: 'staff',
          targetType: 'order',
          targetId: id,
          propertyId: p,
          reason: b.reason,
          before: { remaining: s.remaining, revision: o.revision },
          after: {
            sale: s.id,
            code: s.code,
            remaining,
            amountMinor: b.amountMinor,
            paymentId: b.paymentId ?? null,
            revision,
          },
        },
      });
      // Preserve the first issued report. Refresh only shifts whose bills or receipts were affected.
      await tx.$executeRaw`update shift_report set detail=jsonb_set(detail,'{correction}',to_jsonb(${id + ':' + revision}::text)) where property_id=${p}
    and (coalesce(detail->'latest',detail)->'bills' @> jsonb_build_array(jsonb_build_object('number',${o.number}::text))
      or coalesce(detail->'latest',detail)->'receipts' @> jsonb_build_array(jsonb_build_object('number',${o.number}::text)))`;
      await enqueueOrderNotification(tx, updated);
      return { remaining, revision: updated.financialRevision };
    },
    { timeout: 15000 },
  );
}
