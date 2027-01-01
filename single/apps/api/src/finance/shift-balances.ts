import { lastStaffShift } from './order-shift.js';
import { creditWindow } from '../order/shift-credit.js';
import { takesOrders } from '@hotelqr/contracts';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
import { dailyReporting, dutyWindow, offset, startsOn } from '../manager/shift-plan.js';
import { balances } from '../manager/settlement.js';
import { firstOperator } from '../order/order-attribution.js';
import { dateWindow } from '../reports/report-calendar.js';
import { timedBill, orderClock, dueOnBill } from './bill-balance.js';

type Tx = Prisma.TransactionClient;
const finance = ['group_admin', 'property_admin', 'accountant', 'director', 'manager'];
export async function balanceScope(tx: Tx, p: string, a: Actor) {
  const current = await tx.user.findFirstOrThrow({
    where: { id: a.id, status: 'active' },
    select: { jobTitle: true, roleAssignments: { where: { propertyId: p } } },
  });
  const roles = current.roleAssignments.filter((r) =>
    a.roles.some(
      (g) => g.propertyId === p && g.role === r.role && (g.outletId ?? null) === r.outletId,
    ),
  );
  if (!roles.length || a.lockedStation) throw new ForbiddenException();
  const supervisor = /\bsupervisor\b/i.test(current.jobTitle ?? '');
  const sites = await tx.outlet.findMany({
    where: { propertyId: p },
    select: { id: true, nameI18n: true },
  });
  const permits = (site: string, mode: 'self' | 'team' | 'verify') =>
    roles.some(
      (r) =>
        (!r.outletId || r.outletId === site) &&
        (mode === 'self'
          ? takesOrders({ roles: current.roleAssignments, grants: a.grants, supervisor }, p, site)
          : finance.includes(r.role) && (mode === 'team' || r.role !== 'manager' || !supervisor)),
    );
  return { sites, permits };
}

type Portion = { staff: string | null; outlet: string; due: number; net: number };
type Bill = {
  id: string;
  propertyId: string;
  outletId: string;
  placedAt: Date;
  attribution: { staffId: string } | null;
  events: { actorId: string | null }[];
  createdByStaff: string | null;
};
const original = (o: Bill) => o.attribution?.staffId ?? o.events[0]?.actorId ?? o.createdByStaff;
// A split awaiting assignment still follows the original shift for collection control.
function shiftOwner(order: Bill, part: Portion): Portion {
  return part.staff ? part : { ...part, staff: original(order), outlet: order.outletId };
}
const responsibility = { attribution: { select: { staffId: true } }, events: firstOperator };

// Snapshot each order against the shift it belongs to, never the collector's new shift.
// A later extension changes the end of that same shift. A new check-in cannot reopen it.
async function deadlines(tx: Tx, p: string, zone: string) {
  const shifts = await tx.staffShift.findMany({
    where: { propertyId: p, status: { not: 'cancelled' } },
    select: { userId: true, outletId: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: 'desc' },
  });
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });
  const plans = new Map<string, ReturnType<typeof dailyReporting>>();
  return async (part: Portion, when: Date) => {
    const actual = shifts.find(
      (s) =>
        s.userId === part.staff &&
        (!s.outletId || s.outletId === part.outlet) &&
        s.startsAt <= when &&
        when < s.endsAt,
    );
    if (actual) return actual.endsAt;
    if (!part.staff) return null;
    const day = local.format(when);
    const key = part.staff + day;
    let cached = plans.get(key);
    if (!cached) {
      cached = dailyReporting(tx, p, part.staff, day);
      plans.set(key, cached);
    }
    const plan = await cached;
    if (plan) {
      for (let n = 0; n <= 3; n++) {
        const date = offset(day, -n);
        if (plan.anchor && !startsOn(date, plan.anchor, plan)) continue;
        const w = dutyWindow(date, plan, zone);
        if (w.startsAt <= when && when < w.endsAt) return w.endsAt;
      }
    }
    return dateWindow(day, day, zone).end;
  };
}

