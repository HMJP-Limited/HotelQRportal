import { timedBill, orderClock } from '../finance/bill-balance.js';
import { financials } from '../finance/order-financials.js';
import { voidAllocations } from './void-lines.js';
import { cashierAccess, takesOrders } from '@hotelqr/contracts';
import { chooseStaff, workflow, type Workflow } from './split-workflow.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { billPayments, billLocation, billDestination, dueOnBill } from '../finance/bill-balance.js';
import { recipients } from '../order/order-attribution.js';

type Tx = Prisma.TransactionClient;
export const settlementPolicy = z.strictObject({
  enabled: z.boolean().default(true),
  crossOutlet: z.boolean().default(true),
  portions: z.boolean().default(true),
  partial: z.boolean().default(true),
  autoAssign: z.boolean().default(true),
  claimOnAccept: z.boolean().default(true),
});
export async function policy(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    { config: unknown }[]
  >`select settings->'settlement' as config from pos_options where property_id=${p} and area='routing'`;
  return settlementPolicy.parse(row?.config ?? {});
}
type Sale = {
  id: string;
  order_id: string;
  destination: string;
  staff_id: string | null;
  section: string;
  line_ids: string[];
  service_rule: Workflow['service'];
  version: number;
  orderedBy?: string | null;
  name: string | null;
  outlet: string;
};
export function allowed(
  a: StaffUserData,
  p: string,
  o: string,
  action: 'manage' | 'collect' | 'claim' | 'read',
) {
  if (a.lockedStation) return false;
  if (action === 'claim') return takesOrders(a, p, o);
  if (
    (action === 'collect' || action === 'read') &&
    a.grants?.some(
      (g) =>
        g.propertyId === p &&
        (!g.outletId || g.outletId === o) &&
        g.tasks.includes('split.collect'),
    )
  )
    return true;
  return (
    a.roles.some(
      (r) =>
        r.propertyId === p &&
        (!r.outletId || r.outletId === o) &&
        (action === 'collect'
          ? cashierAccess(r)
          : ['manager', 'property_admin', 'group_admin'].includes(r.role) ||
            (action !== 'manage' &&
              (['waiter', 'front_desk', 'cashier'].includes(r.role) ||
                (action === 'read' && r.role === 'accountant')))),
    ) ||
    (action === 'read' &&
      !!a.grants?.some(
        (g) =>
          g.propertyId === p &&
          (!g.outletId || g.outletId === o) &&
          g.tasks.includes('orders.take'),
      ))
  );
}
export async function registerSales(tx: Tx, id: string, entry?: string, legacy = false) {
  const o = await tx.order.findUniqueOrThrow({
    where: { id },
    include: {
      attribution: true,
      events: { where: { revision: 1, actorType: 'staff' }, take: 1 },
      items: { select: { id: true } },
    },
  });
  const p = o.propertyId;
  const tickets = await tx.$queryRaw<
    { section: string; destination: string; lines: { id: string }[] }[]
  >`select * from prep_tickets where order_id=${id} and stage<>'cancelled'`;
  const config = await policy(tx, p);
  const existing = await tx.$queryRaw<Sale[]>`select * from split_sales where order_id=${id}`;
  if (!existing.length && !config.enabled) return;
  const groups = tickets.some((t) => t.destination !== o.outletId) ? tickets : [];
  const w = await workflow(tx, p);
  const serviceRule = existing[0]?.service_rule ?? w.service;
  const extra = o.items.filter((i) => !groups.some((t) => t.lines.some((l) => l.id === i.id)));
  if (
    groups.length &&
    (extra.length ||
      (serviceRule === 'source' &&
        o.serviceChargeMinor > 0 &&
        !groups.some((t) => t.destination === o.outletId)))
  )
    groups.push({ section: 'services', destination: o.outletId, lines: extra });
  for (const prior of existing)
    if (!groups.some((t) => t.section === prior.section))
      await tx.$executeRaw`delete from split_sales where id=${prior.id}`;
  for (const t of groups) {
    const dest = t.destination;
    const prior = existing.find((s) => s.section === t.section);
    let staff = prior?.staff_id ?? null;
    if (!prior) {
      if (dest === o.outletId)
        staff = o.attribution?.staffId ?? entry ?? o.events[0]?.actorId ?? null;
      else if (config.autoAssign && !legacy) staff = await chooseStaff(tx, p, dest, w);
    }
    const lines = t.lines.map((l) => l.id);
    const saleId = prior?.id ?? randomUUID();
    await tx.$executeRaw`insert into split_sales(id,order_id,destination,staff_id,section,line_ids,service_rule) values(${saleId},${id},${dest},${staff},${t.section},${lines}::text[],${serviceRule}) on conflict(order_id,section) do update set line_ids=excluded.line_ids,version=split_sales.version+1`;
    if (!prior)
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'system',
          action: 'split.open',
          targetType: 'split_sale',
          targetId: saleId,
          after: {
            order: id,
            staff,
            dest,
            section: t.section,
            legacy,
            serviceRule,
            strategy: w.outlets.find((r) => r.outlet === dest)?.strategy ?? 'hybrid',
          },
        },
      });
  }
}

