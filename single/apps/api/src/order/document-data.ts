import { orderTotals } from '@hotelqr/contracts';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  customerPayments,
  hasRecordedPayment,
  receiptSettlement,
  stamp,
  vatLabel,
  type ReceiptPrintContext,
} from './receipt-pdf.js';

export const documentInclude = {
  outlet: { select: { nameI18n: true } },
  room: { select: { number: true } },
  table: { select: { label: true } },
  roomStay: { select: { room: { select: { number: true } } } },
  items: { include: { outletMenuItem: { select: { kitchenStation: true } } } },
  payments: { orderBy: { createdAt: 'asc' } },
  cashCollections: true,
  cashPayouts: true,
  managerActions: { where: { status: 'completed' } },
  pmsPostings: { where: { status: 'posted' } },
  firsRecords: { orderBy: { invoiceRevision: 'desc' }, take: 1 },
} satisfies Prisma.OrderInclude;

type Snapshot = Prisma.OrderGetPayload<{ include: typeof documentInclude }> & {
  voidMinor?: number;
  originalTotalMinor?: number;
};
// Identify the original operator, never the person printing a later copy.
// Manual confirmations store their operator in the order audit event.
export async function receiptStaffName(
  db: Pick<Prisma.TransactionClient, 'user' | 'auditLog'>,
  order: Snapshot,
): Promise<string | undefined> {
  const manual = order.payments.filter(
    (p) => p.provider === 'hotel_manual' && hasRecordedPayment(p.status) && p.amountMinor > 0,
  );
  const actors = new Map<string, string>();
  if (manual.length) {
    const confirmations = await db.auditLog.findMany({
      where: {
        propertyId: order.propertyId,
        targetType: 'order',
        targetId: order.id,
        actorType: 'staff',
        action: 'manual.payment.confirmed',
      },
      select: { actorId: true, after: true },
    });
    for (const event of confirmations) {
      const id = (event.after as { paymentId?: unknown } | null)?.paymentId;
      if (event.actorId && typeof id === 'string') actors.set(id, event.actorId);
    }
  }
  const collected = [
    ...(order.cashCollections ?? [])
      .filter((c) => c.amountMinor > 0)
      .map((c) => ({ id: c.collectorId, at: c.collectedAt })),
    ...manual.map((p) => ({ id: actors.get(p.id), at: p.paidAt ?? p.createdAt })),
  ].sort((a, b) => +b.at - +a.at);
  const ids = [
    ...new Set(
      [...collected.map((c) => c.id), order.createdByStaff].filter((id): id is string => !!id),
    ),
  ];
  if (!ids.length) return undefined;
  const users = await db.user.findMany({
    where: {
      id: { in: ids },
      OR: [
        { propertyId: order.propertyId },
        { roleAssignments: { some: { propertyId: order.propertyId } } },
      ],
    },
    select: { id: true, name: true },
  });
  for (const id of ids) {
    const name = users.find((user) => user.id === id)?.name.trim();
    if (name) return name.toUpperCase();
  }
  return undefined;
}

