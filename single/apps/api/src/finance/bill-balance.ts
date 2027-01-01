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
  const hold = await tx.auditLog.findFirst({
    where: {
      targetType: 'order',
      targetId: orderId,
      action: {
        in: ['staff.purchase.assigned', 'staff.purchase.released', 'staff.purchase.deducted'],
      },
    },
    orderBy: { createdAt: 'desc' },
    select: { action: true },
  });
  if (hold?.action === 'staff.purchase.assigned')
    throw new ConflictException(
      'Assigned to salary credit. Ask Payroll to release the purchase before collecting another payment.',
    );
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

// Keep clock data opt-in. Most balance checks need only amounts.
export const timedBill = {
  ...billPayments,
  payments: {
    ...billPayments.payments,
    select: {
      ...billPayments.payments.select,
      paidAt: true,
      capturedAt: true,
      provider: true,
      createdAt: true,
      currency: true,
    },
  },
  cashCollections: { select: { amountMinor: true, collectedAt: true } },
  pmsPostings: { ...billPayments.pmsPostings, select: { amountMinor: true, updatedAt: true } },
} satisfies Prisma.OrderInclude;

type ClockBill = Prisma.OrderGetPayload<{
  select: typeof timedBill & {
    currency: true;
    totalMinor: true;
    status: true;
    paymentMethod: true;
  };
}>;
export function orderClock(o: ClockBill) {
  const latest = (dates: (Date | null | undefined)[]): Date | null =>
    dates.filter((v): v is Date => !!v).sort((a, b) => +b - +a)[0] ?? null;
  const paidAt = latest([
    ...o.cashCollections.filter((c) => c.amountMinor > 0).map((c) => c.collectedAt),
    ...o.payments
      .filter((p) => p.currency === o.currency && p.amountMinor > 0)
      .map(
        (p) =>
          p.paidAt ??
          p.capturedAt ??
          (['hotel_manual', 'internal_loyalty'].includes(p.provider) ? p.createdAt : null),
      ),
  ]);
  const postedAt = latest(o.pmsPostings.filter((p) => p.amountMinor > 0).map((p) => p.updatedAt));
  const state = billPaymentState({
    ...o,
    payments: o.payments.filter((p) => p.currency === o.currency),
  });
  return {
    paidAt,
    postedAt,
    clockState:
      state === 'partial'
        ? 'Partial'
        : state === 'owner'
          ? 'Executive'
          : state === 'no_charge'
            ? 'No charge'
            : state === 'paid'
              ? 'Paid'
              : state === 'pending'
                ? 'Not paid'
                : o.status,
  };
}

/** Never expose the underlying payment rows on operational tickets. */
export function ticketClock<T extends ClockBill>(row: T) {
  const { payments, cashCollections, pmsPostings, cashPayouts, managerActions, ...ticket } = row;
  return { ...ticket, ...(payments ? orderClock(row) : {}) };
}
