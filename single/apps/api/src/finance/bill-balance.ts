import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
export const billPayments = {
  cashPayouts: { select: { amountMinor: true } },
  cashCollections: { select: { amountMinor: true } },
  payments: {
    where: {
      status: {
        in: ['captured', 'refund_pending', 'refund_unknown', 'refunded', 'refund_initiating'],
      },
    },
    select: { amountMinor: true, refundedAmountMinor: true },
  },
  managerActions: { where: { status: 'completed' }, select: { amountMinor: true } },
  pmsPostings: { where: { status: 'posted' }, select: { amountMinor: true } },
} satisfies Prisma.OrderInclude;

type BalanceInput = Prisma.OrderGetPayload<{
  select: typeof billPayments & { totalMinor: true; status: true };
}>;
export function netCollected(order: BalanceInput) {
  const collected = order.cashCollections.reduce((sum, c) => sum + c.amountMinor, 0);
  const captured = order.payments.reduce(
    (sum, p) => sum + p.amountMinor - (p.refundedAmountMinor ?? 0),
    0,
  );
  const posted = order.pmsPostings.reduce((sum, p) => sum + p.amountMinor, 0);
  const paidOut = order.cashPayouts.reduce((sum, p) => sum + p.amountMinor, 0);
  return collected + captured + posted - paidOut;
}

export function billNetDue(order: BalanceInput) {
  const credit = order.managerActions.reduce((sum, a) => sum + a.amountMinor, 0);
  const bill = ['cancelled', 'voided', 'expired'].includes(order.status)
    ? 0
    : Math.max(0, order.totalMinor - credit);
  return bill - netCollected(order);
}

export function dueOnBill(order: Parameters<typeof billNetDue>[0]) {
  return Math.max(0, billNetDue(order));
}

export function billPaymentState(
  order: BalanceInput & { paymentMethod: string },
  dueMinor = dueOnBill(order),
) {
  if (order.paymentMethod === 'owner_internal') return 'owner';
  if (['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'].includes(order.status))
    return null;

  const hasPayment = netCollected(order) > 0;
  if (dueMinor > 0) return hasPayment ? 'partial' : 'pending';
  return hasPayment ? 'paid' : 'no_charge';
}

export function portionPaymentState(portion: {
  dueMinor: number;
  totalMinor: number;
  credit: number;
}) {
  const net = portion.totalMinor - portion.credit;
  if (portion.dueMinor > 0) return portion.dueMinor < net ? 'partial' : 'pending';
  return net > 0 ? 'paid' : 'no_charge';
}

export async function assertNoPendingCorrection(tx: Prisma.TransactionClient, orderId: string) {
  const count = await tx.managerActionRequest.count({
    where: { orderId, status: { in: ['pending', 'approved', 'executing', 'failed'] } },
  });
  if (count)
    throw new ConflictException('Resolve the receipt correction before accepting another payment.');
}

export const billLocation = {
  room: { select: { number: true } },
  table: { select: { label: true } },
} satisfies Prisma.OrderInclude;

export function billDestination(order: Prisma.OrderGetPayload<{ select: typeof billLocation }>) {
  return order.room
    ? 'Room ' + order.room.number
    : order.table
      ? 'Table ' + order.table.label
      : 'Pickup';
}
