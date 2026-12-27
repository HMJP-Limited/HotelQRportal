import { authorize, queue, decide, type Decision } from '../manager/transaction-policy.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { breakfastAccess } from '../order/breakfast-access.js';
import { billDestination, billLocation } from './bill-balance.js';

const manual = z.enum(['manual_pos', 'manual_transfer']);
export const manualReference = z
  .string()
  .trim()
  .min(4)
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]+$/);
export const recordedChange = z
  .object({
    paymentId: z.string().uuid(),
    revision: z.number().int().positive(),
    from: manual,
    to: manual,
    reference: manualReference,
    reason: z.string().trim().min(5).max(200),
    verified: z.literal(true),
  })
  .strict();
export const correctionRoles = ['cashier', 'manager', 'property_admin', 'group_admin'] as const;
const action = 'manual.payment.method.corrected';

// All three writers (confirmation, offline replay and correction) hold the
// method/reference advisory lock. Keep retired references bound to the same payment.
export async function retiredReference(
  tx: Prisma.TransactionClient,
  propertyId: string,
  key: string,
  paymentId?: string,
) {
  return tx.auditLog.findFirst({
    where: {
      propertyId,
      OR: [
        {
          action,
          targetType: 'payment',
          ...(paymentId ? { targetId: { not: paymentId } } : {}),
          before: { path: ['providerRef'], equals: key },
        },
        {
          action: 'order.deleted',
          targetType: 'order',
          before: { path: ['payments'], array_contains: [{ providerRef: key }] },
        },
      ],
    },
    select: { id: true },
  });
}

