import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { orderTotals } from '@hotelqr/contracts';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { appliedRate } from '../order/document-data.js';
import { authorize, reloadActor } from './transaction-policy.js';

export const discountRequest = z.strictObject({
  orderId: z.uuid(),
  revision: z.int().positive(),
  kind: z.enum(['fixed', 'percent', 'remove']),
  value: z.int().nonnegative().max(2147483647),
  reason: z.string().trim().min(5).max(200),
});

const select = {
  id: true,
  propertyId: true,
  outletId: true,
  status: true,
  placedAt: true,
  subtotalMinor: true,
  taxMinor: true,
  appliedVatRate: true,
  totalMinor: true,
  financialRevision: true,
  currency: true,
  revision: true,
  isSynthetic: true,
  diningCheckId: true,
  paymentMethod: true,
  promoRedemption: { select: { campaignId: true } },
  idempotencyKey: true,
  property: { select: { taxConfig: true } },
  managerActions: {
    where: { action: 'discount', status: 'completed' },
    select: { id: true, amountMinor: true },
  },
  _count: {
    select: {
      payments: { where: { status: { not: 'failed' } } },
      cashCollections: true,
      pmsPostings: true,
      firsRecords: true,
      managerActions: {
        where: {
          status: { notIn: ['rejected', 'superseded'] },
          NOT: { action: 'discount', status: 'completed' },
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

export async function discountOffer(tx: Prisma.TransactionClient, id: string) {
  const order = await tx.order.findUniqueOrThrow({ where: { id }, select });
  const configured = (order.property.taxConfig as { vatRate?: number | string } | null)?.vatRate;
  const rate = appliedRate(order, configured ?? 0.075) ?? (order.taxMinor === 0 ? '0' : null);
  if (
    rate === null ||
    order.isSynthetic ||
    order.diningCheckId ||
    order.promoRedemption ||
    order.idempotencyKey?.startsWith('breakfast:') ||
    ![
      'placed',
      'accepted',
      'preparing',
      'ready',
      'out_for_delivery',
      'delivered',
      'completed',
    ].includes(order.status) ||
    !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(order.paymentMethod) ||
    Math.min(order.subtotalMinor, order.totalMinor - 1) <= 0 ||
    Object.values(order._count).some(Boolean)
  )
    return null;
  const [blocked] = await tx.$queryRaw<{ value: boolean }[]>`select
    exists(select from split_sales where order_id=${id})
    or exists(select from transaction_reviews where "orderId"=${id} and status='pending')
    or exists(select from audit_logs a where a."targetId"=${id} and a.action='pos.amount.requested'
      and not exists(select from audit_logs f where f."targetId"=${id}
        and f.action='pos.terminal.final' and f.after->>'key'=a.after->>'key'))
    or exists(select from business_days where "outletId"=${order.outletId}
      and status<>'open' and "openedAt"<=${order.placedAt} and "closedAt">=${order.placedAt})
    as value`;
  if (blocked?.value) return null;
  const existing = order.managerActions.reduce((sum, credit) => sum + credit.amountMinor, 0);
  const audit =
    order.managerActions.length === 1
      ? await tx.auditLog.findFirst({
          where: {
            targetType: 'manager_action_request',
            targetId: order.managerActions[0]!.id,
            action: { in: ['transaction.discount.applied', 'transaction.discount.replaced'] },
          },
          select: { after: true },
        })
      : null;
  const terms = z
    .object({ kind: z.enum(['fixed', 'percent']), value: z.int().positive() })
    .safeParse(audit?.after);
  return {
    order,
    rate,
    maximum: Math.min(order.subtotalMinor, order.totalMinor - 1),
    existing,
    current: existing
      ? {
          amountMinor: existing,
          ...(terms.success ? terms.data : { kind: 'fixed' as const, value: existing }),
        }
      : null,
  };
}

export async function applyOrderDiscount(
  db: PrismaClient,
  actor: StaffUserData,
  input: z.infer<typeof discountRequest>,
  key: string,
) {
  if (
    !key?.trim() ||
    key.length > 200 ||
    (input.kind === 'percent' && input.value > 10000) ||
    (input.kind === 'remove' ? input.value !== 0 : input.value < 1)
  )
    throw new BadRequestException('Enter a valid discount and request reference.');
  if (actor.lockedStation) throw new ForbiddenException();
  const { orderId, reason, kind, value } = input;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${orderId}))`;
    await tx.$queryRaw`select id from active_orders where id=${orderId} for update`;
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    const user = await reloadActor(tx, actor.id);
    const amountMinor =
      kind !== 'percent'
        ? value
        : Number((BigInt(order.subtotalMinor) * BigInt(value) + 5000n) / 10000n);
    await authorize(tx, user, order, 'discount', amountMinor);
    const prior = await tx.managerActionRequest.findUnique({ where: { idempotencyKey: key } });
    if (prior) {
      const saved = await tx.auditLog.findFirst({
        where: {
          targetId: prior.id,
          targetType: 'manager_action_request',
          action: {
            in: [
              'transaction.discount.applied',
              'transaction.discount.replaced',
              'transaction.discount.removed',
            ],
          },
        },
        select: { after: true },
      });
      const terms = saved?.after as
        { revision?: number; kind?: string; value?: number } | undefined;
      if (
        prior.orderId !== orderId ||
        prior.requestedBy !== actor.id ||
        prior.reason !== reason ||
        prior.amountMinor !== amountMinor ||
        terms?.revision !== input.revision ||
        terms.kind !== kind ||
        terms.value !== value
      )
        throw new ConflictException('Request reference already used.');
      return { status: kind === 'remove' ? 'discount_removed' : 'discounted', amountMinor };
    }
    const offer = await discountOffer(tx, orderId);
    if (!offer || order.financialRevision !== input.revision)
      throw new ConflictException(
        'This bill changed or is no longer eligible for a discount. Refresh it before retrying.',
      );
    if (offer.existing) await authorize(tx, user, order, 'discount', offer.existing);
    if (kind === 'remove' && !offer.existing)
      throw new ConflictException('There is no applied discount to remove.');
    if (kind !== 'remove' && (amountMinor < 1 || amountMinor > offer.maximum))
      throw new BadRequestException(
        'The discount must fit within the item subtotal and leave a balance due.',
      );
    const taxMinor = Number(
      orderTotals([{ linePriceMinor: order.subtotalMinor - amountMinor }], {
        vatRate: offer.rate,
        serviceChargeRate: 0,
      }).ofWhichVat,
    );
    const now = new Date();
    if (offer.order.managerActions.length)
      await tx.managerActionRequest.updateMany({
        where: { id: { in: offer.order.managerActions.map((action) => action.id) } },
        data: { status: 'superseded' },
      });
    const credit = await tx.managerActionRequest.create({
      data: {
        orderId,
        propertyId: order.propertyId,
        action: 'discount',
        reason,
        amountMinor,
        status: kind === 'remove' ? 'superseded' : 'completed',
        requestedBy: actor.id,
        approvedBy: actor.id,
        approvalReason: 'Within delegated authority',
        idempotencyKey: key,
        decidedAt: now,
        executedAt: now,
      },
    });
    await tx.order.update({
      where: { id: orderId },
      data: {
        taxMinor,
        appliedVatRate: offer.rate,
        financialRevision: { increment: 1 },
        revision: { increment: 1 },
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: order.status,
        actorType: 'staff',
        actorId: actor.id,
        revision: order.revision + 1,
        note:
          (kind === 'remove'
            ? 'Discount removed: '
            : offer.existing
              ? 'Discount corrected: '
              : 'Discount: ') + reason,
      },
    });
    await tx.auditLog.create({
      data: {
        propertyId: order.propertyId,
        actorId: actor.id,
        actorType: 'staff',
        targetType: 'manager_action_request',
        targetId: credit.id,
        action:
          kind === 'remove'
            ? 'transaction.discount.removed'
            : offer.existing
              ? 'transaction.discount.replaced'
              : 'transaction.discount.applied',
        reason,
        before: {
          orderId,
          taxMinor: order.taxMinor,
          totalMinor: order.totalMinor,
          discountMinor: offer.existing,
          previousCredits: offer.order.managerActions.map((a) => a.id),
        },
        after: {
          orderId,
          revision: input.revision,
          kind,
          value,
          amountMinor,
          taxMinor,
          dueMinor: order.totalMinor - amountMinor,
        },
      },
    });
    return { status: kind === 'remove' ? 'discount_removed' : 'discounted', amountMinor };
  });
}
