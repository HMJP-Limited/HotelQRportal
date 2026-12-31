import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { billPayments, dueOnBill, netCollected } from './bill-balance.js';
import { financials } from './order-financials.js';

type Tx = Prisma.TransactionClient;
type Line = {
  orderId: string;
  revision: number;
  amountMinor: number;
  expectedMethod?: string;
  requestId?: string;
};
export type Receipt = {
  batchId: string;
  hotel: string;
  currency: string;
  zone: string;
  method: string;
  reference: string;
  totalMinor: number;
  collectedAt: string;
  outletId: string;
  lines: {
    orderId: string;
    outletId: string;
    outlet: string;
    number: string;
    amountMinor: number;
    totalMinor: number;
    placedAt: string;
    priorMinor: number;
    taxMinor: number;
    allocation: string;
  }[];
};
const action = 'payment.merged';
const cancelled = ['cart_pending', 'cancelled', 'refunded', 'expired', 'voided'];
const conflict = () =>
  new ConflictException(
    'The merged check changed or was already used. Refresh the outstanding orders.',
  );

// One payment evidence record. Individual captures still drive tax, settlement,
// refunds and staff attribution. No additional collection is posted for the total.
export async function mergedPayment(
  tx: Tx,
  actor: StaffUserData,
  outletId: string,
  input: { batchId: string; currency: string; totalMinor: number; shiftId?: string },
  lines: Line[],
  reference: string,
  capture: (line: Line, site: string, index: number) => Promise<string>,
) {
  if (!actor.familyId || actor.lockedStation) throw new ForbiddenException();
  const method = lines[0]?.expectedMethod ?? 'cash_on_delivery';
  if (lines.some((l) => (l.expectedMethod ?? 'cash_on_delivery') !== method))
    throw new ConflictException('Select bills with one payment method.');
  const { batchId, currency, totalMinor } = input;
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        actor.id,
        outletId,
        input.shiftId,
        currency,
        totalMinor,
        reference,
        method,
        lines.map((l) => [l.orderId, l.revision, l.amountMinor, l.requestId]),
      ]),
    )
    .digest('hex');
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${'merged/' + batchId},0))`;
  const scope = await tx.outlet.findFirst({
    where: { ...assistedOutletScope(actor, true), id: outletId },
    select: {
      propertyId: true,
      property: { select: { name: true, timeZone: true, baseCurrency: true } },
    },
  });
  if (!scope || scope.property.baseCurrency !== currency) throw new ForbiddenException();
  const propertyId = scope.propertyId;
  const existing = await tx.auditLog.findFirst({ where: { action, targetId: batchId } });
  if (existing) {
    const prior = existing.after as unknown as { fingerprint: string; receipt: Receipt };
    if (existing.propertyId !== propertyId || prior.fingerprint !== fingerprint) throw conflict();
    await authorizeReceipt(tx, actor, propertyId, prior.receipt);
    return { receipt: prior.receipt, repeated: true };
  }
  // Lock in stable order, including checks at other staffed outlets of this hotel.
  for (const line of lines) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${line.orderId}))`;
    await tx.$queryRaw`select id from active_orders where id=${line.orderId} and "propertyId"=${propertyId} for update`;
  }
  const orders = await tx.order.findMany({
    where: {
      id: { in: lines.map((l) => l.orderId) },
      propertyId,
      outlet: assistedOutletScope(actor, true),
      isSynthetic: false,
      diningCheckId: null,
      currency,
      paymentMethod: method,
      status: { notIn: cancelled },
    },
    include: { ...billPayments, outlet: { select: { nameI18n: true } } },
  });
  if (orders.length !== lines.length || !orders.some((o) => o.outletId === outletId))
    throw conflict();
  const adjusted = await financials(tx, orders);
  const receipt: Receipt = {
    batchId,
    hotel: scope.property.name,
    currency,
    zone: scope.property.timeZone,
    method,
    reference,
    totalMinor,
    outletId,
    collectedAt: new Date().toISOString(),
    lines: [],
  };
  for (const [i, line] of lines.entries()) {
    const o = orders.find((o) => o.id === line.orderId)!;
    const net = adjusted.get(o.id);
    if (
      (input.shiftId && o.outletId !== outletId) ||
      o.financialRevision !== line.revision ||
      line.amountMinor !== dueOnBill(o) ||
      net?.badLink ||
      o.idempotencyKey?.startsWith('breakfast:')
    )
      throw conflict();
    const allocation = await capture(line, o.outletId, i);
    receipt.lines.push({
      orderId: o.id,
      number: o.number,
      outletId: o.outletId,
      outlet: String((o.outlet.nameI18n as { en?: string })?.en || 'Service outlet'),
      amountMinor: line.amountMinor,
      totalMinor: net?.netTotalMinor ?? o.totalMinor,
      placedAt: o.placedAt.toISOString(),
      priorMinor: netCollected(o),
      taxMinor: net?.taxMinor ?? o.taxMinor,
      allocation,
    });
  }
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action,
      targetType: 'merged_payment',
      targetId: batchId,
      after: { fingerprint, receipt },
    },
  });
  return { receipt, repeated: false };
}

async function authorizeReceipt(tx: Tx, actor: StaffUserData, propertyId: string, r: Receipt) {
  const ids = [...new Set(r.lines.map((l) => l.outletId))];
  if (
    actor.lockedStation ||
    !actor.familyId ||
    (await tx.outlet.count({
      where: { propertyId, id: { in: ids }, ...assistedOutletScope(actor, true) },
    })) !== ids.length
  )
    throw new ForbiddenException();
}
export async function mergedReceipt(
  tx: Tx,
  actor: StaffUserData,
  outletId: string,
  number: string,
) {
  const site = await tx.outlet.findFirst({
    where: { ...assistedOutletScope(actor, true), id: outletId },
    select: { propertyId: true },
  });
  if (!site || !number?.trim()) throw new NotFoundException();
  const row = await tx.auditLog.findFirst({
    where: {
      propertyId: site.propertyId,
      action,
      OR: [
        { targetId: number.trim() },
        {
          after: {
            path: ['receipt', 'lines'],
            array_contains: [{ number: number.trim().replace(/^#/, '').toUpperCase() }],
          },
        },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
  const receipt = (row?.after as unknown as { receipt: Receipt } | null)?.receipt;
  if (!receipt || !receipt.lines.some((l) => l.outletId === outletId))
    throw new NotFoundException('No matching receipt at this outlet.');
  await authorizeReceipt(tx, actor, site.propertyId, receipt);
  return receipt;
}