// An ended shift does not require a second approver for a hotel-wide Super Admin.
// Recheck membership in this transaction so stale or outlet-only sessions cannot override it.
export async function allowLateCollection(
  tx: Tx,
  actor: Actor,
  propertyId: string,
  orderId: string,
  reason: 'ended_shift' | 'closed_day',
) {
  if (
    actor.lockedStation ||
    !actor.roles.some((r) => r.role === 'group_admin' && r.propertyId === propertyId && !r.outletId)
  )
    return false;
  const current = await tx.user.findFirst({
    where: {
      id: actor.id,
      status: 'active',
      roleAssignments: { some: { propertyId, role: 'group_admin', outletId: null } },
    },
    select: { id: true },
  });
  if (!current) return false;
  await tx.auditLog.create({
    data: {
      propertyId,
      actorId: actor.id,
      actorType: 'staff',
      targetType: 'order',
      targetId: orderId,
      action: 'staff.super_admin.late_collection',
      after: { reason },
    },
  });
  return true;
}
export async function assertCollectionWindow(tx: Tx, id: string, actor: Actor) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id },
    include: { ...responsibility, property: { select: { timeZone: true } } },
  });
  const shares = await balances(tx, [id]);
  const parts: Portion[] = shares.length
    ? shares
        .filter((s) => s.due > 0)
        .map((s) => ({ staff: s.staff_id, outlet: s.destination, due: s.due, net: s.net }))
    : [{ staff: original(order), outlet: order.outletId, due: 1, net: 0 }];
  const [override] = await tx.$queryRaw<
    { ends: Date }[]
  >`select ends from order_shift_credit where order_id=${id} and property_id=${order.propertyId}`;
  const deadline = await deadlines(tx, order.propertyId, order.property.timeZone);
  for (const part of parts) {
    const end = override?.ends ?? (await deadline(shiftOwner(order, part), order.placedAt));
    if (end && +end <= Date.now()) {
      if (await allowLateCollection(tx, actor, order.propertyId, id, 'ended_shift')) return true;
      throw new ForbiddenException(
        'This order belongs to an ended shift. Ask Accounts or a manager to use Verify late payments.',
      );
    }
  }
  return false;
}
export type View = 'mine' | 'verify' | 'due' | 'sales';
export async function balanceRows(
  tx: Tx,
  p: string,
  a: Actor,
  view: View,
  site?: string,
  dates?: { from: string; to: string; fromTime?: string; untilTime?: string } | 'last_shift',
  id?: string,
) {
  const { sites, permits } = await balanceScope(tx, p, a);
  const hotel = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true, baseCurrency: true },
  });
  const zone = hotel.timeZone,
    currency = hotel.baseCurrency,
    now = new Date();
  const scope = view === 'mine' ? 'self' : view === 'verify' ? 'verify' : 'team';
  const visible = sites.filter((s) => (!site || site === s.id) && permits(s.id, scope));
  if (!visible.length) throw new ForbiddenException();
  const duty =
    dates === 'last_shift'
      ? await lastStaffShift(
          tx,
          p,
          a.id,
          visible.map((s) => s.id),
        )
      : null;
  if (dates === 'last_shift' && !duty)
    throw new ConflictException('No completed shift was found for this selection.');
  const ids = duty?.outletId ? [duty.outletId] : visible.map((s) => s.id);
  const window = duty
    ? { start: duty.startsAt, end: duty.endsAt }
    : dates && dates !== 'last_shift'
      ? dateWindow(dates.from, dates.to, zone, dates)
      : undefined;
  const splitIds = await tx.$queryRaw<
    { id: string }[]
  >`select distinct s.order_id id from split_sales s join active_orders o on o.id=s.order_id
 where o."propertyId"=${p} and s.destination=any(${ids}::text[]) and (${id ?? null}::text is null or o.id=${id ?? null})
 and (${window?.start ?? null}::timestamp is null or o."placedAt">=${window?.start ?? null}) and (${window?.end ?? null}::timestamp is null or o."placedAt"<${window?.end ?? null})`;
  const orders = await tx.order.findMany({
    where: {
      propertyId: p,
      id,
      retiredBatchId: null,
      currency,
      isSynthetic: false,
      paymentMethod: { not: 'owner_internal' },
      status: { notIn: ['cart_pending', 'voided', 'cancelled', 'expired', 'refunded'] },
      OR: [{ outletId: { in: ids } }, { id: { in: splitIds.map((s) => s.id) } }],
      ...(window && { AND: await creditWindow(tx, p, window.start, window.end, duty?.id) }),
    },
    select: {
      id: true,
      propertyId: true,
      outletId: true,
      placedAt: true,
      number: true,
      createdByStaff: true,
      status: true,
      diningCheckId: true,
      paymentMethod: true,
      financialRevision: true,
      totalMinor: true,
      trackCashCollection: true,
      currency: true,
      ...timedBill,
      ...responsibility,
    },
    orderBy: { placedAt: 'asc' },
  });
  const parts = new Map<string, Portion[]>();
  const hasSplit = await tx.$queryRaw<
    { id: string }[]
  >`select distinct order_id id from split_sales where order_id=any(${orders.map((o) => o.id)}::text[])`;
  for (const s of await balances(
    tx,
    hasSplit.map((r) => r.id),
  )) {
    const rows = parts.get(s.order_id) ?? [];
    if (!s.voided) rows.push({ staff: s.staff_id, outlet: s.destination, due: s.due, net: s.net });
    parts.set(s.order_id, rows);
  }
  const overrides = new Map(
    (
      await tx.$queryRaw<
        { order_id: string; ends: Date }[]
      >`select order_id,ends from order_shift_credit where property_id=${p}`
    ).map((r) => [r.order_id, r.ends]),
  );
  const deadline = await deadlines(tx, p, zone);
  const lines = [];
  const staffIds = new Set<string>();
  const names = new Map(sites.map((s) => [s.id, (s.nameI18n as { en?: string }).en ?? 'Outlet']));
  const tills =
    view === 'verify'
      ? await tx.tillShift.findMany({
          where: { closedAt: null, businessDay: { outletId: { in: ids }, status: 'open' } },
          select: { id: true, registerName: true, businessDay: { select: { outletId: true } } },
        })
      : [];
  for (const order of orders) {
    const remaining = dueOnBill(order);
    if (!remaining && view !== 'sales') continue;
    const portions = parts.get(order.id) ?? [
      {
        staff: original(order),
        outlet: order.outletId,
        due: remaining,
        net: Math.max(
          0,
          order.totalMinor - order.managerActions.reduce((n, x) => n + x.amountMinor, 0),
        ),
      },
    ];
    const timed = await Promise.all(
      portions.map(async (part) => ({
        ...part,
        end: overrides.get(order.id) ?? (await deadline(shiftOwner(order, part), order.placedAt)),
      })),
    );
    const expired = timed.find((x) => x.due > 0 && x.end && x.end <= now);
    if (view === 'verify' && !expired) continue;
    const full =
      permits(order.outletId, 'verify') && timed.every((t) => permits(t.outlet, 'verify'));
    for (const part of timed) {
      if (
        !ids.includes(part.outlet) ||
        (view === 'mine' && part.staff !== a.id) ||
        (view !== 'sales' && part.due <= 0)
      )
        continue;
      if (part.staff) staffIds.add(part.staff);
      const manual = ['manual_transfer', 'manual_pos'].includes(order.paymentMethod);
      const cash = order.paymentMethod === 'cash_on_delivery' && order.trackCashCollection;
      const reason = !full
        ? 'Requires access to every outlet on the bill'
        : order.diningCheckId
          ? 'Shared check requires separate reconciliation'
          : !manual && !cash
            ? 'Reconcile through the original payment provider'
            : cash && !tills.some((t) => t.businessDay.outletId === order.outletId)
              ? 'Open a till for this outlet first'
              : '';
      lines.push({
        id: order.id,
        number: order.number,
        revision: order.financialRevision,
        placed: order.placedAt,
        ...orderClock(order),
        method: order.paymentMethod,
        staff: part.staff,
        site: part.outlet,
        outlet: names.get(part.outlet),
        end: part.end,
        locked: !!expired,
        due: part.due,
        sales: part.net,
        ...(view === 'verify' && {
          source: order.outletId,
          remaining: full ? remaining : undefined,
          reason,
        }),
      });
    }
  }
  const users = await tx.user.findMany({
    where: { id: { in: [...staffIds] } },
    select: { id: true, name: true },
  });
  const staff = new Map(users.map((x) => [x.id, x.name]));
  const rows = lines.map((t) => ({
    ...t,
    name: t.staff ? (staff.get(t.staff) ?? 'Former staff') : 'Unassigned',
  }));
  const byStaff = new Map<
    string,
    { staff: string; name: string; orders: Set<string>; due: number; sales: number; locked: number }
  >();
  for (const t of rows) {
    const key = t.staff ?? '';
    const item = byStaff.get(key) ?? {
      staff: key,
      name: t.name,
      orders: new Set<string>(),
      due: 0,
      sales: 0,
      locked: 0,
    };
    item.orders.add(t.id);
    item.sales += t.sales;
    item.due += t.due;
    if (t.locked) item.locked += t.due;
    byStaff.set(key, item);
  }
  const ranking = [...byStaff.values()]
    .map((t) => ({ ...t, orders: t.orders.size }))
    .sort(
      (a, b) =>
        (view === 'sales' ? b.sales - a.sales : b.due - a.due) || a.name.localeCompare(b.name),
    );
  return {
    rows,
    ranking,
    zone,
    currency,
    now,
    tills: tills.map((t) => ({ id: t.id, name: t.registerName, outlet: t.businessDay.outletId })),
    sites: visible.map((s) => ({ id: s.id, name: names.get(s.id) })),
  };
}
export function ensureUnchanged(
  row:
    | { remaining?: number; reason?: string; revision: number; method: string; locked: boolean }
    | undefined,
  input: { amount: number; revision: number; method: string },
) {
  if (
    !row?.locked ||
    row.reason ||
    row.remaining !== input.amount ||
    row.revision !== input.revision ||
    row.method !== input.method
  )
    throw new ConflictException(
      'The balance, scope or shift changed. Refresh and verify the bill again.',
    );
}