export function appliedRate(
  order: Pick<Snapshot, 'appliedVatRate' | 'subtotalMinor' | 'taxMinor'>,
  configured: string | number,
) {
  if (order.appliedVatRate != null) return order.appliedVatRate;
  // A legacy order stores rounded VAT. Only use a historical candidate if it reproduces the exact tax.
  if (order.subtotalMinor <= 0) return null;
  try {
    const totals = orderTotals([{ linePriceMinor: order.subtotalMinor }], {
      vatRate: configured,
      serviceChargeRate: 0,
    });
    return totals.ofWhichVat === String(order.taxMinor) ? String(configured) : null;
  } catch {
    return null;
  }
}
export function documentData(
  order: Snapshot,
  timeZone: string,
  rate: number | string,
): ReceiptPrintContext {
  const outlet = order.outlet.nameI18n as Record<string, string>;
  const credits = order.managerActions ?? [];
  const discount = credits
    .filter((a) => a.action === 'discount')
    .reduce((n, a) => n + a.amountMinor, 0);
  const adjusted = credits.reduce((n, a) => n + a.amountMinor, 0) - discount;
  const posted = order.pmsPostings.reduce((n, p) => n + p.amountMinor, 0);
  const roomNumber = order.room?.number ?? (posted > 0 ? order.roomStay?.room.number : undefined);
  const destination = [
    order.table ? 'Table ' + order.table.label.replace(/^table\s+/i, '') : '',
    roomNumber ? 'Room ' + roomNumber.replace(/^room\s+/i, '') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const current = order.firsRecords.find((f) => f.invoiceRevision === order.financialRevision);
  return {
    ...(order.voidMinor && {
      voidMinor: String(order.voidMinor),
      originalTotalMinor: String(order.originalTotalMinor),
    }),
    serviceCount: (
      order.items[0]?.menuItemSnapshot as {
        serviceCount?: ReceiptPrintContext['serviceCount'];
      } | null
    )?.serviceCount,
    promotionName: order.items
      .map((item) => (item.menuItemSnapshot as { promotionName?: string })?.promotionName)
      .find((name) => typeof name === 'string' && name.length > 0),
    promotionMinor: String(
      order.items.reduce((sum, item) => {
        const v = (item.menuItemSnapshot as { discountMinor?: number })?.discountMinor;
        return sum + (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
      }, 0),
    ),
    supplyDate: order.deliveredAt ?? order.placedAt,
    placedAt: order.placedAt,
    timeZone,
    vatRate: appliedRate(order, rate),
    outlet: outlet?.en ?? Object.values(outlet ?? {})[0] ?? 'Outlet',
    destination: destination || 'Pickup',
    billing: { name: order.buyerName, tin: order.buyerTin, kind: order.invoiceType },
    financialRevision: order.financialRevision,
    firsSandbox: current?.sandbox,
    firsRevisionPending: order.firsRecords.length > 0 && !current,
    synthetic: order.isSynthetic,
    postedToRoomMinor: String(posted),
    postedAt: order.pmsPostings.map((p) => p.updatedAt).sort((a, b) => +b - +a)[0],
    ...(discount ? { discountMinor: String(discount) } : {}),
    ...(adjusted ? { adjustedMinor: String(adjusted) } : {}),
    items: order.items.map((item) => {
      const snapshot = item.menuItemSnapshot as Record<string, unknown>;
      return {
        id: item.id,
        unitMinor: String(item.unitPriceMinor),
        status: item.status,
        allergens: Array.isArray(snapshot?.allergenTags)
          ? snapshot.allergenTags.filter((v): v is string => typeof v === 'string' && !!v.trim())
          : [],
        notes: typeof snapshot?.notes === 'string' ? snapshot.notes : undefined,
        modifiers: Array.isArray(snapshot?.modifierDescriptions)
          ? snapshot.modifierDescriptions.filter(
              (v): v is string => typeof v === 'string' && !!v.trim(),
            )
          : [],
      };
    }),
    payments: [
      ...order.payments.map((p) => ({
        method: p.method,
        provider: p.provider,
        reference: p.providerRef,
        providerTransactionId: p.providerTransactionId,
        customerReference:
          p.providerRef && p.id && p.method !== 'loyalty'
            ? createHash('sha256')
                .update('receipt:' + p.id)
                .digest('hex')
                .slice(0, 10)
                .toUpperCase()
            : undefined,
        cardLastFour: p.cardLastFour,
        status: p.status,
        amountMinor: String(p.amountMinor),
        refundedMinor: String(p.refundedAmountMinor ?? 0),
        paidAt:
          p.paidAt ??
          p.capturedAt ??
          (['hotel_manual', 'internal_loyalty'].includes(p.provider) ? p.createdAt : null),
        capturedAt: p.capturedAt,
        currency: p.currency,
      })),
      ...(order.cashCollections ?? []).map((c) => ({
        method: 'cash',
        provider: 'Cashier till',
        reference: c.id,
        status: 'captured',
        amountMinor: String(c.amountMinor),
        tenderedMinor: c.tenderedMinor ? String(c.tenderedMinor) : undefined,
        currency: order.currency,
        paidAt: c.collectedAt,
        capturedAt: c.collectedAt,
      })),
      ...(order.cashPayouts ?? []).map((p) => ({
        method: 'cash',
        provider: 'Cashier till',
        reference: p.id,
        status: 'refunded',
        amountMinor: '0',
        refundedMinor: String(p.amountMinor),
        currency: order.currency,
        capturedAt: p.createdAt,
      })),
    ],
  };
}
export function digitalSummary(order: Snapshot, context: ReceiptPrintContext) {
  const info = receiptSettlement(String(order.totalMinor), context, order.currency, order.status);
  return {
    status: info.status,
    vat: vatLabel(context.vatRate),
    outlet: context.outlet,
    destination: context.destination,
    customer: context.billing?.name,
    date: stamp(order.placedAt, context.timeZone ?? 'UTC'),
    items: context.items?.map((i) => ({ unit: i.unitMinor, modifiers: i.modifiers })),
    payments: customerPayments(context),
    posted: info.posted.toString(),
    refunded: info.refunded.toString(),
    outstanding: info.showBalance ? String(info.balance) : '0',
    promotion: context.promotionMinor ?? '0',
    promotionName: context.promotionName,
    discount: context.discountMinor ?? '0',
    subtotal: String(order.subtotalMinor),
    adjustment: context.adjustedMinor ?? '0',
    ...(context.voidMinor && {
      voided: context.voidMinor,
      originalTotal: context.originalTotalMinor,
    }),
    total: String(
      Math.max(
        0,
        order.totalMinor - Number(context.adjustedMinor ?? 0) - Number(context.discountMinor ?? 0),
      ),
    ),
  };
}