export async function recordedMethod(
  db: PrismaClient,
  outletId: string,
  actor: StaffUserData,
  number: string,
  change?: z.infer<typeof recordedChange>,
  decision?: Decision,
) {
  if (actor.lockedStation) throw new ForbiddenException();
  if (typeof number !== 'string' || !number.trim() || number.length > 80)
    throw new BadRequestException('Enter the full order number.');
  return db.$transaction(async (tx) => {
    const target = await tx.order.findUnique({
      where: { outletId_number: { outletId, number } },
      select: { id: true, propertyId: true },
    });
    if (!target) throw new NotFoundException('Payment unavailable in this outlet.');
    const { propertyId, id } = target;
    const roles = actor.roles.filter(
      (r) => r.propertyId === propertyId && (!r.outletId || r.outletId === outletId),
    );
    const lead = roles.some((r) => ['manager', 'property_admin', 'group_admin'].includes(r.role));
    if (!lead && !roles.some((r) => r.role === 'cashier')) throw new ForbiddenException();
    if (change) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
      // Serialize with closeout and till sealing before checking their status.
      await tx.$queryRaw`SELECT id FROM business_days WHERE "outletId"=${outletId} AND status='open' FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payments WHERE "orderId"=${id} FOR UPDATE`;
    }
    const order = await tx.order.findFirst({
      where: { id, propertyId, outletId, isSynthetic: false, outlet: { status: 'active' } },
      include: {
        ...billLocation,
        payments: true,
        attribution: true,
        property: { select: { posCollection: true, transferAccount: true } },
        _count: {
          select: {
            cashCollections: true,
            cashPayouts: true,
            cashMovements: true,
            pmsPostings: true,
            firsRecords: true,
            managerActions: { where: { status: { notIn: ['rejected', 'superseded'] } } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Payment unavailable in this outlet.');
    const permission = await authorize(tx, actor, order, 'correction', order.totalMinor);
    const payment = order.payments[0];
    const method = manual.safeParse(payment?.method);
    if (
      !payment ||
      !method.success ||
      order.paymentMethod !== payment.method ||
      payment.provider !== 'hotel_manual' ||
      !payment.capturedAt ||
      payment.status !== 'captured' ||
      payment.refundedAmountMinor ||
      payment.amountMinor <= 0 ||
      payment.amountMinor !== order.totalMinor ||
      payment.currency !== order.currency ||
      order.payments.length !== 1 ||
      order.diningCheckId ||
      Object.values(order._count).some(Boolean) ||
      ![
        'placed',
        'accepted',
        'preparing',
        'ready',
        'out_for_delivery',
        'delivered',
        'completed',
      ].includes(order.status)
    )
      throw new ConflictException(
        'Only single, fully paid manual POS or transfer bills without adjustments or fiscal records can be corrected.',
      );
    const log = { propertyId, targetType: 'order', targetId: id };
    const original = await tx.auditLog.findFirst({
      where: {
        ...log,
        action: 'manual.payment.confirmed',
        after: { path: ['paymentId'], equals: payment.id },
      },
      select: { actorId: true, after: true },
    });
    if (!original?.actorId || (!lead && original.actorId !== actor.id))
      throw new ForbiddenException(
        'Only the recording cashier or an outlet manager or administrator can correct this payment.',
      );
    const confirmation = original.after as {
      batchId?: string;
      verifiedBy?: string;
      offlineShift?: string;
    };
    if (
      confirmation.batchId ||
      confirmation.verifiedBy === 'terminal' ||
      confirmation.offlineShift ||
      (await tx.settlementLine.count({ where: { paymentId: payment.id } }))
    )
      throw new ConflictException(
        'This payment is linked to a bulk collection, terminal, offline shift or settlement. Refer it to Finance.',
      );
    if (order.idempotencyKey?.startsWith('breakfast:')) {
      const { rights, roomOutlet, settings } = await breakfastAccess(
        tx,
        propertyId,
        actor.id,
        actor.roles,
      );
      if (
        !rights.payment ||
        roomOutlet?.id !== outletId ||
        (settings.independentPayment &&
          (order.createdByStaff === actor.id || order.attribution?.staffId === actor.id))
      )
        throw new ForbiddenException('Breakfast payment restrictions apply to corrections.');
    }
    const at = payment.paidAt ?? payment.capturedAt;
    const [split] = await tx.$queryRaw<
      { collector: string }[]
    >`select collector from split_receipts where payment_id=${payment.id}`;
    const sites = split ? [outletId, split.collector] : [outletId];
    if (split && change)
      await tx.$queryRaw`select id from business_days where "outletId"=${split.collector} and status='open' for update`;
    if (
      (await tx.businessDay.count({
        where: {
          propertyId,
          outletId: { in: sites },
          openedAt: { lte: at },
          closedAt: { gte: at },
        },
      })) ||
      (await tx.tillShift.count({
        where: {
          cashierId: original.actorId,
          businessDay: { propertyId, outletId: { in: sites } },
          openedAt: { lte: at },
          closedAt: { gte: at },
        },
      }))
    )
      throw new ConflictException(
        'This business day or cashier shift has closed. Refer the payment to Finance.',
      );
    const attempt = await tx.auditLog.findFirst({
      where: { ...log, action: 'pos.amount.requested' },
      orderBy: { createdAt: 'desc' },
      select: { after: true },
    });
    if (attempt) {
      const key = (attempt.after as { key?: string } | null)?.key;
      if (
        !key ||
        !(await tx.auditLog.findFirst({
          where: { ...log, action: 'pos.terminal.final', after: { path: ['key'], equals: key } },
        }))
      )
        throw new ConflictException('Reconcile the outstanding terminal request first.');
    }
    const preview = {
      pending: false,
      review: permission.review,
      number,
      destination: billDestination(order),
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      paymentId: payment.id,
      revision: order.financialRevision,
      method: method.data,
      reference: payment.providerTransactionId,
      paidAt: payment.paidAt ?? at,
    };
    if (!change) return preview;
    if (
      change.paymentId !== payment.id ||
      change.from !== payment.method ||
      change.revision !== order.financialRevision
    )
      throw new ConflictException('Payment changed. Reopen the payment and check it again.');
    if (change.from === change.to) throw new BadRequestException('Choose a different method.');
    const reference = change.reference.toUpperCase();
    const key = ['manual', propertyId, change.to, reference].join(':');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},1))`;
    if (
      (await tx.payment.findFirst({
        where: { id: { not: payment.id }, OR: [{ providerRef: key }, { idempotencyKey: key }] },
        select: { id: true },
      })) ||
      (await retiredReference(tx, propertyId, key, payment.id))
    )
      throw new ConflictException('Reference already used on another payment.');
    if (decision) await decide(tx, decision, order, actor.id, 'correction', change);
    else if (permission.review)
      return { ...preview, ...(await queue(tx, actor, order, 'correction', change)) };
    // Reclassify the one receipt without a second collection or a change of attribution.
    await tx.payment.update({
      where: { id: payment.id },
      data: { method: change.to, providerTransactionId: reference, providerRef: key },
    });
    await tx.order.update({
      where: { id },
      data: {
        paymentMethod: change.to,
        financialRevision: { increment: 1 },
        posCollection: change.to === 'manual_pos' ? order.property.posCollection : null,
        transferAccount:
          change.to === 'manual_transfer' && order.property.transferAccount
            ? (order.property.transferAccount as Prisma.InputJsonValue)
            : Prisma.DbNull,
      },
    });
    await tx.auditLog.create({
      data: {
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action,
        targetType: 'payment',
        targetId: payment.id,
        reason: change.reason,
        before: {
          method: payment.method,
          providerRef: payment.providerRef,
          reference: payment.providerTransactionId,
          revision: order.financialRevision,
        },
        after: {
          orderId: id,
          outletId,
          number,
          method: change.to,
          reference,
          providerRef: key,
          recordedBy: original.actorId,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          revision: order.financialRevision + 1,
          verified: true,
        },
      },
    });
    return { ...preview, method: change.to, reference, revision: order.financialRevision + 1 };
  });
}