// Hamilton allocation in integer minor units. Ties always follow section order.
export function divide(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (!sum) return weights.map((_, i) => (i ? 0 : total));
  const nums = weights.map((w) => BigInt(w) * BigInt(total));
  const result = nums.map((n) => Number(n / sum));
  const rank = nums
    .map((n, i) => ({ i, r: n % sum }))
    .sort((a, b) => Number(b.r - a.r) || a.i - b.i);
  for (let left = total - result.reduce((a, b) => a + b, 0); left > 0; left--) {
    const i = rank[left - 1]!.i;
    result[i] = result[i]! + 1;
  }
  return result;
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export async function balances(
  tx: Tx,
  ids: string[],
  purpose: 'report' | 'assign-void' = 'report',
) {
  if (!ids.length) return [];
  const sales = await tx.$queryRaw<
    Sale[]
  >`select s.*,u.name,(select creator.name from order_events ev join users creator on creator.id=ev."actorId"
      where ev."orderId"=s.order_id and ev.revision=1 and ev."actorType"='staff' and ev."fromStatus" is null) as "orderedBy",d."nameI18n"->>'en' as outlet from split_sales s left join users u on u.id=s.staff_id join outlets d on d.id=s.destination where s.order_id=any(${ids}::text[]) order by s.order_id,case s.section when 'food' then 1 when 'drinks' then 2 else 3 end`;
  if (!sales.length) return [];
  const allocated = await voidAllocations(
    tx,
    sales.map((s) => s.order_id),
  );
  const receipts = await tx.$queryRaw<
    { payment_id: string; collector: string; allocations: Record<string, number> }[]
  >`select * from split_receipts where order_id=any(${ids}::text[])`;
  const orders = await tx.order.findMany({
    where: { id: { in: [...new Set(sales.map((s) => s.order_id))] } },
    include: {
      ...timedBill,
      ...billLocation,
      managerActions: {
        ...billPayments.managerActions,
        select: { id: true, action: true, amountMinor: true, idempotencyKey: true },
      },
      payments: { ...billPayments.payments, select: { ...timedBill.payments.select, id: true } },
      items: {
        select: {
          id: true,
          status: true,
          linePriceMinor: true,
          menuItemSnapshot: true,
          quantity: true,
        },
      },
      outlet: { select: { nameI18n: true } },
    },
    orderBy: { placedAt: 'desc' },
  });
  const historical = await financials(
    tx,
    purpose === 'assign-void'
      ? []
      : orders.filter((o) =>
          o.managerActions.some(
            (a) =>
              ['void', 'partial_void'].includes(a.action) &&
              !a.idempotencyKey.startsWith('split-void:') &&
              !allocated(o.id).some((record) => record.action_id === a.id),
          ),
        ),
  );
  return orders.flatMap((o) => {
    const parts = sales.filter((s) => s.order_id === o.id);
    const items = parts.map((s) => o.items.filter((i) => s.line_ids.includes(i.id)));
    const records = allocated(o.id);
    const voids = records.flatMap((r) => r.lines);
    // Use the original weights even when a multi-unit line has been reduced.
    const weights = items.map((g) =>
      sum(g.map((i) => voids.find((l) => l.id === i.id)?.original ?? i.linePriceMinor)),
    );
    const sub = divide(o.subtotalMinor, weights),
      tax = divide(o.taxMinor, weights),
      tip = divide(o.tipMinor ?? 0, weights);
    const rule = parts[0]!.service_rule;
    const serviceIndex =
      rule === 'source'
        ? Math.max(
            0,
            parts.findIndex((s) => s.destination === o.outletId),
          )
        : 0;
    const service =
      rule === 'proportional'
        ? divide(o.serviceChargeMinor, weights)
        : parts.map((_, i) => (i === serviceIndex ? o.serviceChargeMinor : 0));
    const base = divide(
      Math.max(0, o.totalMinor - o.serviceChargeMinor - (o.tipMinor ?? 0)),
      weights,
    );
    const gross = base.map((v, i) => v + service[i]! + tip[i]!);
    const inactive = ['voided', 'expired', 'cancelled', 'cart_pending'].includes(o.status);
    // A void of a named portion is never redistributed across sibling outlets.
    const reduction = (i: number, key: 'amount' | 'tax' | 'service' | 'tip' | 'sub') =>
      sum(voids.filter((l) => l.sale === parts[i]!.id).map((l) => l[key]));
    const targeted = parts.map((s, i) =>
      o.managerActions.some((a) => a.idempotencyKey === 'split-void:' + s.id)
        ? gross[i]!
        : reduction(i, 'amount'),
    );
    const removed = (i: number) => inactive || (targeted[i]! > 0 && targeted[i] === gross[i]);
    const open = gross.map((n, i) => n - targeted[i]!);
    const other = sum(
      o.managerActions
        .filter(
          (a) =>
            !a.idempotencyKey.startsWith('split-void:') &&
            !records.some((r) => r.action_id === a.id),
        )
        .map((a) => a.amountMinor),
    );
    const credit = inactive
      ? gross
      : divide(Math.min(sum(open), other), open).map((n, i) => n + targeted[i]!);
    // Old amount-only voids have no line allocation. Conserve the register's
    // exact component totals across the surviving portions, including odd kobo.
    // After assignment the original line-specific components take precedence.
    const projected = historical.get(o.id);
    const component = (
      key: 'sub' | 'tax' | 'service' | 'tip',
      values: number[],
      target?: number,
    ) => {
      const weights = values.map((v, i) => (removed(i) ? 0 : Math.max(0, v - reduction(i, key))));
      if (inactive || target === undefined || !projected?.unassigned || !sum(weights))
        return weights;
      return divide(target, weights);
    };
    const subtotal = component('sub', sub, projected?.subtotalMinor);
    const vat = component('tax', tax, projected?.taxMinor);
    const charge = component('service', service, projected?.serviceChargeMinor);
    const gratuity = component('tip', tip, projected?.tipMinor);
    const net = gross.map((v, i) => v - credit[i]!);
    const due = inactive || o.paymentMethod === 'owner_internal' ? 0 : dueOnBill(o);
    const paid = net.map(() => 0);
    const sources = parts.map(() => new Map<string, number>());
    function apply(amount: number, allocation: number[], collector: string) {
      const remaining = net.map((n, i) => n - paid[i]!);
      const applied = divide(Math.min(amount, sum(remaining)), allocation).map((v, i) =>
        Math.min(v, remaining[i]!),
      );
      const spill = divide(
        Math.min(amount, sum(remaining)) - sum(applied),
        remaining.map((r, i) => r - applied[i]!),
      );
      applied.forEach((v, i) => {
        const m = sources[i]!,
          n = v + spill[i]!;
        paid[i] = paid[i]! + n;
        if (n) m.set(collector, (m.get(collector) ?? 0) + n);
      });
    }
    const covered = Math.max(0, sum(net) - due);
    for (const pay of o.payments) {
      const receipt = receipts.find((r) => r.payment_id === pay.id);
      if (receipt)
        apply(
          Math.min(covered - sum(paid), pay.amountMinor - (pay.refundedAmountMinor ?? 0)),
          parts.map((s) => receipt.allocations[s.id] ?? 0),
          receipt.collector,
        );
    }
    apply(
      covered - sum(paid),
      net.map((v, i) => v - paid[i]!),
      o.outletId,
    );
    return parts.map((s, i) => ({
      ...s,
      code:
        (o.dailyNumber ?? o.number) + '-' + { food: 'A', drinks: 'B', services: 'C' }[s.section],
      source: o.outletId,
      sourceName: (o.outlet.nameI18n as { en?: string }).en,
      number: o.number,
      placedAt: o.placedAt,
      ...orderClock(o),
      location: billDestination(o),
      currency: o.currency,
      method: o.paymentMethod,
      revision: o.financialRevision,
      status: o.status,
      total: sum(net),
      remaining: due,
      shared: !!o.diningCheckId,
      active: !removed(i) && o.paymentMethod !== 'owner_internal',
      voided: o.status === 'voided' || (targeted[i]! > 0 && targeted[i] === gross[i]),
      itemCredit: targeted[i]!,
      gross: gross[i]!,
      credit: credit[i]!,
      net: net[i]!,
      due: net[i]! - paid[i]!,
      paid: paid[i]!,
      sub: subtotal[i]!,
      tax: vat[i]!,
      service: charge[i]!,
      tip: gratuity[i]!,
      collected: Object.fromEntries(sources[i]!),
      line_ids: removed(i) ? [] : items[i]!.filter((l) => l.status !== 'voided').map((l) => l.id),
      items: removed(i)
        ? []
        : items[i]!.filter((l) => l.status !== 'voided').map((l) => ({
            name: String((l.menuItemSnapshot as { name?: string }).name ?? 'Item'),
            qty: l.quantity,
            amount: l.linePriceMinor,
          })),
    }));
  });
}
export type Share = Awaited<ReturnType<typeof balances>>[number];
// A participant can inspect the guest bill without receiving the other outlet's
// staff IDs, tender references, credit, or authority to operate its portion.
export function billContext(parts: Share[]) {
  const groups = new Map<string, Share[]>();
  for (const part of parts) {
    const list = groups.get(part.order_id) ?? [];
    list.push(part);
    groups.set(part.order_id, list);
  }
  return (id: string) => {
    const group = groups.get(id);
    if (!group?.length) return;
    const first = group[0]!;
    return {
      origin: first.sourceName,
      remaining: first.remaining,
      total: first.total,
      portions: group.map(
        ({ outlet, section, code, items, net, due, voided, service, itemCredit }) => ({
          service,
          itemCredit,
          outlet,
          section,
          code,
          items,
          net,
          due,
          voided,
        }),
      ),
    };
  };
}
export function projection(parts: Share[]) {
  if (!parts.length) return;
  const total = (key: 'gross' | 'due' | 'service' | 'tax' | 'sub' | 'tip' | 'credit') =>
    sum(parts.map((s) => s[key]));
  return {
    outletId: parts[0]!.destination,
    voided: parts.every((s) => s.voided),
    itemCredit: sum(parts.map((s) => s.itemCredit)),
    breakdown: parts
      .filter((s) => !s.voided)
      .map((s) => ({
        outlet: s.outlet,
        staff: s.name,
        staffId: s.staff_id,
        code: s.code,
        net: s.net,
        due: s.due,
      })),
    totalMinor: total('gross'),
    dueMinor: total('due'),
    taxMinor: total('tax'),
    serviceChargeMinor: total('service'),
    subtotalMinor: total('sub'),
    tipMinor: total('tip'),
    credit: total('credit'),
    codes: parts.map((s) => s.code).join(', '),
    lines: new Set(parts.flatMap((s) => s.line_ids)),
  };
}
export async function saleScope(
  tx: Tx,
  p: string,
  sites: string[],
  staff?: string,
  from?: Date,
  to?: Date,
  windows?: { outletId: string; start: Date; end: Date }[],
) {
  const windowFor = windows
    ? Prisma.sql`and exists (
    select from unnest(${windows.map((w) => w.outletId)}::text[],
                       ${windows.map((w) => w.start.toISOString())}::text[]::timestamptz[],
                       ${windows.map((w) => w.end.toISOString())}::text[]::timestamptz[])
      as w(outlet, starts, ends)
    where w.outlet=s.destination and o."placedAt">=w.starts and o."placedAt"<w.ends
  )`
    : Prisma.empty;
  const rows = await tx.$queryRaw<
    { order_id: string; destination: string; mine: boolean }[]
  >`select distinct s.order_id, s.destination, (s.destination=any(${sites}::text[]) and (${staff ?? null}::text is null or s.staff_id=${staff ?? null}) ${windowFor}) as mine from split_sales s join active_orders o on o.id=s.order_id where o."propertyId"=${p} and not o."isSynthetic" and (o."outletId"=any(${sites}::text[]) or s.destination=any(${sites}::text[])) and (${from ?? null}::timestamptz is null or o."placedAt">=${from ?? null}) and (${to ?? null}::timestamptz is null or o."placedAt"<${to ?? null})`;
  const mine = new Set(rows.filter((r) => r.mine).map((r) => r.order_id));
  const portions = new Set(rows.filter((r) => r.mine).map((r) => r.order_id + ':' + r.destination));
  return {
    splitIds: [...new Set(rows.map((r) => r.order_id))],
    includes: (id: string) => mine.has(id),
    where: (original: Prisma.OrderWhereInput, includeOrigin = false): Prisma.OrderWhereInput =>
      rows.length
        ? {
            OR: [
              includeOrigin
                ? original
                : { ...original, id: { notIn: rows.map((r) => r.order_id) } },
              { id: { in: [...mine] }, propertyId: p, isSynthetic: false },
            ],
          }
        : original,
    history: async (ids: string[]) => {
      // Only called with already-authorised My Orders page IDs.
      const splitIds = new Set(rows.map((r) => r.order_id));
      const all = await balances(
        tx,
        ids.filter((id) => splitIds.has(id)),
      );
      const context = billContext(all);
      return (id: string) => {
        const parts = all.filter((s) => s.order_id === id);
        const assigned = parts.filter(
          (s) => portions.has(id + ':' + s.destination) && s.staff_id === staff,
        );
        const share = projection(assigned.length ? assigned : parts);
        return share && { ...share, originOnly: !assigned.length, bill: context(id) };
      };
    },
    load: async (
      ids: string[],
      flow?: { sent: Set<string>; record: (part: Share, incoming: boolean) => void },
    ) => {
      const selected = new Set(ids.filter((id) => mine.has(id)));
      const all = await balances(tx, [...new Set([...selected, ...(flow?.sent ?? [])])]);
      const parts = all.filter((s) => {
        const included =
          selected.has(s.order_id) &&
          portions.has(s.order_id + ':' + s.destination) &&
          (!staff || s.staff_id === staff);
        if (flow && s.source !== s.destination && s.line_ids.length && !s.voided) {
          if (included) flow.record(s, true);
          if (flow.sent.has(s.order_id)) flow.record(s, false);
        }
        return included;
      });
      return (id: string) => projection(parts.filter((s) => s.order_id === id));
    },
  };
}

export const assignInput = z.strictObject({
  version: z.int().positive(),
  staffId: z.uuid().optional(),
  reason: z.string().trim().min(5).max(200).optional(),
});
async function closed(tx: Tx, o: string, date: Date) {
  return tx.businessDay.findFirst({
    where: {
      outletId: o,
      status: { not: 'open' },
      openedAt: { lte: date },
      closedAt: { gte: date },
    },
    select: { id: true },
  });
}
export async function assign(
  tx: Tx,
  p: string,
  a: StaffUserData,
  id: string,
  input: z.infer<typeof assignInput>,
  onAccept = false,
) {
  const [s] = await tx.$queryRaw<
    Sale[]
  >`select s.* from split_sales s join active_orders o on o.id=s.order_id where s.id=${id} and o."propertyId"=${p} for update of o,s`;
  if (!s || !allowed(a, p, s.destination, input.staffId ? 'manage' : 'claim'))
    throw new ForbiddenException();
  const staff = input.staffId ?? a.id;
  if (
    !input.staffId &&
    (await workflow(tx, p)).outlets.some(
      (r) => r.outlet === s.destination && r.strategy === 'manual',
    ) &&
    !allowed(a, p, s.destination, 'manage')
  )
    throw new ForbiddenException('Ask a supervisor to assign this sale.');
  if (
    (!input.staffId && s.staff_id) ||
    s.staff_id === staff ||
    s.version !== input.version ||
    (input.staffId && !input.reason)
  )
    throw new ConflictException('Refresh the sale and check the reason and assignee.');
  const order = await tx.order.findUniqueOrThrow({ where: { id: s.order_id } });
  if (
    ['cancelled', 'expired', 'voided', 'refunded'].includes(order.status) ||
    (await closed(tx, s.destination, order.placedAt)) ||
    (await closed(tx, order.outletId, order.placedAt))
  ) {
    if (onAccept) return;
    throw new ConflictException('This order or business day is closed.');
  }
  if (!(await recipients(tx, p, [s.destination], [], staff)).length)
    throw new ForbiddenException('Active sales access at this outlet is required.');
  await tx.$executeRaw`update split_sales set staff_id=${staff},version=version+1 where id=${id}`;
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: a.id,
      actorType: 'staff',
      action: input.staffId ? 'split.transfer' : 'split.claim',
      targetType: 'split_sale',
      targetId: id,
      reason: input.reason,
      before: { staff: s.staff_id },
      after: { staff, order: s.order_id, onAccept },
    },
  });
  return { assigned: true };
}
export async function acceptSale(
  tx: Tx,
  p: string,
  a: StaffUserData,
  id: string,
  section: string,
  dest: string,
) {
  if (!allowed(a, p, dest, 'claim')) return;
  const [s] = await tx.$queryRaw<
    Sale[]
  >`select * from split_sales where order_id=${id} and section=${section} and staff_id is null`;
  const strategy =
    (await workflow(tx, p)).outlets.find((r) => r.outlet === dest)?.strategy ?? 'hybrid';
  if (
    s &&
    (await policy(tx, p)).claimOnAccept &&
    ['hybrid', 'accept'].includes(strategy) &&
    (await recipients(tx, p, [dest], [], a.id)).length
  )
    await assign(tx, p, a, s.id, { version: s.version }, true);
}
export async function ledger(
  tx: Tx,
  p: string,
  a: StaffUserData,
  day?: string,
  id?: string,
  site?: string,
) {
  const sites = await tx.outlet.findMany({
    where: { propertyId: p },
    select: { id: true, nameI18n: true },
  });
  const visible = sites
    .filter((o) => allowed(a, p, o.id, 'read') && (!site || o.id === site))
    .map((o) => o.id);
  if (!visible.length) return { rows: [], operators: {}, policy: null };
  const config = await policy(tx, p);
  const ids = await tx.$queryRaw<
    { id: string }[]
  >`select distinct o.id,o."placedAt" from split_sales s join active_orders o on o.id=s.order_id join properties p on p.id=o."propertyId"
 where p.id=${p} and not o."isSynthetic" and (o."outletId"=any(${visible}::text[]) or s.destination=any(${visible}::text[]))
 and (${id ?? null}::text is null or o.id=${id ?? null}) and (${day ?? null}::text is null or to_char(o."placedAt" at time zone 'UTC' at time zone p."timeZone",'YYYY-MM-DD')=${day ?? null}) order by o."placedAt" desc`;
  const w = await workflow(tx, p);
  const parts = await balances(
    tx,
    ids.map((r) => r.id),
  );
  const canCorrect =
    !!a.mfaAt &&
    !a.lockedStation &&
    a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'group_admin');
  const payments =
    canCorrect && parts.length
      ? await tx.$queryRaw<
          {
            id: string;
            orderId: string;
            method: string;
            amount: number;
            ref: string;
            at: Date;
            allocations: Record<string, number> | null;
          }[]
        >`
   select t.id,t."orderId",t.method,t."amountMinor" as amount,t."providerTransactionId" as ref,t."capturedAt" as at,r.allocations
   from payments t left join split_receipts r on r.payment_id=t.id where t."orderId"=any(${ids.map((x) => x.id)}::text[]) and t.status='captured' and t.provider='hotel_manual' and coalesce(t."refundedAmountMinor",0)=0 order by t."capturedAt"`
      : [];
  const history =
    canCorrect && parts.length
      ? await tx.$queryRaw<
          {
            id: string;
            orderId: string;
            actor: string;
            reason: string;
            at: Date;
            action: string;
            code: string;
            amount: number;
          }[]
        >`
   select a.id,a."targetId" as "orderId",u.name as actor,a.reason,a."createdAt" as at,a.action,a.after->'voidLines' as lines,a.after->>'code' as code,(a.after->>'amountMinor')::int as amount
   from audit_logs a join users u on u.id=a."actorId" where a."propertyId"=${p} and a."targetType"='order' and a."targetId"=any(${ids.map((x) => x.id)}::text[]) and a.action in ('split.payment.voided','split.portion.voided','order.full_void','order.items_voided','order.void_assigned') order by a."createdAt" desc`
      : [];
  const operators: Record<string, { id: string; name: string }[]> = {};
  const context = billContext(parts);
  const rows = [];
  for (const s of parts) {
    if (!day && !id && (!s.active || (!s.remaining && s.staff_id))) continue;
    const local = visible.includes(s.destination);
    const source = visible.includes(s.source);
    if (!local && !source) continue;
    // Credit belongs to the assignee. The participating outlets still own the bill.
    const activeRoles = (site: string) =>
      a.roles
        .filter((r) => r.propertyId === p && (!r.outletId || r.outletId === site))
        .map((r) => r.role);
    const canServe = (site: string) =>
      activeRoles(site).some((r) =>
        ['manager', 'group_admin', 'property_admin', 'cashier', 'front_desk'].includes(r),
      );
    const operator =
      source && canServe(s.source)
        ? s.source
        : local &&
            config.crossOutlet &&
            a.roles.some(
              (r) =>
                r.propertyId === p &&
                (!r.outletId || r.outletId === s.destination) &&
                cashierAccess(r),
            )
          ? s.destination
          : null;
    const manage = local && allowed(a, p, s.destination, 'manage');
    const collect =
      local &&
      allowed(a, p, s.destination, 'collect') &&
      (config.crossOutlet || s.source === s.destination);
    const origin = source && allowed(a, p, s.source, 'collect');
    if (manage && !operators[s.destination])
      operators[s.destination] = await recipients(tx, p, [s.destination], []);
    rows.push({
      ...s,
      bill: context(s.order_id),
      canCorrect,
      corrections: history.filter((h) => h.orderId === s.order_id),
      tenders: payments
        .filter((t) => t.orderId === s.order_id && (!t.allocations || t.allocations[s.id]))
        .map(({ allocations, ...t }) => ({
          ...t,
          shared: !allocations || allocations[s.id] !== t.amount,
        })),
      operator,
      sourceAccess: source,
      destinationAccess: local,
      canRequest: [s.source, s.destination].some(
        (site) =>
          visible.includes(site) &&
          (allowed(a, p, site, 'claim') || allowed(a, p, site, 'collect')),
      ),
      manage,
      claim:
        local &&
        !s.staff_id &&
        (manage || !w.outlets.some((r) => r.outlet === s.destination && r.strategy === 'manual')) &&
        allowed(a, p, s.destination, 'claim'),
      collectors: !config.enabled
        ? []
        : [...new Set([...(collect ? [s.destination] : []), ...(origin ? [s.source] : [])])],
      collected: Object.entries(s.collected).map(([k, n]) => ({
        name: (sites.find((o) => o.id === k)?.nameI18n as { en: string })?.en,
        amount: n,
      })),
    });
  }
  return { rows, operators, policy: config };
}
export const splitReview = z.strictObject({
  sale: z.uuid(),
  mode: z.enum(['full', 'portion', 'partial']),
  remaining: z.int().positive(),
  due: z.int().nonnegative(),
  revision: z.int().nonnegative(),
  verified: z.literal(true),
});
export async function allocate(
  tx: Tx,
  p: string,
  id: string,
  a: StaffUserData,
  collector: string,
  amount: number,
  review: z.infer<typeof splitReview>,
) {
  const parts = await balances(tx, [id]),
    s = parts.find((v) => v.id === review.sale),
    config = await policy(tx, p);
  if (
    !s ||
    !config.enabled ||
    !allowed(a, p, collector, 'collect') ||
    (collector !== s.source && (!config.crossOutlet || collector !== s.destination))
  )
    throw new ForbiddenException();
  if (
    !s.active ||
    s.shared ||
    review.remaining !== s.remaining ||
    review.due !== s.due ||
    review.revision !== s.revision ||
    amount > s.remaining ||
    (review.mode === 'full'
      ? amount !== s.remaining
      : review.mode === 'portion'
        ? !config.portions || amount !== s.due
        : !config.partial || amount >= s.remaining)
  )
    throw new ConflictException('Refresh the split bill. Check the balance and collection policy.');
  await tx.$queryRaw`select id from business_days where "outletId"=any(${[s.source, collector]}::text[]) and status='open' order by id for update`;
  if (await closed(tx, collector, s.placedAt))
    throw new ConflictException('The collecting business day is closed.');
  const amounts = divide(
    amount,
    parts.map((v) => (review.mode === 'portion' && v.id !== s.id ? 0 : v.due)),
  );
  return Object.fromEntries(parts.map((v, i) => [v.id, amounts[i]!]));
}

