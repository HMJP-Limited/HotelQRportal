import { orderShifts } from '../finance/order-shift.js';
import { localToday, dateWindow } from '../reports/report-calendar.js';
import { kitchenValues, sumValues } from '../staff/kitchen-values.js';
import { timedBill, orderClock } from '../finance/bill-balance.js';
import { printRule } from '@hotelqr/contracts';
import { outletRules } from '../printer/profiles.js';
import { code, slipReference } from '../payment/terminal-evidence.js';
import type { evidence } from '../payment/terminal-evidence.js';
export { evidence, bankRef, slipReference } from '../payment/terminal-evidence.js';
import {
  devices,
  permitted,
  saveWorkflow,
  station,
  workflow,
  workflowSchema,
} from './split-workflow.js';
import { recipients } from '../order/order-attribution.js';
import { automatic, profiles } from '../printer/profiles.js';
import { reloadActor, scopedRoles } from './transaction-policy.js';
import {
  acceptSale,
  registerSales,
  settlementPolicy,
  adminSales,
  assignInput,
  assign,
  adopt,
} from './settlement.js';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { parseItemDayparts, resolveOutletDaypart } from '../menu/daypart.js';
import { menuSection } from '../menu/menu.service.js';
type Tx = Prisma.TransactionClient;
const uuid = z.string().uuid();
const reason = z.string().trim().min(5).max(200);
const unit = z.strictObject({ source: uuid, food: uuid, drinks: uuid, autoPrint: z.boolean() });
type Unit = z.infer<typeof unit>;
const route = z.strictObject({
  enabled: z.boolean(),
  rules: z.array(unit).max(150),
  settlement: settlementPolicy.optional(),
});
const bank = z.strictObject({
  mode: z.enum(['off', 'simulation', 'manual']),
  terminals: z
    .array(
      z.strictObject({ outlet: uuid, terminal: code, label: z.string().trim().min(2).max(45) }),
    )
    .max(150),
});
const base = { revision: z.int().nonnegative(), reason };
export const operationsEdit = z.discriminatedUnion('area', [
  z.strictObject({
    ...base,
    area: z.literal('signin'),
    settings: z.strictObject({ mode: z.enum(['both', 'email', 'phone']) }),
  }),
  z.strictObject({
    ...base,
    area: z.literal('routing'),
    settings: route,
    workflow: workflowSchema.optional(),
    adopt: z.array(z.uuid()).min(1).max(50).optional(),
    move: assignInput.required({ staffId: true, reason: true }).extend({ id: z.uuid() }).optional(),
  }),
  z.strictObject({ ...base, area: z.literal('moniepoint'), settings: bank }),
]);
export type Edit = z.infer<typeof operationsEdit>;
export async function config(tx: Tx, p: string, area: string) {
  const [row] = await tx.$queryRaw<
    { settings: unknown; revision: number }[]
  >`select settings,revision from pos_options where property_id=${p} and area=${area}`;
  return row ?? { settings: undefined, revision: 0 };
}
export async function bankSettings(tx: Tx, p: string) {
  const { settings } = await config(tx, p, 'moniepoint');
  return bank.parse(settings ?? { mode: 'off', terminals: [] });
}
export async function splitRoutes(tx: Tx, p: string) {
  const { settings, revision } = await config(tx, p, 'routing');
  const policy = route.parse(settings ?? { enabled: false, rules: [] });
  return { rules: policy.enabled ? policy.rules : [], revision };
}
export async function routing(tx: Tx, p: string, o: string) {
  const { rules, revision } = await splitRoutes(tx, p);
  return { rule: rules.find((r) => r.source === o), revision };
}
export async function operations(tx: Tx, p: string, actor: string, edit?: Edit) {
  const sites = await tx.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: { id: true, nameI18n: true, isAcceptingOrders: true },
    orderBy: { createdAt: 'asc' },
  });
  const outlets = sites.map((s) => ({
    id: s.id,
    name: String((s.nameI18n as { en?: string }).en ?? s.id),
    open: s.isAcceptingOrders,
  }));
  if (edit) {
    const { area, settings, revision } = edit;
    const ids = new Set(sites.map((s) => s.id));
    const keys =
      edit.area === 'routing'
        ? edit.settings.rules.map((r) => r.source)
        : edit.area === 'moniepoint'
          ? edit.settings.terminals.map((t) => t.terminal)
          : [];
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException('Duplicate source or bank terminal.');
    if (edit.area === 'routing') {
      if (edit.settings.enabled && !keys.length)
        throw new BadRequestException('Choose at least one ordering outlet.');
      for (const r of edit.settings.rules) {
        if (![r.source, r.food, r.drinks].every((id) => ids.has(id)))
          throw new BadRequestException('Choose active outlets in this property.');
        if (
          edit.settings.enabled &&
          sites.some((s) => [r.food, r.drinks].includes(s.id) && !s.isAcceptingOrders)
        )
          throw new ConflictException('A receiving outlet is paused.');
      }
    } else if (
      edit.area === 'moniepoint' &&
      (edit.settings.terminals.some((t) => !ids.has(t.outlet)) ||
        (edit.settings.mode !== 'off' && !keys.length))
    )
      throw new BadRequestException('Assign an active outlet and terminal.');
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p + ':' + area},2))`;
    const before = await config(tx, p, area);
    if (revision !== before.revision)
      throw new ConflictException('Settings changed. Reload before saving.');
    const previousFlow =
      edit.area === 'routing' && edit.workflow ? await workflow(tx, p) : undefined;
    if (edit.area === 'routing' && edit.workflow) {
      const admin = await reloadActor(tx, actor);
      if (!(await scopedRoles(tx, admin, p, '')).includes('group_admin'))
        throw new ForbiddenException();
      await saveWorkflow(tx, p, edit.workflow, ids);
    }
    const changed =
      await tx.$executeRaw`insert into pos_options(property_id,area,settings,revision) values(${p},${area},${JSON.stringify(settings)}::jsonb,1)
   on conflict(property_id,area) do update set settings=excluded.settings,revision=pos_options.revision+1 where pos_options.revision=${revision}`;
    if (!changed) throw new ConflictException('Settings changed. Reload before saving.');
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: actor,
        actorType: 'staff',
        targetType: 'property',
        targetId: p,
        action: 'pos.options.' + area,
        reason: edit.reason,
        after: {
          settings,
          revision: revision + 1,
          ...(edit.area === 'routing' && edit.workflow ? { workflow: edit.workflow } : {}),
        },
        before: previousFlow
          ? { settings: (before.settings ?? null) as Prisma.InputJsonValue, workflow: previousFlow }
          : (before.settings as Prisma.InputJsonValue | undefined),
      },
    });
  }
  if (edit?.area === 'routing') {
    if (edit.adopt) await adopt(tx, p, edit.adopt, actor, edit.reason);
    if (edit.move) {
      const admin = await reloadActor(tx, actor);
      if (!(await scopedRoles(tx, admin, p, '')).includes('group_admin'))
        throw new ForbiddenException();
      await assign(
        tx,
        p,
        { ...admin, roles: [{ role: 'group_admin', propertyId: p }] },
        edit.move.id,
        edit.move,
      );
    }
  }
  const login = await config(tx, p, 'signin');
  const coverage = await tx.outletMenuItem.findMany({
    where: {
      outlet: { propertyId: p, status: 'active' },
      menuItem: { isActive: true },
      isAvailable: true,
    },
    select: {
      outletId: true,
      menuItemId: true,
      menuItem: { select: { sku: true, sourceData: true, category: { select: { code: true } } } },
    },
  });
  const items = coverage.flatMap((i) =>
    (i.menuItem.sourceData as { hotelService?: string } | null)?.hotelService
      ? []
      : [{ outlet: i.outletId, id: i.menuItemId, section: menuSection(i.menuItem) }],
  );
  const totals =
    await tx.$queryRaw`select r.source,t.destination,t.section,sum((l->>'qty')::int)::int as units,sum((l->>'amount')::int)::float8 as amount,count(distinct t.order_id)::int as orders
 from prep_tickets t join prep_orders r using(order_id) join active_orders o on o.id=t.order_id join properties p on p.id=o."propertyId" cross join lateral jsonb_array_elements(t.lines) l
 where p.id=${p} and t.stage<>'cancelled' and o.status not in ('cancelled','voided','expired','cart_pending') and o."placedAt">=((now() at time zone p."timeZone")::date::timestamp at time zone p."timeZone") at time zone 'UTC'
 group by 1,2,3 order by 1,2,3`;
  const a = await config(tx, p, 'routing'),
    b = await config(tx, p, 'moniepoint');
  const recent =
    await tx.$queryRaw`select e.id,e.terminal,e.channel,e.amount,e.simulation,e.state,e.order_number,e.created,right(e.reference,6) as suffix,p.status as payment_status,p.method from moniepoint_entries e left join payments p on p.id=e.payment_id where e.property_id=${p} order by created desc limit 50`;
  const activity =
    await tx.$queryRaw`select reason,action,"createdAt" from audit_logs where "propertyId"=${p} and action in ('pos.options.routing','pos.options.moniepoint') order by "createdAt" desc limit 10`;
  return {
    outlets,
    items,
    totals,
    workflow: await workflow(tx, p),
    stations: await devices(tx, p),
    teams: Object.fromEntries(
      await Promise.all(
        sites.map(async (o) => [
          o.id,
          (await recipients(tx, p, [o.id], [])).map(({ id, name }) => ({ id, name })),
        ]),
      ),
    ),
    sales: await adminSales(tx, p),
    signin: { revision: login.revision, settings: login.settings ?? { mode: 'both' } },
    routing: { revision: a.revision, settings: a.settings ?? { enabled: false, rules: [] } },
    moniepoint: { revision: b.revision, settings: b.settings ?? { mode: 'off', terminals: [] } },
    recent,
    activity,
  };
}
export const simulate = z.strictObject({
  terminal: code,
  channel: z.enum(['transfer', 'card']),
  amount: z.int().positive().max(2147483647),
  reference: slipReference,
  order: z.string().trim().min(2).max(60).optional(),
});
export async function simulateEntry(tx: Tx, p: string, actor: string, d: z.infer<typeof simulate>) {
  const b = await bankSettings(tx, p);
  const t = b.terminals.find((v) => v.terminal === d.terminal);
  if (!t || b.mode !== 'simulation')
    throw new ConflictException('Enable simulation for the selected device first.');
  // A simulation has no payment FK or provider credentials and can never settle a real order.
  const ref = 'TEST-' + d.reference;
  const count = d.order
    ? await tx.$executeRaw`update moniepoint_entries set state='matched',order_number=${'TEST-' + d.order},actor=${actor} where simulation and property_id=${p} and outlet_id=${t.outlet} and reference=${ref} and terminal=${d.terminal} and amount=${d.amount} and channel=${d.channel} and state='unmatched'`
    : await tx.$executeRaw`insert into moniepoint_entries(id,property_id,outlet_id,terminal,channel,amount,actor,reference,simulation,state) values(${randomUUID()},${p},${t.outlet},${t.terminal},${d.channel},${d.amount},${actor},${ref},true,'unmatched') on conflict do nothing`;
  if (!count) throw new ConflictException('Duplicate reference or mismatched test transaction.');
  return { simulation: true };
}
export async function matchSlip(
  tx: Tx,
  p: string,
  o: string,
  actor: string,
  payment: string,
  number: string,
  amount: number,
  ref: string,
  slip: z.infer<typeof evidence>,
) {
  if (!slipReference.safeParse(ref).success)
    throw new BadRequestException('Use the complete transaction reference.');
  const b = await bankSettings(tx, p);
  if (
    b.mode !== 'manual' ||
    !b.terminals.some((t) => t.terminal === slip.terminal && t.outlet === o)
  )
    throw new ConflictException('Manual matching unavailable for this outlet.');
  const count =
    await tx.$executeRaw`insert into moniepoint_entries(id,property_id,outlet_id,terminal,channel,amount,actor,reference,simulation,state,payment_id,order_number)
 values(${randomUUID()},${p},${o},${slip.terminal},${slip.channel},${amount},${actor},${ref},false,'manual',${payment},${number}) on conflict do nothing`;
  if (!count) throw new ConflictException('This reference was already matched.');
}
type Line = {
  product: string;
  id: string;
  name: string;
  qty: number;
  options: string[];
  notes: string;
  allergens: string[];
  amount: number;
};
type Ticket = {
  archived_at: Date | null;
  id: string;
  destination: string;
  section: 'food' | 'drinks';
  lines: Line[];
  stage: string;
  revision: number;
  print_state: string;
  printed_by: string | null;
};
export async function routeItems(
  tx: Tx,
  orderId: string,
  edit?: { reason: string; actor: StaffUserData },
  entry?: string,
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { id: true, propertyId: true, outletId: true, scheduledFor: true, isSynthetic: true },
  });
  if (order.isSynthetic) return;
  const p = order.propertyId;
  let rule: Unit | undefined;
  if (edit) {
    const [original] = await tx.$queryRaw<
      { rule: Unit }[]
    >`select rule from prep_orders where order_id=${orderId}`;
    rule = original?.rule;
  } else {
    const current = await routing(tx, p, order.outletId);
    rule = current.rule;
    if (rule)
      await tx.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${orderId},${order.outletId},${current.revision},${JSON.stringify(rule)}::jsonb)`;
  }
  if (!rule) return;
  const items = await tx.orderItem.findMany({
    where: { orderId },
    include: { outletMenuItem: { include: { menuItem: { include: { category: true } } } } },
    orderBy: { id: 'asc' },
  });
  const old = await tx.$queryRaw<
    Ticket[]
  >`select * from prep_tickets where order_id=${orderId} for update`;
  // Keep the policy snapshot for later additions. A purely local sale stays on the
  // normal KDS and printer path. Existing tickets must still get revisions/cancellations.
  if (
    !old.length &&
    !items.some((i) => {
      const s = i.menuItemSnapshot as Record<string, unknown>;
      if (s.serviceType || s.menuSection === 'services') return false;
      if (s.menuSection !== 'food' && s.menuSection !== 'drinks')
        throw new ConflictException('Unclassified menu item. Review the catalogue.');
      if (!edit && menuSection(i.outletMenuItem.menuItem) !== s.menuSection)
        throw new ConflictException('Menu classification changed.');
      return rule[s.menuSection] !== order.outletId;
    })
  )
    return;
  for (const section of ['food', 'drinks'] as const) {
    const previous = old.find((t) => t.section === section);
    const dest = rule[section];
    const group = items.filter((i) => {
      const s = i.menuItemSnapshot as Record<string, unknown>;
      if (s.serviceType || s.menuSection === 'services') return false;
      const m = i.outletMenuItem.menuItem;
      if (
        m.propertyId !== p ||
        i.outletMenuItem.outletId !== order.outletId ||
        !['food', 'drinks'].includes(String(s.menuSection))
      )
        throw new ConflictException('Unclassified menu item. Review the catalogue.');
      if (!edit && menuSection(m) !== s.menuSection)
        throw new ConflictException('Menu classification changed.');
      return s.menuSection === section;
    });
    const lines = group.map((i) => {
      const s = i.menuItemSnapshot as Record<string, unknown>;
      return {
        id: i.id,
        product: i.outletMenuItemId,
        qty: i.quantity,
        name: String(s.name ?? 'Item'),
        amount: i.linePriceMinor,
        options: Array.isArray(s.modifierDescriptions) ? s.modifierDescriptions.map(String) : [],
        notes: String(s.notes ?? ''),
        allergens: Array.isArray(s.allergenTags) ? s.allergenTags.map(String) : [],
      };
    });
    if (!lines.length && !previous) continue;
    if (
      previous &&
      previous.lines.length === lines.length &&
      lines.every((l, i) => previous.lines[i]?.id === l.id && previous.lines[i]?.qty === l.qty)
    )
      continue;
    if (
      previous &&
      (['preparing', 'ready'].includes(previous.stage) || previous.stage === 'issue') &&
      !edit?.actor.roles.some(
        (r) =>
          r.propertyId === p &&
          (!r.outletId || r.outletId === order.outletId) &&
          ['manager', 'group_admin', 'property_admin'].includes(r.role),
      )
    )
      throw new ForbiddenException('A supervisor must change a ticket after preparation starts.');
    if (lines.length) {
      const targets = await tx.outletMenuItem.findMany({
        where: {
          outletId: dest,
          outlet: { propertyId: p, status: 'active', isAcceptingOrders: true },
          isAvailable: true,
          menuItemId: { in: group.map((i) => i.outletMenuItem.menuItemId) },
          menuItem: { isActive: true, propertyId: p },
          availability86s: {
            none: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          },
        },
        select: { menuItemId: true, availabilityWindows: true },
      });
      const site = await tx.outlet.findUniqueOrThrow({
        where: { id: dest },
        select: {
          daypartConfig: true,
          daypartOverride: true,
          daypartOverrideUntil: true,
          property: { select: { timeZone: true } },
        },
      });
      const part = resolveOutletDaypart(
        site,
        site.property.timeZone,
        order.scheduledFor ?? new Date(),
      );
      const missing = group.find(
        (i) =>
          !targets.some(
            (t) =>
              t.menuItemId === i.outletMenuItem.menuItemId &&
              parseItemDayparts(t.availabilityWindows).some((v) => v === 'all_day' || v === part),
          ),
      );
      if (missing)
        throw new ConflictException(
          'Cannot route ' +
            String((missing.menuItemSnapshot as Record<string, unknown>).name) +
            ' to the assigned ' +
            section +
            ' outlet. Check availability.',
        );
    }
    const change = !lines.length ? 'CANCEL' : previous ? 'REVISED • REPLACES PRIOR TICKET' : 'NEW';
    const id = previous?.id ?? randomUUID();
    await tx.$executeRaw`insert into prep_tickets(waiting_since,id,order_id,destination,section,lines,stage,change) values(now(),${id},${orderId},${dest},${section},${JSON.stringify(lines)}::jsonb,${lines.length ? 'waiting' : 'cancelled'},${change}) on conflict(order_id,section) do update set lines=excluded.lines,stage=excluded.stage,archived_at=null,waiting_since=now(),accepted_at=null,ready_at=null,revision=prep_tickets.revision+1,issue=null,change=excluded.change,print_state='pending',printed_by=null,updated=now()`;
    if (edit)
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'staff',
          actorId: edit.actor.id,
          action: 'pos.ticket.revised',
          targetType: 'prep_ticket',
          targetId: id,
          reason: edit.reason,
          before: previous?.lines,
          after: lines,
        },
      });
  }
  await registerSales(tx, orderId, entry);
}
export const updateTicket = z.strictObject({
  revision: z.int().positive(),
  action: z.enum([
    'accept',
    'prepare',
    'ready',
    'issue',
    'reset',
    'claim',
    'auto_claim',
    'reprint',
    'sent',
    'failed',
  ]),
  reason: reason.optional(),
});
type Row = Ticket & {
  prior: Line[] | null;
  seconds: number;
  source: string;
  auto: boolean;
  order_id: string;
  number: string;
  dailyNumber: string | null;
  orderStatus: string;
};
function right(user: StaffUserData, p: string, o: string, section: string, manage = false) {
  if (user.lockedStation && user.lockedStation !== (section === 'drinks' ? 'bar' : 'general'))
    return false;
  if (
    !manage &&
    !user.lockedStation &&
    user.grants?.some(
      (g) =>
        g.propertyId === p &&
        (!g.outletId || g.outletId === o) &&
        ((section === 'drinks' && g.tasks.includes('split.drinks')) ||
          (section === 'food' && g.tasks.includes('split.food'))),
    )
  )
    return true;
  return user.roles.some(
    (r) =>
      r.propertyId === p &&
      (!r.outletId || r.outletId === o) &&
      (['property_admin', 'group_admin', 'manager'].includes(r.role) ||
        (!manage && (r.role === 'kitchen' || (section === 'drinks' && r.role === 'bar')))),
  );
}
// Only expose actionable portions at the receiving outlet. Keep the parent bill private.
export async function kitchenRoutes(tx: Tx, p: string, user: StaffUserData, site: string) {
  const rows = await tx.$queryRaw<
    (Ticket & { order_id: string; origin: string; accepted_at: Date | null; location: string })[]
  >`
 select t.*,src."nameI18n"->>'en' origin,coalesce('Room '||rm.number,'Table '||tb.label,'Pickup') location
 from prep_tickets t join active_orders o on o.id=t.order_id join outlets src on src.id=o."outletId"
 left join rooms rm on rm.id=o."roomId" left join tables tb on tb.id=o."tableId"
 where t.destination=${site} and o."propertyId"=${p} and t.archived_at is null
 and not o."isSynthetic" and (o."releaseAt" is null or o."releaseAt"<=now())
 and t.stage in ('waiting','accepted','preparing') and o.status in ('placed','accepted','preparing')
 and not exists(select from active_owner_orders r where r.order_id=o.id and r.snapshot ? 'draft' and r.state not in ('approved','personal'))`;
  if (!rows.length) return [];
  const w = await workflow(tx, p);
  return rows.filter(
    (t) => right(user, p, site, t.section) || permitted(w, user, p, site, t.section),
  );
}
export async function prepBoard(
  tx: Tx,
  p: string,
  user: StaffUserData,
  receiver?: string,
  day?: string,
  period?: string,
) {
  if (
    day &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day)
  )
    throw new BadRequestException('Invalid date.');
  const roles = user.roles.filter((r) => r.propertyId === p);
  if (!roles.length) throw new ForbiddenException();
  const ids = roles.map((r) => r.outletId).filter(Boolean) as string[];
  const all = roles.some((r) => !r.outletId);
  const allowed = (id: string) =>
    right(user, p, id, 'food') ||
    right(user, p, id, 'drinks') ||
    (!user.lockedStation &&
      roles.some(
        (r) =>
          (!r.outletId || r.outletId === id) && ['cashier', 'waiter', 'runner'].includes(r.role),
      ));
  const outlets = (
    await tx.outlet.findMany({
      where: { propertyId: p, status: 'active' },
      select: { id: true, nameI18n: true, type: true },
    })
  )
    .filter((o) => allowed(o.id))
    .map((o) => ({ id: o.id, name: String((o.nameI18n as { en?: string }).en || o.type) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const w = await workflow(tx, p);
  const machine = await station(tx, p, user, w);
  const bound = outlets.find((o) => o.id === machine)?.id;
  const listening = bound || receiver || (outlets.length === 1 ? outlets[0]?.id : undefined);
  const report = await (async () => {
    if (!period) return;
    if (!['shift', 'last_shift', 'day'].includes(period))
      throw new BadRequestException('Invalid period.');
    if (!receiver || !outlets.some((o) => o.id === receiver) || (bound && receiver !== bound))
      throw new ForbiddenException();
    const { timeZone: zone } = await tx.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    const on = day || localToday(zone);
    const range =
      period === 'day'
        ? { ...dateWindow(on, on, zone), kind: 'day' }
        : (await orderShifts(tx, user, p, [receiver], new Date(), period === 'last_shift'))[0];
    return { zone, range: range ?? null };
  })();
  const rows = await tx.$queryRaw<
    Row[]
  >`select t.*,r.source, extract(epoch from now()-greatest(coalesce(t.waiting_since,t.updated),o."releaseAt" at time zone 'UTC'))::float8 as seconds, (t.stage='waiting' and greatest(t.updated,o."releaseAt" at time zone 'UTC')<now()-interval '5 minutes') as late,
 case when t.revision>1 and t.stage<>'cancelled' then (select a.before from audit_logs a where a."targetId"=t.id and a.action='pos.ticket.revised' order by "createdAt" desc limit 1) end as prior,(r.rule->>'autoPrint')::boolean as auto,o.number,o."dailyNumber",o.status as "orderStatus",coalesce(req.created,o."placedAt") as "placedAt",
 coalesce(s."nameI18n"->>'en',s.type) as origin,coalesce(d."nameI18n"->>'en',d.type) as receiving,
 coalesce('Room '||rm.number,'Table '||tb.label,'Pickup') as location
 from prep_tickets t join prep_orders r using(order_id) join active_orders o on o.id=t.order_id
 join outlets s on s.id=r.source join outlets d on d.id=t.destination
 left join rooms rm on rm.id=o."roomId" left join tables tb on tb.id=o."tableId"
 left join lateral (select min(x.created) created from active_owner_orders x where ${!!report} and x.property_id=o."propertyId" and x.order_id=o.id and x.snapshot ? 'draft') req on true
 where o."propertyId"=${p} and (o."releaseAt" is null or o."releaseAt"<=now())
 and (${all} or r.source=any(${ids}::text[]) or t.destination=any(${ids}::text[]))
 and (case when ${!!report} then
 (r.source=${receiver ?? null} or t.destination=${receiver ?? null})
 and not o."isSynthetic"
 and coalesce(req.created,o."placedAt")>=${report?.range?.start ?? null}::timestamptz
 and coalesce(req.created,o."placedAt")<${report?.range?.end ?? null}::timestamptz
 and exists(select from prep_tickets cross_unit where cross_unit.order_id=o.id and cross_unit.destination<>r.source)
 and not exists(select from active_owner_orders x where x.order_id=o.id and x.snapshot ? 'draft' and x.state not in ('approved','personal'))
 when ${day || null}::text is null then
 t.archived_at is null and (o.status in ('placed','accepted','preparing','ready') or (o.status in ('cancelled','voided','expired') and t.updated>now()-interval '8 hours'))
 else (o."placedAt" at time zone 'UTC' at time zone (select "timeZone" from properties where id=o."propertyId"))::date=${day || null}::date end)
 order by t.updated asc`;
  const bills = new Map(
    (rows.length
      ? await tx.order.findMany({
          where: { propertyId: p, id: { in: [...new Set(rows.map((t) => t.order_id))] } },
          select: {
            id: true,
            ...timedBill,
            currency: true,
            appliedVatRate: true,
            totalMinor: true,
            paymentMethod: true,
            status: true,
          },
        })
      : []
    ).map(
      (o) =>
        [o.id, { clock: orderClock(o), currency: o.currency, rate: o.appliedVatRate }] as const,
    ),
  );
  const amounts = await kitchenValues(
    tx,
    rows
      .filter((t) => (report || t.section === 'food') && t.stage !== 'cancelled')
      .map((t) => t.order_id),
  );
  const ticketLabels = await (
    await import('../staff/kitchen-labels.js')
  ).kitchenLabels(tx, p, [...new Set(rows.map((t) => t.order_id))]);
  const rowsPrint = rows.length ? await profiles(tx, p) : [];
  const print = automatic(rowsPrint);
  const tickets = rows.flatMap((t) => {
    const work =
      right(user, p, t.destination, t.section) || permitted(w, user, p, t.destination, t.section);
    const assigned = w.outlets.find((o) => o.outlet === t.destination)?.terminal;
    const manage = right(user, p, t.destination, t.section, true);
    const level =
      !day && t.stage === 'waiting' && t.source !== t.destination && w.reminders
        ? w.thresholds.filter((m) => t.seconds >= m * 60).length
        : 0;
    const monitor =
      !user.lockedStation &&
      roles.some(
        (r) =>
          (!r.outletId || r.outletId === t.source) &&
          ['waiter', 'runner', 'cashier', 'property_admin', 'manager', 'group_admin'].includes(
            r.role,
          ),
      );
    const receiving =
      work ||
      (!user.lockedStation &&
        roles.some(
          (r) =>
            (!r.outletId || r.outletId === t.destination) &&
            ['cashier', 'waiter', 'runner'].includes(r.role),
        ));
    if (!work && !monitor && !receiving) return [];
    const { prior, ...publicTicket } = t;
    const bill = bills.get(t.order_id);
    const transaction =
      (work || monitor || (report && receiving)) &&
      (report || t.section === 'food') &&
      bill &&
      t.stage !== 'cancelled' &&
      t.lines.every((l) => amounts.has(l.id))
        ? {
            currency: bill.currency,
            rate: bill.rate,
            ...sumValues(t.lines.map((l) => amounts.get(l.id)!)),
          }
        : undefined;
    const rule = printRule(
      outletRules(rowsPrint, t.destination),
      t.section === 'drinks' ? 'bot' : 'kot',
      'automatic',
    );
    const delta: string[] = [];
    if (prior) {
      // Reductions replace an order item ID to preserve the old stock ledger.
      // Compare the product and preparation choices, not reservation IDs.
      const changes = new Map<string, { line: Line; qty: number }>();
      const collect = (line: Line, sign: number) => {
        const key = JSON.stringify([
          line.product,
          line.name,
          line.options,
          line.notes,
          line.allergens,
        ]);
        changes.set(key, { line, qty: (changes.get(key)?.qty ?? 0) + sign * line.qty });
      };
      prior.forEach((line) => collect(line, -1));
      t.lines.forEach((line) => collect(line, 1));
      for (const { line, qty } of changes.values()) {
        if (qty === 0) continue;
        const detail = [line.name, ...line.options, line.notes].filter(Boolean).join(' · ');
        delta.push((qty > 0 ? 'ADD ' : 'REMOVE ') + Math.abs(qty) + ' x ' + detail);
      }
    }
    return [
      {
        ...publicTicket,
        ...bill?.clock,
        ...ticketLabels.get(t.order_id),
        transaction,
        level,
        late: level >= 2,
        managedPrint: !!assigned,
        auto:
          (!assigned || bound === t.destination) &&
          t.auto &&
          (rule ? rule.copies > 0 : print[t.section === 'drinks' ? 'bar' : 'kitchen']),
        delta,
        incoming: !day && receiving && t.source !== t.destination && t.destination === listening,
        work,
        manage,
        lines: t.lines.map(({ amount, ...l }) =>
          monitor || (report && receiving) || (work && t.section === 'food') ? { ...l, amount } : l,
        ),
      },
    ];
  });
  const { settings } = await config(tx, p, 'routing');
  return {
    enabled: !!tickets.length || !!(settings && route.parse(settings).enabled),
    tickets,
    report,
    bound,
    outlets,
  };
}
export async function ticketAction(
  tx: Tx,
  p: string,
  id: string,
  user: StaffUserData,
  input: z.infer<typeof updateTicket>,
) {
  const [o] = await tx.$queryRaw<
    { id: string }[]
  >`select o.id from active_orders o join prep_tickets t on t.order_id=o.id where t.id=${id} and o."propertyId"=${p} for update of o`;
  if (!o) throw new ForbiddenException();
  const order = await tx.order.findUniqueOrThrow({ where: { id: o.id } });
  const [ticket] = await tx.$queryRaw<
    Ticket[]
  >`select * from prep_tickets where id=${id} for update`;
  const w = await workflow(tx, p);
  if (
    !ticket ||
    ticket.archived_at ||
    !(
      right(user, p, ticket.destination, ticket.section) ||
      permitted(w, user, p, ticket.destination, ticket.section)
    )
  )
    throw new ForbiddenException();
  if (
    ticket.revision !== input.revision ||
    (order.releaseAt && order.releaseAt > new Date()) ||
    !['placed', 'accepted', 'preparing', 'ready', 'cancelled', 'voided', 'expired'].includes(
      order.status,
    )
  )
    throw new ConflictException('Ticket changed. Refresh the queue.');
  const action = input.action;
  if (['claim', 'auto_claim', 'sent', 'failed', 'reprint'].includes(action)) {
    const claim = action === 'claim' || action === 'auto_claim';
    if (action === 'auto_claim') {
      if (
        w.outlets.some((o) => o.outlet === ticket.destination && o.terminal) &&
        (await station(tx, p, user, w)) !== ticket.destination
      )
        throw new ForbiddenException('Use the assigned receiving terminal.');
      const [source] = await tx.$queryRaw<{ auto: boolean; source: string }[]>`
        SELECT source,(rule->>'autoPrint')::boolean AS auto FROM prep_orders WHERE order_id=${order.id}`;
      const rowsPrint = await profiles(tx, p);
      const print = automatic(rowsPrint);
      const rule = printRule(
        outletRules(rowsPrint, ticket.destination),
        ticket.section === 'drinks' ? 'bot' : 'kot',
        'automatic',
      );
      if (
        (ticket.section === 'food' && !['accepted', 'preparing'].includes(ticket.stage)) ||
        !source?.auto ||
        source.source === ticket.destination ||
        !(rule ? rule.copies > 0 : print[ticket.section === 'drinks' ? 'bar' : 'kitchen'])
      )
        throw new ConflictException('Automatic printing is disabled for this ticket.');
    }
    const print = ticket.print_state;
    if (
      claim
        ? print !== 'pending'
        : action === 'reprint'
          ? print === 'pending' || !input.reason
          : print !== 'claimed' || ticket.printed_by !== user.id
    )
      throw new ConflictException('Check the current print job.');
    const next = claim || action === 'reprint' ? 'claimed' : action;
    await tx.$executeRaw`update prep_tickets set print_state=${next},printed_by=${user.id} where id=${id}`;
  } else {
    const next = {
      accept: 'accepted',
      prepare: 'preparing',
      ready: 'ready',
      issue: 'issue',
      reset: 'waiting',
    }[action as 'accept' | 'prepare' | 'ready' | 'issue' | 'reset'];
    if (
      order.status === 'cancelled' ||
      order.status === 'ready' ||
      ticket.stage === 'cancelled' ||
      ticket.stage === 'ready' ||
      (action === 'issue'
        ? !input.reason || ticket.stage === 'issue'
        : action === 'reset'
          ? ticket.stage !== 'issue' ||
            !right(user, p, ticket.destination, ticket.section, true) ||
            !input.reason
          : (
              { waiting: 'accepted', accepted: 'preparing', preparing: 'ready' } as Record<
                string,
                string
              >
            )[ticket.stage] !== next)
    )
      throw new ConflictException('Invalid preparation step. Check the ticket and permissions.');
    if (action === 'accept')
      await acceptSale(tx, p, user, o.id, ticket.section, ticket.destination);
    await tx.$executeRaw`update prep_tickets set stage=${next},waiting_since=case when ${next}='waiting' then now() else waiting_since end,accepted_at=case when ${next}='accepted' then now() else accepted_at end, ready_at=case when ${next}='ready' then now() else ready_at end,issue=${action === 'issue' ? input.reason : null},updated=now() where id=${id}`;
    const stages = await tx.$queryRaw<
      { stage: string }[]
    >`select stage from prep_tickets where order_id=${o.id} and stage<>'cancelled'`;
    const status = stages.every((s) => s.stage === 'ready')
      ? 'ready'
      : stages.some((s) => ['ready', 'preparing'].includes(s.stage))
        ? 'preparing'
        : 'accepted';
    if (
      next !== 'issue' &&
      next !== 'waiting' &&
      ['placed', 'accepted', 'preparing', 'ready'].indexOf(status) >
        ['placed', 'accepted', 'preparing', 'ready'].indexOf(order.status)
    ) {
      const changed = await tx.order.update({
        where: { id: o.id },
        data: {
          status,
          revision: { increment: 1 },
          ...(status === 'accepted'
            ? { acceptedAt: new Date() }
            : status === 'ready'
              ? { readyAt: new Date() }
              : {}),
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: o.id,
          revision: changed.revision,
          fromStatus: order.status,
          toStatus: status,
          actorType: 'kitchen',
          actorId: user.id,
          note: 'Routed preparation',
        },
      });
      await enqueueOrderNotification(tx, changed);
    }
  }
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: user.id,
      action: 'pos.ticket.' + action,
      targetType: 'prep_ticket',
      targetId: id,
      reason: input.reason,
      after: { revision: ticket.revision, orderId: o.id },
    },
  });
  return { ok: true };
}
