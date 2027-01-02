import { lastStaffShift } from './order-shift.js';
import { creditWindow } from '../order/shift-credit.js';
import { movementLabels } from '../reports/stock-entries.js';
import { withClosingStock, stockWindow, type StockPoint } from './stock-window.js';
import { financials } from './order-financials.js';
import { reportingDuty } from '../manager/shift-duty.controller.js';
import { dailyReporting, offset, startsOn } from '../manager/shift-plan.js';
import { saleScope } from '../manager/settlement.js';
import { creditedOrders } from '../order/order-attribution.js';
import { ScopedTask } from '../staff/tasks.js';
import { Temporal } from '@js-temporal/polyfill';
import { registerSnapshot } from '../printer/register.js';
import { summaryBranding, recordDocument } from '../printer/profiles.js';
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient, type BusinessDay, type TillShift } from '@prisma/client';
import { z } from 'zod';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  billLocation,
  billDestination,
  billPayments,
  timedBill,
  orderClock,
  dueOnBill,
} from './bill-balance.js';
import { clock } from './pos-day.js';

type Tx = Prisma.TransactionClient;
const leaders = ['accountant', 'manager', 'property_admin', 'group_admin'];
const roles = [...ASSISTED_ORDER_ROLES, ...leaders];
export const outletSelect = {
  id: true,
  propertyId: true,
  nameI18n: true,
  property: {
    select: {
      name: true,
      timeZone: true,
      baseCurrency: true,
      receiptPrintPaper: true,
      receiptPrintDesign: true,
    },
  },
} satisfies Prisma.OutletSelect;
type Site = Prisma.OutletGetPayload<{ select: typeof outletSelect }>;
function label(o: Site) {
  return String((o.nameI18n as any)?.en ?? Object.values(o.nameI18n ?? {})[0] ?? 'Outlet');
}
function can(actor: StaffUserData, o: Site, allowed: string[], whole = false) {
  return actor.roles.some(
    (r) =>
      allowed.includes(r.role) &&
      r.propertyId === o.propertyId &&
      (!r.outletId || (!whole && r.outletId === o.id)),
  );
}
export function localMidnight(day: string, zone: string) {
  // Find the first instant of the local calendar date, including DST changes.
  const stamp = Date.parse(day);
  let left = stamp - 86400000,
    right = stamp + 86400000;
  while (right - left > 1) {
    const mid = Math.floor((left + right) / 2);
    if (clock(zone, new Date(mid)).date < day) left = mid;
    else right = mid;
  }
  return new Date(right);
}
import { dateWindow } from '../reports/report-calendar.js';
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

// Resolve a hotel wall time independently of the till and server time zones.
// A gap or repeated hour must not silently drop or duplicate receipts.
function instant(day: string, time: string, zone: string) {
  try {
    const instant = Temporal.PlainDateTime.from(day + 'T' + time).toZonedDateTime(zone, {
      disambiguation: 'reject',
    });
    return new Date(instant.epochMilliseconds);
  } catch {
    throw new BadRequestException(
      'The selected time is missing or repeated in hotel time. Choose another boundary.',
    );
  }
}

export function shiftPeriod(day: string, from: string, to: string, zone: string) {
  if (!localTime.safeParse(from).success || !localTime.safeParse(to).success || from === to)
    throw new BadRequestException('Choose different shift times or select Full day.');
  const endDay = to < from ? new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10) : day;
  return { start: instant(day, from, zone), end: instant(endDay, to, zone), timed: true };
}
type Window = {
  breakfastSites?: string[];
  shiftReport?: boolean;
  completionIds?: string[];
  executiveOnly?: boolean;
  withCosts?: boolean;
  historyOutlets?: string[];
  oversight?: boolean;
  timed?: boolean;
  start: Date;
  end: Date;
  operator?: string;
  shift?: TillShift;
  staffShiftId?: string;
  day?: BusinessDay;
  scope: string;
  final?: boolean;
};
// Missing, malformed and cross-currency snapshots cannot support a margin.
export function capturedCost(snapshot: unknown, currency: string): number | null {
  const data = snapshot as { costPriceMinor?: number; costCurrency?: string } | null;
  const unit = data?.costPriceMinor;
  return data?.costCurrency === currency &&
    typeof unit === 'number' &&
    Number.isSafeInteger(unit) &&
    unit >= 0
    ? unit
    : null;
}
export const countsAsItem = (status: string) =>
  !['cancelled', 'voided', 'rejected', 'unavailable'].includes(status);