export async function adminSales(tx: Tx, p: string) {
  const recent = await tx.$queryRaw<
    { id: string }[]
  >`select o.id from active_orders o where o."propertyId"=${p} and not o."isSynthetic" and exists(select from split_sales s where s.order_id=o.id) order by o."placedAt" desc limit 100`;
  const history = await tx.$queryRaw<
    { id: string; number: string }[]
  >`select o.id,o.number from active_orders o join prep_orders r on r.order_id=o.id where o."propertyId"=${p} and not o."isSynthetic" and o.status in ('placed','accepted','preparing','ready','delivered') and o."paymentMethod" in ('manual_pos','manual_transfer') and o."diningCheckId" is null
 and not exists(select from split_sales s where s.order_id=o.id)
 and not exists(select from payments x where x."orderId"=o.id)
 and exists(select from prep_tickets t where t.order_id=o.id and t.destination<>o."outletId" and t.stage<>'cancelled')
 and not exists(select from business_days d where d."propertyId"=o."propertyId" and d.status<>'open' and d."openedAt"<=o."placedAt" and d."closedAt">=o."placedAt" and (d."outletId"=o."outletId" or exists(select from prep_tickets t where t.order_id=o.id and t.destination=d."outletId")))
 order by o."placedAt" desc limit 50`;
  const parts = await balances(
    tx,
    recent.map((r) => r.id),
  );
  const operators: Record<string, { name: string; id: string }[]> = {};
  for (const s of parts)
    if (!operators[s.destination])
      operators[s.destination] = await recipients(tx, p, [s.destination], []);
  return { history, parts, operators, policy: await policy(tx, p) };
}

export async function adopt(tx: Tx, p: string, ids: string[], actor: string, reason: string) {
  if (!(await policy(tx, p)).enabled) throw new ConflictException('Enable split sales first.');
  await tx.$queryRaw`select id from active_orders where "propertyId"=${p} and id=any(${ids}::text[]) order by id for update`;
  const eligible = (await adminSales(tx, p)).history;
  for (const id of ids) {
    if (!eligible.some((o) => o.id === id))
      throw new ConflictException('Eligibility changed. Refresh before importing.');
    const o = await tx.order.findUniqueOrThrow({ where: { id }, include: billPayments });
    if (dueOnBill(o) !== o.totalMinor || !o.totalMinor)
      throw new ConflictException('Only untouched unpaid bills can be imported.');
    await registerSales(tx, id, undefined, true);
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: actor,
        actorType: 'staff',
        action: 'split.import',
        targetType: 'order',
        targetId: id,
        reason,
      },
    });
  }
}
