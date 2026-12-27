import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Temporal } from '@js-temporal/polyfill';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { dateWindow } from '../reports/report-calendar.js';
import { COMPLETED } from '../superadmin/system-overview.js';
import { balances } from '../manager/settlement.js';
import { billPayments, dueOnBill } from './bill-balance.js';

import { tradeControl } from './trade-control.js';
const input = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid().optional(),
  day: z.iso.date().optional(),
  from: z.iso.date().optional(),
  control: z.literal('1').optional(),
  days: z.enum(['7', '14', '30']).default('7'),
});
export async function accountDashboard(db: PrismaClient, actor: StaffUserData, query: unknown) {
  const parsed = input.safeParse(query);
  if (!parsed.success) throw new BadRequestException('Select a property and valid reporting dates');
  const { propertyId: p, outletId, days } = parsed.data;
  await requireAccountScope(db, actor, p, outletId);
  return db.$transaction(
    async (tx) => {
      const hotel = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: { timeZone: true, baseCurrency: true, name: true },
      });
      const outlets = await tx.outlet.findMany({
        where: { propertyId: p, id: outletId },
        select: { id: true, nameI18n: true, status: true },
      });
      if (outletId && !outlets.length) throw new ForbiddenException();
      const names = new Map(
        outlets.map((o) => [o.id, String((o.nameI18n as Record<string, string>).en || 'Outlet')]),
      );
      const { timeZone: zone, baseCurrency: currency } = hotel;
      const today = Temporal.Now.plainDateISO(zone).toString(),
        day = parsed.data.day || today;
      const from = Temporal.PlainDate.from(day).subtract({ days: Number(days) - 1 });
      const { start, end } = dateWindow(from.toString(), day, zone);
      if (parsed.data.control) {
        if (
          !actor.roles.some(
            (r) =>
              r.propertyId === p &&
              (!r.outletId || r.outletId === outletId) &&
              ['group_admin', 'property_admin', 'accountant'].includes(r.role),
          )
        )
          throw new ForbiddenException();
        const first = parsed.data.from || from.toString();
        if (first > day || day > today || Date.parse(day) - Date.parse(first) > 366 * 86400000)
          throw new BadRequestException('Select up to one year through today');
        const window = dateWindow(first, day, zone);
        return tradeControl(
          tx,
          p,
          [...names.keys()],
          !outletId,
          window.start,
          window.end,
          first,
          day,
          currency,
          zone,
        );
      }
      const series = Array.from({ length: Number(days) }, (_, i) => ({
        date: from.add({ days: i }).toString(),
        sales: 0,
        matched: 0,
      }));
      const byDate = new Map(series.map((s) => [s.date, s]));
      const format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });
      const stats = outlets.map((o) => ({
        id: o.id,
        name: names.get(o.id)!,
        sales: 0,
        due: 0,
        orders: 0,
      }));
      const byOutlet = new Map(stats.map((s) => [s.id, s]));
      // Keep the operational order book separate from delivered revenue and captured tenders.
      const activity = series.map(({ date }) => ({
        date,
        orders: 0,
        outlets: stats.map((s) => ({
          ...s,
          paid: 0,
          delivered: 0,
          executive: 0,
          receipts: 0,
          review: 0,
        })),
      }));
      const trading = new Map(activity.map((d) => [d.date, d]));
      const orders = await tx.order.findMany({
        where: {
          propertyId: p,
          currency,
          isSynthetic: false,
          retiredBatchId: null,
          OR: [
            {
              status: { notIn: ['cart_pending', 'voided', 'cancelled', 'expired', 'refunded'] },
              placedAt: { gte: start, lt: end },
            },
            { status: { in: COMPLETED }, deliveredAt: { gte: start, lt: end } },
          ],
        },
        select: {
          id: true,
          outletId: true,
          totalMinor: true,
          placedAt: true,
          paymentMethod: true,
          deliveredAt: true,
          status: true,
          ...billPayments,
        },
      });
      // Use the same posted share allocation as Split Orders. Only the destination's own totals leave the service.
      const shares = new Map<string, Awaited<ReturnType<typeof balances>>>();
      for (let i = 0; i < orders.length; i += 300) {
        for (const part of await balances(
          tx,
          orders.slice(i, i + 300).map((o) => o.id),
        )) {
          const parts = shares.get(part.order_id) || [];
          parts.push(part);
          shares.set(part.order_id, parts);
        }
      }
      for (const o of orders) {
        const placed = trading.get(format.format(o.placedAt));
        const date =
          o.deliveredAt && COMPLETED.includes(o.status) ? format.format(o.deliveredAt) : '';
        const delivered = trading.get(date);
        const parts = shares.get(o.id) ?? [
          {
            destination: o.outletId,
            net: Math.max(
              0,
              o.totalMinor - o.managerActions.reduce((n, m) => n + m.amountMinor, 0),
            ),
            due: dueOnBill(o),
          },
        ];
        const credited = new Set<string>();
        for (const part of parts) {
          if ('voided' in part && part.voided) continue;
          const outlet = byOutlet.get(part.destination);
          if (!outlet) continue;
          const row = placed?.outlets.find((t) => t.id === outlet.id);
          if (o.paymentMethod === 'owner_internal') {
            if (row) row.executive += part.net;
            continue;
          }
          if (row && placed) {
            if (!credited.size) placed.orders++;
            if (!credited.has(outlet.id)) row.orders++;
            row.sales += part.net;
            row.due += Math.max(0, part.due);
            row.paid += Math.max(0, part.net - Math.max(0, part.due));
          }
          if (delivered) {
            byDate.get(date)!.sales += part.net;
            delivered.outlets.find((t) => t.id === outlet.id)!.delivered += part.net;
          }
          if (date === day) {
            outlet.sales += part.net;
            outlet.due += Math.max(0, part.due);
            if (!credited.has(outlet.id)) outlet.orders++;
          }
          credited.add(outlet.id);
        }
      }
      // Match by payment, retaining partial allocations and reversing refunded amounts. A second evidence source cannot count the same amount twice.
      const paymentRows = await tx.$queryRaw<
        {
          id: string;
          providerRef: string | null;
          number: string;
          location: string;
          method: string;
          at: Date;
          amount: number;
          settled: number;
          pending: boolean;
          reference: string | null;
        }[]
      >`
 select t.id,t."providerRef",o.number,o."outletId" location,t.method,coalesce(t."capturedAt",t."createdAt") as "at",
 t."amountMinor"-coalesce(t."refundedAmountMinor",0) amount,
 (case when l.id is not null and l."amountMinor"=t."amountMinor"-coalesce(t."refundedAmountMinor",0) then l."amountMinor"
 else (case when r.payment is not null then t."amountMinor" else 0 end)+coalesce(a.paid,0) end)::float8 settled,
 t.status in ('refund_pending','refund_unknown','refund_initiating') pending,coalesce(r.reference,a.ref,l.batch) reference
 from payments t join active_orders o on o.id=t."orderId"
 left join store_reconciled23 r on r.payment=t.id and r.property_id=o."propertyId"
 left join lateral(select sum(amount) paid,max(reference) ref from store_settlements24 where payment=t.id and property_id=o."propertyId") a on true
 left join settlement_lines l on l."paymentId"=t.id and l."outletId"=o."outletId" and l.currency=t.currency
 where o."propertyId"=${p} and o."outletId"=any(${[...names.keys()]}::text[]) and not o."isSynthetic" and o."paymentMethod"<>'owner_internal'
 and t.currency=${currency} and o.currency=t.currency and t.status in ('captured','refunded','refund_pending','refund_unknown','refund_initiating')
 and coalesce(t."capturedAt",t."createdAt")>=${start} and coalesce(t."capturedAt",t."createdAt")<${end}
 order by coalesce(t."capturedAt",t."createdAt") desc,t.id`;
      const payments = paymentRows.flatMap((r) => {
        const date = format.format(r.at),
          diff = r.amount - r.settled;
        const status =
          r.pending || diff < 0
            ? 'Review'
            : diff === 0
              ? 'Matched'
              : r.settled > 0
                ? 'Partial'
                : 'Unmatched';
        if (!r.pending && diff >= 0 && r.settled > 0) byDate.get(date)!.matched += r.settled;
        const row = trading.get(date)?.outlets.find((t) => t.id === r.location);
        if (row) {
          row.receipts += r.amount;
          if (status !== 'Matched') row.review++;
        }
        return date === day ? [{ ...r, status, diff, outlet: names.get(r.location) }] : [];
      });
      const openDays = await tx.businessDay.findMany({
        where: { propertyId: p, outletId: { in: [...names.keys()] }, status: 'open' },
        select: { outletId: true, businessDate: true },
        orderBy: { businessDate: 'asc' },
      });
      const expenses = await tx.expense.groupBy({
        by: ['status'],
        where: { propertyId: p, outletId, currency, incurredOn: new Date(day) },
        _sum: { amountMinor: true },
        _count: true,
      });
      return {
        hotel,
        today,
        day,
        series,
        activity,
        stats,
        payments,
        openDays: openDays.map((o) => ({
          name: names.get(o.outletId),
          date: o.businessDate.toISOString().slice(0, 10),
        })),
        expenses: expenses.map((o) => ({
          status: o.status,
          count: o._count,
          amount: o._sum.amountMinor || 0,
        })),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20000 },
  );
}

export async function requireAccountScope(
  db: PrismaClient,
  actor: StaffUserData,
  p: string,
  outletId?: string,
) {
  if (actor.lockedStation) throw new ForbiddenException();
  if (
    !actor.roles.some(
      (r) =>
        r.propertyId === p &&
        ['group_admin', 'property_admin', 'accountant', 'manager'].includes(r.role) &&
        (!r.outletId || r.outletId === outletId),
    )
  ) {
    const anchors = actor.roles
      .filter((r) => !r.outletId && r.role === 'group_admin')
      .map((r) => r.propertyId);
    if (!anchors.length) throw new ForbiddenException();
    const property = await db.property.findUnique({ where: { id: p }, select: { groupId: true } });
    if (
      !property?.groupId ||
      !(await db.property.count({ where: { id: { in: anchors }, groupId: property.groupId } }))
    )
      throw new ForbiddenException();
  }
}