export async function summary(tx: Tx, sites: Site[], w: Window) {
  const site = sites[0]!,
    p = site.property,
    propertyId = site.propertyId;
  const currency = p.baseCurrency,
    zone = p.timeZone;
  const span = { gte: w.start, lt: w.end };
  const base = {
    propertyId,
    outletId: { in: sites.map((o) => o.id) },
    isSynthetic: false,
    currency,
  };
  const who = w.operator;
  const operator = who
    ? (await tx.user.findUnique({ where: { id: who }, select: { name: true } }))?.name
    : null;
  const sales = await saleScope(tx, propertyId, base.outletId.in, who, w.start, w.end);
  const period = await creditWindow(tx, propertyId, w.start, w.end, w.staffShiftId);
  // Breakfast charges can be booked through Rooms. Extend only the restaurant
  // summary, never the underlying ledger, till close or general outlet access.
  const restaurant = sites.some((s) => /restaurant/i.test(label(s)));
  const otherSites = w.breakfastSites?.filter((id) => !base.outletId.in.includes(id)) ?? [];
  const extra =
    restaurant && !w.executiveOnly && w.breakfastSites && (who || otherSites.length)
      ? await tx.$queryRaw<{ id: string }[]>`select distinct o.id from breakfast_actions a
        join active_orders o on o.id=a."orderId" and o."propertyId"=a."propertyId"
        where a."propertyId"=${propertyId} and not(o."outletId"=any(${base.outletId.in}::text[]))
        and (o."outletId"=any(${otherSites}::text[]) or a."actorId"=${who ?? null}::text)
        and not o."isSynthetic" and o."paymentMethod"<>'owner_internal'
        and o."placedAt">=${w.start} and o."placedAt"<${w.end}
        and not exists(select from prep_tickets t where t.order_id=o.id)`
      : [];
  const reportScope: Prisma.OrderWhereInput = extra.length
    ? {
        propertyId,
        currency,
        isSynthetic: false,
        OR: [{ outletId: base.outletId }, { id: { in: extra.map((r) => r.id) } }],
      }
    : base;
  const credited = who ? creditedOrders(who) : {};
  // Both credit and outlet eligibility can contain OR. Keep them independent
  // of the outer credit-window AND and of the split projection.
  const eligible = extra.length
    ? { OR: [{ AND: [reportScope, credited] }] }
    : { ...base, ...credited };
  const selected = await tx.order.findMany({
    where: {
      ...sales.where(eligible),
      ...(w.executiveOnly && { paymentMethod: 'owner_internal' }),
      currency,
      AND: period,
    },
    orderBy: { placedAt: 'asc' },
    select: {
      ...billLocation,
      attribution: { select: { staffId: true } },
      events: {
        where: { revision: 1, actorType: 'staff', fromStatus: null },
        select: { actorId: true },
      },
      ...timedBill,
      currency: true,
      financialRevision: true,
      id: true,
      outletId: true,
      paymentMethod: true,
      number: true,
      dailyNumber: true,
      placedAt: true,
      status: true,
      totalMinor: true,
      taxMinor: true,
      serviceChargeMinor: true,
      items: {
        select: {
          id: true,
          menuItemSnapshot: true,
          quantity: true,
          linePriceMinor: true,
          status: true,
        },
      },
    },
  });
  // Older executive drafts were materialised with the approval timestamp.
  const requests = await (
    await import('../order/executive-display.js')
  ).executiveLinks(
    tx,
    propertyId,
    selected.map((o) => o.id),
  );
  for (const o of selected) o.placedAt = requests.get(o.id)?.executiveRequestedAt ?? o.placedAt;
  selected.sort((a, b) => +(a.placedAt ?? 0) - +(b.placedAt ?? 0));
  // Sent portions can be completely absent from the sender's credited bills.
  const outbound = sales.splitIds.length
    ? await tx.order.findMany({
        where: {
          ...base,
          ...(who ? creditedOrders(who) : {}),
          AND: period,
          id: { in: sales.splitIds },
          ...(w.executiveOnly && { paymentMethod: 'owner_internal' }),
        },
        select: { id: true },
      })
    : [];
  const candidates = [...new Set([...selected, ...outbound].map((o) => o.id))];
  const flags = candidates.length
    ? await tx.$queryRaw<
        {
          id: string;
          source: string;
          orderedBy: string | null;
          split: boolean;
          serviceDate: string | null;
        }[]
      >`select o.id,origin."nameI18n"->>'en' as source,
    (select creator.name from order_events ev join users creator on creator.id=ev."actorId"
      where ev."orderId"=o.id and ev.revision=1 and ev."actorType"='staff' and ev."fromStatus" is null) as "orderedBy",
    (select to_char(a."serviceDate", 'YYYY-MM-DD') from breakfast_actions a where a."propertyId"=o."propertyId" and a."orderId"=o.id) as "serviceDate",
    exists(select 1 from prep_tickets t where t.order_id=o.id and t.destination<>o."outletId" and t.stage<>'cancelled') as split
    from active_orders o join outlets origin on origin.id=o."outletId" and origin."propertyId"=o."propertyId" where o."propertyId"=${propertyId} and o.id=any(${candidates}::text[])`
    : [];
  const tags = new Map(flags.map((f) => [f.id, f]));
  // Only shift reports use a single breakfast service day. Keep staff, split and
  // time eligibility intact. A range or calendar report can span many breakfasts.
  const breakfastDate =
    w.shiftReport || w.staffShiftId || w.shift || w.scope === 'shift'
      ? clock(zone, w.start).date
      : undefined;
  const belongs = ({ id }: { id: string }) => {
    const day = tags.get(id)?.serviceDate;
    return !breakfastDate || !day || day === breakfastDate;
  };
  // Exclude the entire other-day breakfast sale before totals, items, balances
  // and split projections. Collections still follow the actual payment clock.
  const orders = selected.filter(belongs);
  const sent = outbound.filter(belongs);
  const ids = orders.map((o) => o.id);
  // Keep the legacy display prefix for previously installed tills. New clients
  // use the explicit flag to separate quantities without classifying by name.
  const represented = new Set<string>();
  const movements: { name: string; stock: StockPoint }[] = [];
  const inventory = w.executiveOnly ? undefined : ([] as typeof movements);
  const stock = await stockWindow(
    tx,
    propertyId,
    base.outletId.in,
    orders.map((o) => o.id),
    w.start,
    w.end,
    w.executiveOnly ? undefined : movements,
    inventory,
  );
  const items = new Map<
    string,
    { name: string; qty: number; amount: number; executive: boolean; stock?: StockPoint }
  >();
  const internalIds = orders.filter((o) => o.paymentMethod === 'owner_internal').map((o) => o.id);
  const links = internalIds.length
    ? await tx.$queryRaw<
        { order_id: string; state: string; purpose: string }[]
      >`SELECT order_id,state,snapshot->>'purpose' AS purpose FROM active_owner_orders WHERE property_id=${propertyId} AND order_id=ANY(${internalIds}::text[])`
    : [];
  const byOrder = new Map(links.map((r) => [r.order_id, r]));
  const totals = {
    covered: 0,
    review: 0,
    disputed: 0,
    waste: 0,
    orders: 0,
    cancelled: 0,
    sales: 0,
    vat: 0,
    service: 0,
    credits: 0,
    outstanding: 0,
    cash: 0,
    transfer: 0,
    terminal: 0,
    payroll: 0,
    online: 0,
    room: 0,
    payout: 0,
    refunded: 0,
    net: 0,
  };
  // The register also prorates legacy amount-only voids pending item assignment.
  // Split projections already contain each outlet's share of the net amounts.
  const adjusted = await financials(tx, orders);
  const flows = new Map<
    string,
    {
      incoming: boolean;
      outlet: string;
      orders: Set<string>;
      sales: number;
      executive: number;
      due: number;
    }
  >();
  const inbound = new Map<string, { sales: number; vat: number; service: number }>();
  let incoming = 0,
    incomingVat = 0,
    incomingService = 0,
    breakfast = 0,
    breakfastService = 0;
  const project = await sales.load(ids, {
    sent: new Set(sent.map((o) => o.id)),
    record(part, incoming) {
      const key = incoming ? 'from:' + part.source : 'to:' + part.destination;
      const group = flows.get(key) ?? {
        incoming,
        outlet: (incoming ? part.sourceName : part.outlet) || 'Unknown outlet',
        orders: new Set<string>(),
        sales: 0,
        executive: 0,
        due: 0,
      };
      group.orders.add(part.order_id);
      if (part.method === 'owner_internal') group.executive += part.net;
      else {
        if (incoming) {
          const a = inbound.get(part.order_id) ?? { sales: 0, vat: 0, service: 0 };
          a.sales += part.net;
          a.vat += part.tax;
          a.service += part.service;
          inbound.set(part.order_id, a);
        }
        group.sales += part.net;
        group.due += part.due;
      }
      flows.set(key, group);
    },
  });
  const bills = orders.map((o) => {
    const share = project(o.id);
    const due = share?.dueMinor ?? dueOnBill(o);
    const cancelled = !!share?.voided || ['voided', 'cancelled', 'expired'].includes(o.status);
    const net = adjusted.get(o.id);
    const netTax = share?.taxMinor ?? net?.taxMinor ?? o.taxMinor;
    const internal = o.paymentMethod === 'owner_internal';
    const link = byOrder.get(o.id);
    const state =
      link?.state === 'approved' &&
      ['completed', 'delivered', 'completed_with_comp'].includes(o.status)
        ? 'covered'
        : (link?.state ?? 'review');
    if (
      !cancelled &&
      !internal &&
      ['placed', 'accepted', 'preparing', 'ready', 'delivered', 'out_for_delivery'].includes(
        o.status,
      )
    )
      w.completionIds?.push(o.id);
    let amount = 0;
    if (cancelled) totals.cancelled++;
    else {
      totals.orders++;
      const credit = share?.credit ?? o.managerActions.reduce((s, a) => s + a.amountMinor, 0);
      amount = Math.max(0, (share?.totalMinor ?? o.totalMinor) - credit);
      if (internal) {
        totals[
          state === 'covered' || state === 'disputed' || state === 'waste' ? state : 'review'
        ] += amount;
      } else {
        totals.credits += credit;
        totals.sales += amount;
        totals.vat += netTax;
        totals.service +=
          share?.serviceChargeMinor ?? net?.serviceChargeMinor ?? o.serviceChargeMinor;
        const a = inbound.get(o.id);
        incoming += a?.sales ?? 0;
        incomingVat += a?.vat ?? 0;
        incomingService += a?.service ?? 0;
        if (tags.get(o.id)?.serviceDate) {
          breakfast += amount - (a?.sales ?? 0);
          breakfastService +=
            (share?.serviceChargeMinor ?? net?.serviceChargeMinor ?? o.serviceChargeMinor) -
            (a?.service ?? 0);
        }
        totals.outstanding += due;
      }
      for (const i of o.items) {
        if (share && !share.lines.has(i.id)) continue;
        if (!countsAsItem(i.status)) continue;
        const name =
          (internal ? 'Internal · ' : '') +
          String((i.menuItemSnapshot as { name?: string })?.name || 'Item');
        const point = stock.get(i.id);
        if (point) represented.add(JSON.stringify([point.stockOutlet, point.sku]));
        const key = JSON.stringify([internal, name, point?.stockOutlet, point?.sku]);
        const row = items.get(key) ?? {
          name,
          qty: 0,
          amount: 0,
          executive: internal,
          ...(point ? { stock: point } : {}),
        };
        row.qty += i.quantity;
        row.amount += i.linePriceMinor;
        items.set(key, row);
      }
    }
    return {
      breakfast: !!tags.get(o.id)?.serviceDate,
      split: !!share || !!tags.get(o.id)?.split,
      ...((share || tags.get(o.id)?.split) && {
        splitSource: tags.get(o.id)?.source,
        splitSourceId: o.outletId,
        orderedBy: tags.get(o.id)?.orderedBy,
        ...(w.oversight && { orderedById: o.events[0]?.actorId }),
      }),
      ...(w.oversight && {
        counted: !cancelled,
        financialRevision: o.financialRevision,
        currency: o.currency,
        originId: o.outletId,
        originName: tags.get(o.id)?.source,
        ...(w.historyOutlets && { canViewChanges: w.historyOutlets.includes(o.outletId) }),
        ref: base.outletId.in.includes(o.outletId) ? o.id : null,
        printOutletId: base.outletId.in.includes(o.outletId) ? o.outletId : null,
        parts: share?.breakdown,
        staff: share ? null : (o.attribution?.staffId ?? o.events[0]?.actorId),
        vat: cancelled || internal ? 0 : netTax,
        credit: share?.credit ?? o.managerActions.reduce((n, a) => n + a.amountMinor, 0),
        lines: o.items
          .filter((i) => !share || share.lines.has(i.id))
          .map((i) => ({
            ...(w.withCosts && { unitCost: capturedCost(i.menuItemSnapshot, currency) }),
            product: String((i.menuItemSnapshot as { name?: string })?.name || 'Item'),
            promotion: String(
              (i.menuItemSnapshot as { promotionName?: string })?.promotionName || '',
            ),
            qty: i.quantity,
            amount: i.linePriceMinor,
            status: i.status,
          })),
      }),
      due: cancelled || internal ? 0 : due,
      destination: billDestination(o),
      method: o.paymentMethod,
      number: o.number,
      dailyNumber: share?.codes ?? o.dailyNumber,
      at: o.placedAt,
      ...orderClock(o),
      outlet: label(sites.find((s) => s.id === (share?.outletId ?? o.outletId)) ?? site),
      status: share?.voided
        ? 'voided'
        : internal
          ? 'Internal · ' + (cancelled ? o.status : state) + ' · ' + (link?.purpose ?? '')
          : o.status,
      amount,
    };
  });
  // Requests never dispatched have no order number or sale. Keep their audit trail out of receipts.
  const unplaced = await tx.$queryRaw<
    { id: string; state: string; amount: number; created: Date; title: string; purpose: string }[]
  >`SELECT id, state,amount,created,snapshot->>'outlet' AS title,snapshot->>'purpose' AS purpose FROM active_owner_orders WHERE property_id=${propertyId} AND outlet_id=ANY(${base.outletId.in}::text[]) AND order_id IS NULL AND created>=${w.start} AND created<${w.end} ${who ? Prisma.sql`AND creator=${who}` : Prisma.empty}`;
  for (const r of unplaced) {
    if (['requested', 'correction'].includes(r.state)) totals.review += r.amount;
    bills.push({
      breakfast: false,
      split: false,
      due: 0,
      destination: '',
      method: 'owner_internal',
      dailyNumber: null,
      number: 'Request ' + r.id.slice(-8),
      outlet: r.title,
      at: r.created,
      paidAt: null,
      postedAt: null,
      clockState: 'Executive',
      status: 'Internal · ' + r.state + ' · ' + r.purpose,
      amount: r.amount,
    });
  }
  bills.sort((a, b) => +a.at - +b.at);
  const commercial = { ...reportScope, paymentMethod: { not: 'owner_internal' } };
  const cashScope = w.shift
    ? { shiftId: w.shift.id }
    : w.day
      ? { shift: { businessDayId: w.day.id } }
      : null;
  const order = { select: { number: true, dailyNumber: true, outletId: true, id: true } };
  const receipts: {
    collector?: string;
    correctionOutlet?: string;
    number: string;
    dailyNumber: string | null;
    at: Date;
    method: string;
    amount: number;
  }[] = [];
  if (!w.executiveOnly) {
    for (const c of await tx.cashCollection.findMany({
      where: {
        order: commercial,
        ...(cashScope ?? { collectedAt: span }),
        ...(who ? { collectorId: who } : {}),
      },
      select: { order, collectorId: true, amountMinor: true, collectedAt: true },
    })) {
      totals.cash += c.amountMinor;
      receipts.push({
        number: c.order.number,
        dailyNumber: c.order.dailyNumber,
        at: c.collectedAt,
        method: 'Cash',
        ...(w.oversight && { collector: c.collectorId }),
        amount: c.amountMinor,
      });
    }
    for (const c of await tx.cashPayout.findMany({
      where: {
        order: commercial,
        ...(cashScope ?? { createdAt: span }),
        ...(who ? { paidBy: who } : {}),
      },
      select: { order, paidBy: true, amountMinor: true, createdAt: true },
    })) {
      totals.payout += c.amountMinor;
      receipts.push({
        number: c.order.number,
        dailyNumber: c.order.dailyNumber,
        at: c.createdAt,
        method: 'Payout',
        ...(w.oversight && { collector: c.paidBy }),
        amount: -c.amountMinor,
      });
    }
    // Offline receipts can sync much later. Select by payment time and obtain
    // the original cashier from the confirmation, independent of later edits.
    const cross = await tx.$queryRaw<
      { payment_id: string; collector: string }[]
    >`select r.payment_id,r.collector from split_receipts r join active_orders o on r.order_id=o.id join payments p on p.id=r.payment_id where o."propertyId"=${propertyId} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and p."paidAt">=${w.start} and p."paidAt"<${w.end}`;
    const payments = await tx.payment.findMany({
      where: {
        AND: [
          {
            OR: [
              { order: commercial, id: { notIn: cross.map((r) => r.payment_id) } },
              {
                id: {
                  in: cross
                    .filter((r) => base.outletId.in.includes(r.collector))
                    .map((r) => r.payment_id),
                },
              },
            ],
          },
        ],
        currency,
        status: billPayments.payments.where.status,
        ...(who ? { provider: 'hotel_manual' } : {}),
        OR: [
          { provider: 'hotel_manual', paidAt: span },
          { provider: 'hotel_manual', paidAt: null, capturedAt: span },
          { provider: { not: 'hotel_manual' }, capturedAt: span },
        ],
      },
      select: {
        id: true,
        provider: true,
        method: true,
        order,
        paidAt: true,
        capturedAt: true,
        amountMinor: true,
        refundedAmountMinor: true,
        status: true,
      },
    });
    const confirmed = payments.length
      ? await tx.auditLog.findMany({
          where: {
            propertyId,
            action: 'manual.payment.confirmed',
            targetType: 'order',
            targetId: {
              in: payments.filter((c) => c.provider === 'hotel_manual').map((c) => c.order.id),
            },
            ...(who ? { actorId: who } : {}),
          },
          select: { after: true },
        })
      : [];
    const confirmations = new Map(
      confirmed.map((row) => {
        const a = row.after as {
          paymentId?: string;
          verifiedBy?: string;
          offlineShift?: string;
        } | null;
        return [a?.paymentId, a] as const;
      }),
    );

    for (const c of payments) {
      const at = (c.provider === 'hotel_manual' ? c.paidAt : null) ?? c.capturedAt!;
      if (who && !confirmations.has(c.id)) continue;
      const method =
        c.method === 'salary_deduction'
          ? 'payroll'
          : c.method === 'manual_transfer'
            ? 'transfer'
            : c.method === 'manual_pos'
              ? 'terminal'
              : 'online';
      totals[method] += c.amountMinor;
      totals.refunded += c.refundedAmountMinor ?? 0;
      const proof = confirmations.get(c.id);
      receipts.push({
        ...(w.oversight && { collector: proof?.verifiedBy, refunded: c.refundedAmountMinor }),
        number: c.order.number,
        dailyNumber: c.order.dailyNumber,
        at,
        method,
        amount: c.amountMinor,
        ...(!w.final &&
        proof &&
        !proof.offlineShift &&
        proof.verifiedBy !== 'terminal' &&
        c.provider === 'hotel_manual' &&
        c.status === 'captured' &&
        !c.refundedAmountMinor &&
        method !== 'online' &&
        method !== 'payroll'
          ? { correctionOutlet: c.order.outletId }
          : {}),
      });
      if (c.refundedAmountMinor)
        receipts.push({
          number: c.order.number,
          dailyNumber: c.order.dailyNumber,
          at,
          method: 'Refund on capture',
          amount: -c.refundedAmountMinor,
        });
    }
    if (!who)
      for (const c of await tx.pmsPosting.findMany({
        where: { order: commercial, status: 'posted', updatedAt: span },
        select: { amountMinor: true, order, updatedAt: true },
      })) {
        totals.room += c.amountMinor;
        receipts.push({
          number: c.order.number,
          dailyNumber: c.order.dailyNumber,
          at: c.updatedAt,
          method: 'Room',
          amount: c.amountMinor,
        });
      }
  }
  totals.net =
    totals.cash +
    totals.transfer +
    totals.terminal +
    totals.online -
    totals.payout -
    totals.refunded;
  const showBreakfast = breakfast > 0 || restaurant;
  const shift = w.shift,
    d = w.day;
  const till = shift
    ? {
        name: shift.registerName,
        opening: shift.openingMinor,
        expected: shift.expectedMinor ?? shift.openingMinor + totals.cash - totals.payout,
        counted: shift.countedMinor,
      }
    : d
      ? {
          name: 'Outlet',
          opening: d.openingFloatMinor,
          expected: d.expectedClosingCashMinor,
          counted: d.countedClosingCashMinor,
        }
      : null;
  return {
    kind: w.final ? 'Z' : 'X',
    scope: w.scope,
    ...(w.timed ? { timed: true } : {}),
    property: p.name,
    outlet:
      w.scope === 'mine_all' ? 'All my outlets' : w.scope === 'hotel' ? 'All outlets' : label(site),
    outletId: site.id,
    operator,
    currency,
    zone,
    paper: p.receiptPrintPaper,
    ...(d ? { reportDate: d.businessDate.toISOString().slice(0, 10) } : {}),
    from: w.start,
    to: w.end,
    issued: new Date(),
    totals,
    till,
    daily: {
      incoming,
      incomingVat,
      breakfast,
      showBreakfast,
      ...(showBreakfast && breakfastDate ? { breakfastDate } : {}),
      service: totals.service - incomingService - breakfastService,
    },
    splitFlows: [...flows.values()].map((g) => ({ ...g, orders: g.orders.size })),
    // Keep verification stock separate from item sales, totals and existing exports.
    unsoldItems:
      inventory &&
      withClosingStock(
        inventory
          .filter(({ stock }) => !represented.has(JSON.stringify([stock.stockOutlet, stock.sku])))
          .map((m) => ({ ...m, qty: 0, amount: 0, executive: false })),
      ).sort(
        (a, b) =>
          a.name.localeCompare(b.name) || a.stock.stockOutlet.localeCompare(b.stock.stockOutlet),
      ),
    items: withClosingStock([
      ...items.values(),
      ...movements
        .filter(({ stock }) => !represented.has(JSON.stringify([stock.stockOutlet, stock.sku])))
        .map((m) => ({ ...m, qty: 0, amount: 0, executive: false })),
    ]).sort((a, b) => a.name.localeCompare(b.name)),
    bills,
    receipts: receipts.sort((a, b) => +a.at - +b.at),
  };
}
export async function seal(tx: Tx, day: BusinessDay, shift?: TillShift) {
  const { propertyId, outletId } = day;
  const site = await tx.outlet.findFirstOrThrow({
    where: { id: outletId, propertyId },
    select: outletSelect,
  });
  const record = shift ?? day,
    kind = shift ? 'shift' : 'day',
    id = kind + '-' + record.id;
  const report = await summary(tx, [site], {
    start: record.openedAt,
    end: record.closedAt!,
    operator: shift?.cashierId,
    shift,
    day,
    scope: kind,
    final: true,
  });
  await tx.$executeRaw`INSERT INTO pos_closeouts (id,"propertyId","outletId","cashierId",kind,snapshot) VALUES (${id},${propertyId},${outletId},${shift?.cashierId ?? null},${kind},${JSON.stringify({ ...report, id })}::jsonb)`;
}
// Existing desktop bundles print labels locally. For an items-only print
// send a compact caption in the printable label. Never edit the snapshot,
// the menu name in storage, or sales rows used to calculate totals.
export function compatibleItemPrint(items: Awaited<ReturnType<typeof summary>>['items']) {
  return items.map((item) => {
    const stock = item.stock;
    if (!stock?.entries?.length) return item;
    return {
      ...item,
      name: [item.name, ...movementLabels(stock.entries)].join('  /  '),
      stock: {
        ...stock,
        adjustments: undefined,
        other: undefined,
        transferredIn: undefined,
        transferredOut: undefined,
        damages: undefined,
        returns: undefined,
      },
    };
  });
}

