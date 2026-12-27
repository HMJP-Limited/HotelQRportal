import { financials } from '../finance/order-financials.js';
import { Temporal } from '@js-temporal/polyfill';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
type Count = {
  unit?: string;
  units?: number;
  rateMinor?: number;
  waived?: boolean;
  waivedMinor?: number;
};
export function chargeSummary(o: {
  subtotalMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  items: { menuItemSnapshot: unknown }[];
}) {
  const c = (o.items[0]?.menuItemSnapshot as { serviceCount?: Count } | null)?.serviceCount;
  return {
    subtotalMinor: o.subtotalMinor,
    taxMinor: o.taxMinor,
    serviceChargeMinor: o.serviceChargeMinor,
    serviceCount: c
      ? {
          unit: c.unit,
          units: c.units,
          rateMinor: c.rateMinor,
          waived: c.waived,
          waivedMinor: c.waivedMinor,
        }
      : null,
  };
}
export const chargeQuery = z
  .object({
    from: z.string().date(),
    to: z.string().date(),
    cursor: z.string().uuid().optional(),
    shift: z.string().uuid().optional(),
  })
  .strict();
export async function chargeReport(
  db: PrismaClient,
  user: StaffUserData,
  outletId: string,
  q: z.infer<typeof chargeQuery>,
) {
  const o = await db.outlet.findFirst({
    where: { id: outletId, status: 'active' },
    select: { propertyId: true, property: { select: { timeZone: true } } },
  });
  if (
    !o ||
    user.lockedStation ||
    !user.roles.some(
      (r) =>
        r.propertyId === o.propertyId &&
        (!r.outletId || r.outletId === outletId) &&
        ['manager', 'property_admin', 'group_admin', 'accountant'].includes(r.role),
    )
  )
    throw new ForbiddenException();
  const from = Temporal.PlainDate.from(q.from),
    end = Temporal.PlainDate.from(q.to).add({ days: 1 });
  const days = from.until(end).days;
  if (days < 1 || days > 93) throw new BadRequestException('Choose 1 to 93 days');
  const date = (d: Temporal.PlainDate) =>
    new Date(d.toZonedDateTime(o.property.timeZone).epochMilliseconds);
  const list = await db.order.findMany({
    where: {
      propertyId: o.propertyId,
      outletId,
      isSynthetic: false,
      status: { notIn: ['voided', 'expired', 'cancelled', 'cart_pending'] },
      placedAt: { gte: date(from), lt: date(end) },
      id: { gt: q.cursor },
      ...(q.shift ? { cashCollections: { some: { shiftId: q.shift } } } : {}),
    },
    orderBy: { id: 'asc' },
    take: 101,
    select: {
      id: true,
      number: true,
      currency: true,
      createdByStaff: true,
      attribution: true,
      events: { where: { revision: 1, actorType: 'staff' }, take: 1, select: { actorId: true } },
      acceptedAt: true,
      readyAt: true,
      deliveredAt: true,
      placedAt: true,
      status: true,
      totalMinor: true,
      taxMinor: true,
      serviceChargeMinor: true,
      subtotalMinor: true,
      paymentMethod: true,
      ...billPayments,
      cashCollections: { select: { amountMinor: true, collectorId: true, shiftId: true } },
      items: { take: 1, select: { menuItemSnapshot: true } },
    },
  });
  const amounts = await financials(db, list);
  const audits = await db.auditLog.findMany({
    where: {
      propertyId: o.propertyId,
      targetId: { in: list.map((r) => r.id) },
      action: { in: ['order.unpaid_edited', 'order.service_charge_waived'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { targetId: true, actorId: true, reason: true, after: true, action: true },
  });
  const ids = new Set(
    list
      .flatMap((r) => [
        r.createdByStaff,
        r.attribution?.staffId ?? r.events[0]?.actorId ?? null,
        ...r.cashCollections.map((x) => x.collectorId),
      ])
      .concat(audits.map((r) => r.actorId)),
  );
  const names = new Map(
    (
      await db.user.findMany({
        where: { id: { in: [...ids].filter((id): id is string => !!id) } },
        select: { id: true, name: true },
      })
    ).map((x) => [x.id, x.name]),
  );
  return {
    next: list.length > 100 ? list[99]!.id : null,
    rows: list.slice(0, 100).map((r) => {
      const c = chargeSummary(r).serviceCount;
      const audit = c?.waived ? audits.find((a) => a.targetId === r.id) : null;
      const due = dueOnBill(r);
      const f = amounts.get(r.id);
      return {
        number: r.number,
        date: r.placedAt,
        acceptedAt: r.acceptedAt,
        readyAt: r.readyAt,
        deliveredAt: r.deliveredAt,
        prepMinutes:
          r.acceptedAt && r.readyAt ? Math.round((+r.readyAt - +r.acceptedAt) / 60000) : null,
        deliveryMinutes:
          r.deliveredAt && r.readyAt ? Math.round((+r.deliveredAt - +r.readyAt) / 60000) : null,
        currency: r.currency,
        status: r.status,
        waiter:
          names.get(r.attribution?.staffId ?? r.events[0]?.actorId ?? r.createdByStaff ?? '') || '',
        cashier: [...new Set(r.cashCollections.map((x) => names.get(x.collectorId)))].join(', '),
        shift: [...new Set(r.cashCollections.map((x) => x.shiftId))].join(', '),
        unit: c?.unit,
        units: c?.units,
        rateMinor: c?.rateMinor,
        vatMinor: f?.taxMinor ?? r.taxMinor,
        totalMinor: f?.netTotalMinor ?? r.totalMinor,
        chargeMinor: f?.serviceChargeMinor ?? r.serviceChargeMinor,
        waivedMinor: c?.waived
          ? (c.waivedMinor ?? (c.rateMinor && c.units ? c.units * c.rateMinor : null))
          : 0,
        manager: names.get(audit?.actorId ?? ''),
        reason:
          audit?.action === 'order.service_charge_waived'
            ? audit.reason
            : (audit?.after as { waiverReason?: string })?.waiverReason,
        balanceMinor: due,
        settlement:
          r.paymentMethod === 'owner_internal'
            ? 'internal'
            : r.managerActions.length
              ? 'adjusted'
              : due > 0
                ? 'open'
                : r.pmsPostings.length
                  ? 'posted'
                  : 'settled',
      };
    }),
  };
}