const params = z
  .object({
    site: z.string().uuid(),
    print: z.literal('1').optional(),
    movementDetail: z.literal('1').optional(),
    issue: z.enum(['print', 'pdf', 'xlsx']).optional(),
    variant: z
      .enum(['full', 'main', 'orders', 'payments', 'items', 'unsold', 'pending'])
      .optional(),
    mode: z.enum(['mine', 'mine_all', 'shift', 'outlet', 'hotel', 'archive']).default('mine'),
    lastShift: z.union([z.literal('latest'), z.uuid()]).optional(),
    reporting: z.literal('1').optional(),
    fromTime: z.iso.time({ precision: -1 }).optional(),
    untilTime: z.iso.time({ precision: -1 }).optional(),
    startTime: localTime.optional(),
    endTime: localTime.optional(),
    start: z.string().date().optional(),
    end: z.string().date().optional(),
    id: z.string().max(64).optional(),
  })
  .strict();
@Controller('api/v1/staff/pos-summary')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...roles)
export class SummaryController {
  constructor(private db: PrismaClient) {}
  private async sites(a: StaffUserData) {
    return this.db.outlet.findMany({
      where: {
        OR: a.roles
          .filter((r) => roles.includes(r.role))
          .map((r) => ({ propertyId: r.propertyId, ...(r.outletId ? { id: r.outletId } : {}) })),
      },
      select: outletSelect,
    });
  }
  @Get('options')
  @ScopedTask('waiter', 'summary.read')
  async options(@CurrentUser() a: StaffUserData) {
    const sites = await this.sites(a);
    return Promise.all(
      sites.map(async (o) => {
        const finance = can(a, o, leaders);
        const archive = await this.db.$queryRaw<
          { id: string; kind: string; createdAt: Date }[]
        >`SELECT id,kind,"createdAt" FROM pos_closeouts WHERE "propertyId"=${o.propertyId} AND "outletId"=${o.id} AND (${finance} OR "cashierId"=${a.id}) ORDER BY "createdAt" DESC LIMIT 60`;
        const shift = await this.db.tillShift.findFirst({
          where: { cashierId: a.id, closedAt: null, businessDay: { outletId: o.id } },
          select: { id: true },
        });
        const now = new Date();
        const today = clock(o.property.timeZone, now).date;
        const recent = await reportingDuty(
          this.db,
          o.propertyId,
          a.id,
          o.id,
          undefined,
          o.property.timeZone,
          now,
        );
        const duty =
          recent && clock(o.property.timeZone, recent.endsAt).date >= offset(today, -1)
            ? recent
            : undefined;
        const period = await dailyReporting(this.db, o.propertyId, a.id, today);
        let reportingDay = duty
          ? clock(o.property.timeZone, duty.startsAt).date
          : period
            ? today
            : undefined;
        if (!duty && period?.anchor) {
          for (let n = 0; n <= 3; n++) {
            const day = offset(today, -n);
            const choice = n ? await dailyReporting(this.db, o.propertyId, a.id, day) : period;
            if (
              choice &&
              (!choice.anchor || startsOn(day, choice.anchor, choice)) &&
              (n > 0 || now >= instant(day, choice.from, o.property.timeZone))
            ) {
              reportingDay = day;
              break;
            }
          }
        } else if (
          !duty &&
          period?.endDays &&
          now < instant(today, period.from, o.property.timeZone)
        ) {
          reportingDay = offset(today, -1);
        }
        return {
          ...(reportingDay && { reportingDay }),
          id: o.id,
          propertyId: o.propertyId,
          name: label(o),
          today,
          zone: o.property.timeZone,
          finance,
          hotel: can(a, o, leaders, true),
          archive,
          shift: Boolean(shift),
        };
      }),
    );
  }
  @Get()
  @ScopedTask('waiter', 'summary.read')
  async read(
    @CurrentUser() a: StaffUserData,
    @Query(new ZodValidationPipe(params)) q: z.infer<typeof params>,
  ) {
    const all = await this.sites(a),
      o = all.find((s) => s.id === q.site);
    if (!o) throw new ForbiddenException();
    if (
      (q.fromTime || q.untilTime) &&
      (!q.start ||
        !q.end ||
        q.startTime ||
        q.endTime ||
        q.reporting ||
        q.lastShift ||
        ['shift', 'archive'].includes(q.mode))
    )
      throw new BadRequestException('Select both dates for a time range.');
    if (
      (q.startTime || q.endTime) &&
      (!q.startTime ||
        !q.endTime ||
        !q.start ||
        q.start !== (q.end ?? q.start) ||
        ['shift', 'archive'].includes(q.mode))
    )
      throw new BadRequestException('Select one date and both shift times.');
    if (
      q.reporting &&
      (!['mine', 'mine_all'].includes(q.mode) ||
        !q.start ||
        q.start !== (q.end ?? q.start) ||
        q.startTime ||
        q.endTime)
    )
      throw new BadRequestException('Select one date for your Daily Summary period.');
    if (
      q.lastShift &&
      (!['mine', 'mine_all'].includes(q.mode) ||
        q.reporting ||
        q.start ||
        q.end ||
        q.startTime ||
        q.endTime ||
        q.id ||
        (q.issue && q.lastShift === 'latest'))
    )
      throw new BadRequestException('Preview My Last Shift before printing.');
    if (q.id && q.mode !== 'archive')
      throw new BadRequestException('Choose Final reports for a closeout.');
    const report = await this.authorizedReport(a, q, all, o);
    if (!q.print) return report;
    const branding = await summaryBranding(this.db, o.propertyId);
    await recordDocument(this.db, o.propertyId, a.id, 'summary', o.id, false, 'document.prepared');
    return {
      ...(report as object),
      ...(!q.movementDetail &&
      q.variant === 'items' &&
      (q.issue === 'print' || q.issue === 'pdf') &&
      q.mode !== 'archive'
        ? { items: compatibleItemPrint((report as Awaited<ReturnType<typeof summary>>).items) }
        : {}),
      ...(q.issue ? { printedAt: new Date() } : {}),
      marked: q.issue
        ? await registerSnapshot(
            this.db,
            a.id,
            o.propertyId,
            o.id,
            'summary',
            q.id ??
              [
                q.mode,
                ...(q.lastShift ? [q.lastShift] : []),
                q.start,
                q.end,
                ...(q.reporting ? ['reporting'] : []),
                ...(q.startTime ? [q.startTime, q.endTime] : []),
                ...(q.fromTime || q.untilTime ? [q.fromTime ?? 'start', q.untilTime ?? 'end'] : []),
                ['mine', 'mine_all', 'shift'].includes(q.mode) ? a.id : '',
              ].join('-'),
            {
              ...(report as object),
              issued: undefined,
              variant: q.variant === 'full' ? undefined : q.variant,
              ...(q.mode === 'shift' ? { to: undefined } : {}),
            },
          )
        : false,
      ...branding,
      design: o.property.receiptPrintDesign,
      preparedBy: a.name,
    };
  }
  private async authorizedReport(
    a: StaffUserData,
    q: z.infer<typeof params>,
    all: Site[],
    o: Site,
  ) {
    const finance = can(a, o, leaders),
      scope = q.mode;
    if (scope === 'archive') {
      const [saved] = await this.db.$queryRaw<
        { snapshot: unknown }[]
      >`SELECT snapshot FROM pos_closeouts WHERE "propertyId"=${o.propertyId} AND "outletId"=${o.id} AND id=${q.id ?? ''} AND (${finance} OR "cashierId"=${a.id})`;
      if (!saved) throw new NotFoundException();
      return saved.snapshot;
    }
    if ((scope === 'hotel' && !can(a, o, leaders, true)) || (scope === 'outlet' && !finance))
      throw new ForbiddenException();
    return this.db.$transaction(
      async (tx) => {
        const breakfastSites = all
          .filter(
            (s) => s.propertyId === o.propertyId && (scope !== 'outlet' || can(a, s, leaders)),
          )
          .map((s) => s.id);
        if (q.lastShift) {
          const sites =
            scope === 'mine_all'
              ? [o, ...all.filter((s) => s.propertyId === o.propertyId && s.id !== o.id)]
              : [o];
          const duty = await lastStaffShift(
            tx,
            o.propertyId,
            a.id,
            sites.map((s) => s.id),
          );
          if (!duty)
            throw new BadRequestException('No completed shift was found for this selection.');
          if (q.lastShift !== 'latest' && duty.id !== q.lastShift)
            throw new BadRequestException(
              'Your last shift has changed. Reopen the summary and check the period.',
            );
          const covered = duty.outletId ? sites.filter((s) => s.id === duty.outletId) : sites;
          const report = await summary(tx, covered, {
            breakfastSites,
            start: duty.startsAt,
            end: duty.endsAt,
            timed: true,
            staffShiftId: duty.id,
            operator: a.id,
            scope: covered.length === 1 ? 'mine' : scope,
          });
          return { ...report, outletId: o.id, lastShiftId: duty.id };
        }
        if (scope === 'shift') {
          const shift = await tx.tillShift.findFirst({
            where: { cashierId: a.id, closedAt: null, businessDay: { outletId: o.id } },
            include: { businessDay: true },
          });
          if (!shift) throw new BadRequestException('Open your shift first.');
          return summary(tx, [o], {
            breakfastSites,
            start: shift.openedAt,
            end: new Date(),
            operator: a.id,
            shift,
            day: shift.businessDay,
            scope,
          });
        }
        const zone = o.property.timeZone,
          today = clock(zone).date,
          start = q.start ?? today,
          end = q.end ?? start;
        if (start > end || end > today || Date.parse(end) - Date.parse(start) > 30 * 86400000)
          throw new BadRequestException('Choose up to 31 calendar days ending today or earlier.');
        const tomorrow = new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10);
        const duty =
          q.reporting && (scope === 'mine' || scope === 'mine_all')
            ? await reportingDuty(tx, o.propertyId, a.id, o.id, start, zone, new Date())
            : undefined;
        const reporting =
          q.reporting && !duty ? await dailyReporting(tx, o.propertyId, a.id, start) : undefined;
        if (q.reporting && !reporting && !duty)
          throw new BadRequestException(
            'No reporting period is configured for this date. Choose Full day.',
          );
        const span = duty
          ? { start: duty.startsAt, end: duty.endsAt, timed: true }
          : reporting
            ? {
                start: instant(start, reporting.from, zone),
                end: instant(offset(start, reporting.endDays), reporting.to, zone),
                timed: true,
              }
            : q.startTime && q.endTime
              ? shiftPeriod(start, q.startTime, q.endTime, zone)
              : q.fromTime || q.untilTime
                ? { ...dateWindow(start, end, zone, q), timed: true }
                : { start: localMidnight(start, zone), end: localMidnight(tomorrow, zone) };
        if ((reporting || q.startTime) && +span.start > Date.now())
          throw new BadRequestException('This shift has not started yet.');
        return summary(
          tx,
          scope === 'hotel' || scope === 'mine_all'
            ? [o, ...all.filter((s) => s.propertyId === o.propertyId && s.id !== o.id)]
            : [o],
          {
            ...span,
            breakfastSites,
            staffShiftId: duty?.id,
            shiftReport: !!(q.reporting || q.startTime),
            operator: scope === 'mine' || scope === 'mine_all' ? a.id : undefined,
            scope,
          },
        );
      },
      { isolationLevel: 'RepeatableRead', timeout: 20000 },
    );
  }
}
