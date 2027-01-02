import { empty, kitchenValues, sumValues } from './kitchen-values.js';
import { BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { dateWindow, localToday } from '../reports/report-calendar.js';
import { readRoutes } from '../printer/routes.js';
import { storeCommand, storeWrite } from '../catalog/stores.js';
const station = z.enum(['general', 'hot', 'cold', 'pastry', 'bar']);
const duty = z.enum([
  'Assistant',
  'Chef',
  'Station chef',
  'Head chef',
  'Supervisor',
  'Storekeeper',
  'Runner',
]);
const key = z.string().min(1).max(128);
const range = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  shift: key.optional(),
  station: station.optional(),
  kitchen: key.optional(),
  view: z.enum(['breakfast', 'live', 'history', 'stores', 'prints']).default('live'),
});
const action = z
  .object({
    request: z.string().uuid(),
    subject: key,
    action: z.enum([
      'claim',
      'priority',
      'issue',
      'resolve',
      'collect',
      'deliver',
      'target',
      'profile',
      'sign',
      'handover',
      'printing',
      'printed',
      'uncertain',
      'retry',
      'escalate',
      'count',
      'breakfast',
    ]),
    note: z.string().trim().max(450).default(''),
    value: z.int().min(0).max(100000000).optional(),
    user: key.optional(),
    duty: duty.optional(),
    permissions: z
      .array(
        z.enum([
          'claim',
          'handoff',
          'production',
          'waste',
          'targets',
          'review',
          'inventory',
          'assign',
        ]),
      )
      .max(8)
      .optional(),
    station: station.optional(),
    scope: range.optional(),
  })
  .strict();
type Entry = {
  id: string;
  subject: string;
  action: string;
  actor: string | null;
  name: string;
  created: Date;
  detail: z.infer<typeof action> & { number?: string };
};
type Item = {
  lineId: string;
  name: string;
  sku: string;
  qty: number;
  station: string;
  category: string;
  categoryId: string;
  notes: string;
  status: string;
  cost: number | null;
  allergens: string[];
};
type Row = {
  id: string;
  orderId: string;
  number: string;
  record: string;
  origin: string;
  executive: boolean;
  incoming: boolean;
  split: boolean;
  revision: number;
  stage: string;
  placed: Date;
  accepted: Date | null;
  ready: Date | null;
  out: Date | null;
  delivered: Date | null;
  release: Date | null;
  reason: string | null;
  orderedBy: string;
  runner: string;
  print: string;
  job: string | null;
  issue: string | null;
  items: Item[];
};
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new BadRequestException(msg);
}
function permit(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('This action requires a kitchen duty at this outlet.');
}
export function kitchenStage(stage: string, events: { action: string }[]) {
  if (['cancelled', 'voided', 'rejected', 'archived'].includes(stage)) return stage;
  if (
    ['completed', 'served', 'delivered'].includes(stage) ||
    events.some((e) => e.action === 'deliver')
  )
    return 'delivered';
  if (stage === 'out_for_delivery' || events.some((e) => e.action === 'collect'))
    return 'collected';
  return stage === 'waiting' ? 'placed' : stage;
}
export function kitchenTime(start: Date, end: Date, minutes: number) {
  const elapsed = Math.max(0, Math.floor((+end - +start) / 60000));
  return {
    elapsed,
    minutes,
    level: elapsed >= minutes ? 'Overdue' : elapsed >= minutes * 0.8 ? 'Due soon' : 'On time',
    eta: new Date(+start + minutes * 60000),
  };
}
type Tx = Prisma.TransactionClient;
async function log(tx: Tx, site: string, subjects: string[], config = false) {
  return tx.$queryRaw<
    Entry[]
  >`select k.*,coalesce(u.name,'System') name from kitchen_log k left join users u on u.id=k.actor where k.site=${site} and (k.subject=any(${subjects}::text[]) or (${config} and k.action in ('profile','target'))) order by k.created desc`;
}
async function access(db: Tx, site: string, user: StaffUserData, locked?: string) {
  const o = await db.outlet.findUniqueOrThrow({
    where: { id: site },
    select: {
      propertyId: true,
      nameI18n: true,
      printRoutes: true,
      property: { select: { name: true, timeZone: true } },
    },
  });
  const p = o.propertyId,
    roles = user.roles
      .filter((r) => r.propertyId === p && (!r.outletId || r.outletId === site))
      .map((r) => String(r.role));
  const has = (...keys: string[]) => roles.some((r) => keys.includes(r));
  const manager = has('group_admin', 'property_admin', 'manager', 'hotel_manager');
  const staff = has('kitchen', 'bar');
  const config = await log(db, site, [], true);
  const profile = staff
    ? config.find((r) => r.action === 'profile' && r.subject === user.id)?.detail
    : undefined;
  const can = (key: NonNullable<Entry['detail']['permissions']>[number]) =>
    manager || !!profile?.permissions?.includes(key);
  const restricted = locked || profile?.station;
  const rights = {
    manager: manager && !locked,
    claim: can('claim') || (!profile && staff),
    handoff: !restricted && (can('handoff') || (!profile && has('kitchen'))),
    inventory: !locked && (can('inventory') || can('production') || can('waste')),
    production: !locked && can('production'),
    waste: !locked && can('waste'),
    review: !locked && can('review'),
    targets: !locked && can('targets'),
    assign: !locked && can('assign'),
    recipe:
      !locked &&
      user.roles.some(
        (r) =>
          r.propertyId === p && !r.outletId && ['group_admin', 'property_admin'].includes(r.role),
      ),
  };
  if (locked && profile?.station && profile.station !== locked) throw new ForbiddenException();
  return { o, p, rights, config, profile, lock: locked || profile?.station };
}
async function windowFor(db: Tx, p: string, site: string, zone: string, q: z.infer<typeof range>) {
  const today = localToday(zone),
    from = q.from ?? today,
    to = q.to ?? from;
  const bounds = dateWindow(from, to, zone);
  if (q.shift) {
    const shift = await db.staffShift.findFirst({
      where: {
        id: q.shift,
        propertyId: p,
        OR: [{ outletId: site }, { outletId: null }],
        status: { not: 'cancelled' },
        role: { in: ['kitchen', 'bar', 'manager', 'supervisor'] },
      },
    });
    check(shift, 'Select an available kitchen shift.');
    return { start: shift.startsAt, end: shift.endsAt };
  }
  return bounds;
}
async function tickets(
  db: Tx,
  site: string,
  p: string,
  start: Date,
  end: Date,
  live: boolean,
  stations: string[],
  costs: boolean,
  only: string | null = null,
) {
  return db.$queryRaw<Row[]>`
select coalesce(t.id,o.id) id,o.id "orderId",o.number,o."dailyNumber" record,src."nameI18n"->>'en' origin,
o."paymentMethod"='owner_internal' executive,o."outletId"<>${site} incoming,t.id is not null split,coalesce(t.revision,o.revision) revision,
case when o.status in ('cancelled','voided','rejected') then o.status when t.archived_at is not null or hidden.action='kitchen.queue_hidden' then 'archived'
when t.stage='cancelled' then 'cancelled' when o.status in ('out_for_delivery','completed','delivered','served') then o.status else coalesce(t.stage,o.status) end stage,
coalesce(req.created,o."placedAt") placed,case when t.id is null then o."acceptedAt" else t.accepted_at end accepted,case when t.id is null then o."readyAt" else t.ready_at end ready,o."outAt" "out",o."deliveredAt" delivered,o."releaseAt" release,o."cancelReason" reason,
a.name "orderedBy",runner.name runner,coalesce(t.print_state,j.status,pr.action,'Unconfirmed') print,j.id job,nullif(t.issue::text,'null') issue,lines.items
from active_orders o
 left join lateral (select min(r.created) created from active_owner_orders r where r.property_id=o."propertyId" and r.order_id=o.id and r.snapshot ? 'draft') req on true
 join outlets src on src.id=o."outletId"
left join prep_tickets t on t.order_id=o.id
left join users a on a.id=o."createdByStaff" left join users runner on runner.id=o."claimedByStaff"
left join print_jobs j on j."orderId"=o.id
left join lateral(select action from audit_logs where "targetId"=o.id and "targetType"='kds_ticket' and action in ('kitchen.queue_hidden','kitchen.queue_restored') order by "createdAt" desc limit 1) hidden on true
left join lateral(select action from audit_logs where "targetId"=o.id and "targetType"='kot' and action in ('document.original_reserved','document.copy_requested') order by "createdAt" desc limit 1) pr on true
join lateral (
 select jsonb_agg(jsonb_build_object('lineId',i.id,'name',coalesce(l->>'name',i."menuItemSnapshot"->>'name',m.sku),'sku',m.sku,'qty',coalesce((l->>'qty')::int,i.quantity),'station',case when t.section='drinks' then 'bar' else x."kitchenStation"::text end,'category',c."nameI18n"->>'en','categoryId',m."categoryId",'notes',i."menuItemSnapshot"->>'notes','allergens',i."menuItemSnapshot"->'allergenTags','status',i.status,'cost',case when ${costs} then rc.unit_cost end) order by i.id) items
 from order_items i join outlet_menu_items x on x.id=i."outletMenuItemId" join menu_items m on m.id=x."menuItemId"
 left join menu_categories c on c.id=m."categoryId" left join store_recipe25 rc on rc.line_id=i.id
 left join lateral jsonb_array_elements(t.lines) l on l->>'id'=i.id
 where i."orderId"=o.id and (t.id is null or l is not null) and coalesce(i."menuItemSnapshot"->>'serviceType','')='' and (case when t.section='drinks' then 'bar' else x."kitchenStation"::text end)=any(${stations}::text[])) lines on lines.items is not null
where o."propertyId"=${p} and coalesce(t.destination,o."outletId")=${site} and not o."isSynthetic"
and (${only}::text is null or coalesce(t.id,o.id)=${only})
and (${only}::text is not null or (coalesce(req.created,o."placedAt")>=${start} and coalesce(req.created,o."placedAt")<${end}) or (${live} and o.status in ('placed','accepted','preparing','ready','out_for_delivery') and t.archived_at is null and hidden.action is distinct from 'kitchen.queue_hidden'))
and not exists(select from active_owner_orders r where r.order_id=o.id and r.snapshot ? 'draft' and r.state not in ('approved','personal'))
order by coalesce(req.created,o."placedAt") desc`;
}
const allStations = station.options;
function scoped(locked: string | undefined, q: z.infer<typeof range>, routes: unknown) {
  const kitchens = readRoutes(routes as Prisma.JsonValue).kitchens ?? [];
  const selected = kitchens.find((k) => k.id === q.kitchen);
  return allStations.filter(
    (s) =>
      (!locked || s === locked) &&
      (!q.station || s === q.station) &&
      (!q.kitchen ||
        (q.kitchen === 'unassigned'
          ? !kitchens.some((k) => k.stations.includes(s))
          : selected?.stations.includes(s))),
  );
}
async function team(db: Tx, p: string, site: string) {
  return db.$queryRaw<
    { id: string; name: string; roles: string[] }[]
  >`select u.id,u.name,array_agg(distinct r.role::text) roles from users u join role_assignments r on u.id=r."userId" where u.status='active' and r."propertyId"=${p} and (r."outletId" is null or r."outletId"=${site}) and r.role in ('kitchen','bar','manager','runner','waiter','supervisor','property_admin','group_admin') group by u.id,u.name order by u.name`;
}
async function data(
  db: Tx,
  site: string,
  who: StaffUserData,
  locked: string | undefined,
  q: z.infer<typeof range>,
) {
  const { o, p, rights, config, profile, lock } = await access(db, site, who, locked);
  const zone = o.property.timeZone,
    { start, end } = await windowFor(db, p, site, zone, q);
  const stations = scoped(lock, q, o.printRoutes);

  const shifts =
    await db.$queryRaw`select s.id,s."startsAt",s."endsAt",u.name from staff_shifts s join users u on u.id=s."userId" where s."propertyId"=${p} and (s."outletId" is null or s."outletId"=${site}) and s.role in ('kitchen','bar','manager','supervisor') and s.status<>'cancelled' and s."startsAt"<${end} and s."endsAt">${start} order by s."startsAt" desc`;
  const common = {
    start,
    end,
    property: p,
    zone,
    rights,
    shifts,
    catalogue:
      q.view === 'live' && rights.targets
        ? await db.$queryRaw`select distinct m.sku,m."baseNameI18n"->>'en' name,m."categoryId" "categoryId",c."nameI18n"->>'en' category from outlet_menu_items x join menu_items m on m.id=x."menuItemId" left join menu_categories c on c.id=m."categoryId" where x."outletId"=${site} and m."isActive" and x."kitchenStation"::text=any(${stations}::text[])`
        : [],
    stations,
    profile,
    team: rights.manager || rights.assign || rights.handoff ? await team(db, p, site) : [],
    profiles: rights.manager ? config.filter((e) => e.action === 'profile') : [],
    targets: config.filter((e) => e.action === 'target'),
    today: localToday(zone),
  };
  if (q.view === 'breakfast') {
    permit(!lock);
    const day = q.from ?? common.today;
    const food =
      await db.$queryRaw`select distinct on(subject) k.id,subject,detail,created,u.name from kitchen_log k left join users u on u.id=k.actor where site=${site} and action='breakfast' and detail->>'day'=${day} order by subject,created desc`;
    return { ...common, food, rows: [] };
  }
  if (q.view === 'prints') {
    const notices = lock
      ? []
      : await db.$queryRaw`select n.id,n.created,n.detail,n.action,latest.action state,latest.created updated,u.name from kitchen_log n left join lateral (select action,created,actor from kitchen_log l where l.site=n.site and l.subject=n.id order by created desc limit 1) latest on true left join users u on u.id=latest.actor where n.site=${site} and n.action in ('amend','cancel') and n.created>=${start} and n.created<${end} order by n.created desc`;
    return { ...common, rows: [], notices };
  }
  if (q.view === 'stores') {
    permit(rights.inventory);
    const stock =
      await db.$queryRaw`select m.id,m.sku,m."baseNameI18n"->>'en' name,m."stockUnit" unit,b."onHand" balance,b.reserved,
 coalesce(b."onHand",0)-coalesce(d.since,0)::int opening,coalesce(b."onHand",0)-coalesce(d.later,0)::int closing,
 coalesce(d.added,0)::int added,coalesce(d.waste,0)::int waste,coalesce(d.used,0)::int used,coalesce(d.variance,0)::int variance,
 recipe.payload->>'mode' mode,recipe.payload->>'yield' yield,recipe.payload->'ingredients' ingredients,recipe.substitution,
 case when ${rights.review} then m."costPriceMinor" end cost,
 (select jsonb_agg(jsonb_build_object('batch',lot,'expires',expires,'qty',remaining) order by expires) from sku_lots where balance_id=b.id and remaining>0) lots
 from menu_items m left join stock_balances b on b."menuItemId"=m.id and b."locationKey"=${site} and b."propertyId"=${p}
 left join lateral store_recipe_for25(${p},m.id) recipe on true
 left join lateral (select sum(quantity) since,sum(quantity) filter(where "createdAt">=${end}) later,
 sum(quantity) filter(where "createdAt"<${end} and quantity>0 and kind not in ('adjustment','count')) added,
 -sum(quantity) filter(where "createdAt"<${end} and kind='waste') waste,
 -sum(quantity) filter(where "createdAt"<${end} and quantity<0 and kind not in ('adjustment','count','waste')) used,
 sum(quantity) filter(where "createdAt"<${end} and kind in ('adjustment','count')) variance
 from stock_movements where "balanceId"=b.id and "createdAt">=${start}) d on true
 where m."propertyId"=${p} and m."isActive" and (b.id is not null or exists(select from outlet_menu_items where "menuItemId"=m.id and "outletId"=${site}) or m."stockTracked") order by name`;
    const documents =
      await db.$queryRaw`select d.id,d.number::text,d.revision,d.destination,d.kind,d.state,d.created,d.data->>'qty' qty,d.data->>'note' note,m."baseNameI18n"->>'en' name,u.name author from store_documents d left join users u on u.id=d.author left join menu_items m on m.id=d.item where d.property_id=${p} and (d.source=${site} or d.destination=${site}) and ((d.created>=${start} and d.created<${end}) or (d.destination=${site} and d.state='In transit')) order by d.created desc`;
    const counts =
      await db.$queryRaw`select k.detail,k.subject,u.name,k.created from kitchen_log k join users u on u.id=k.actor where k.site=${site} and k.action='count' and k.created>=${start} and k.created<${end} order by k.created desc`;
    return { ...common, stock, documents, counts, rows: [] };
  }
  const rows = await tickets(
    db,
    site,
    p,
    start,
    end,
    q.view !== 'history',
    stations,
    rights.review,
  );
  const ids = rows.map((r) => r.id),
    orders = rows.map((r) => r.orderId);
  const labels = await (
    await import('./kitchen-labels.js')
  ).kitchenLabels(db, p, [...new Set(orders)]);
  const amounts = await kitchenValues(db, [...new Set(orders)]);
  const events = await log(db, site, ids);
  const changes = await db.$queryRaw<
    { subject: string; action: string; name: string; created: Date; note: string }[]
  >`
 select e."orderId" subject,e."toStatus" action,coalesce(u.name,e."actorType") name,e."createdAt" created,e.note from order_events e left join users u on u.id=e."actorId" where e."orderId"=any(${orders}::text[])
 union all select a."targetId",a.action,coalesce(u.name,a."actorType"),a."createdAt",a.reason from audit_logs a left join users u on u.id=a."actorId" where a."propertyId"=${p} and a."targetId"=any(${ids}::text[]) and a."targetType" in ('prep_ticket','kot','kds_ticket') order by created desc`;
  const period = [site, q.shift ?? start.toISOString(), end.toISOString(), stations.join(',')].join(
    '/',
  );
  const notes = await log(db, site, [period]);
  const now = new Date();
  const grouped = new Map<string, Entry[]>();
  for (const e of events) {
    const arr = grouped.get(e.subject) ?? [];
    arr.push(e);
    grouped.set(e.subject, arr);
  }
  const history = new Map<string, typeof changes>();
  for (const e of changes) {
    const arr = history.get(e.subject) ?? [];
    arr.push(e);
    history.set(e.subject, arr);
  }
  return {
    ...common,
    notes: notes.map(({ detail, ...e }) => ({ ...e, detail: { note: detail.note } })),
    period,
    now,
    rows: rows.map((r) => {
      const actions = grouped.get(r.id) ?? [],
        stage = kitchenStage(r.stage, actions);
      const trace = [
        ...(history.get(r.id) ?? []),
        ...(r.split ? (history.get(r.orderId) ?? []) : []),
      ];
      const duration = Math.max(
        ...r.items.map(
          (i) =>
            config.find((e) => e.subject === 'sku/' + i.sku)?.detail.value ??
            config.find((e) => e.subject === 'category/' + i.categoryId)?.detail.value ??
            config.find((e) => e.subject === 'default')?.detail.value ??
            30,
        ),
      );
      const priority = actions.find((e) => e.action === 'priority')?.detail.note;
      const issue = actions.find((e) => ['issue', 'resolve'].includes(e.action));
      const chef = actions.find((e) => e.action === 'claim');
      return {
        ...r,
        labels: labels.get(r.orderId),
        items: r.items.map((i) => ({ ...i, amount: amounts.get(i.lineId)?.total ?? 0 })),
        amounts: sumValues(r.items.map((i) => amounts.get(i.lineId) ?? empty())),
        stage,
        issue: issue?.action === 'issue' ? issue.detail.note : r.issue,
        priority,
        actions,
        trace,
        chef: chef?.detail.user
          ? chef.detail.note
          : (chef?.name ??
            trace.find((e) => ['preparing', 'pos.ticket.prepare'].includes(e.action))?.name),
        ...kitchenTime(
          r.release && r.release > r.placed ? r.release : r.placed,
          r.ready ?? r.delivered ?? now,
          duration,
        ),
      };
    }),
  };
}
export async function kitchenDesk(
  db: PrismaClient,
  site: string,
  user: StaffUserData,
  lock: string | undefined,
  input: unknown,
) {
  const q = range.safeParse(input);
  check(q.success, 'Check report filters.');
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`set local jit=off`;
      return data(tx, site, user, lock, q.data);
    },
    { timeout: 20000 },
  );
}
export async function kitchenWrite(
  db: PrismaClient,
  site: string,
  user: StaffUserData,
  locked: string | undefined,
  input: unknown,
) {
  const cmd = storeCommand.safeParse(input);
  if (
    cmd.success &&
    [
      'Recipe',
      'Production',
      'Loss',
      'Count',
      'Issue',
      'Transfer',
      'Receive',
      'Substitute',
    ].includes(cmd.data.action)
  ) {
    const { rights } = await access(db, site, user, locked);
    const { action: k, values: v, id } = cmd.data;
    if (k === 'Receive') {
      permit(rights.inventory && id && cmd.data.revision);
      const [shipment] = await db.$queryRaw<
        { id: string }[]
      >`select id from store_documents where destination=${site} and id=${id} and kind='Transfer' and state='In transit' and revision=${cmd.data.revision}`;
      check(shipment, 'Refresh incoming shipments.');
    } else
      permit(
        !id &&
          rights.inventory &&
          (k === 'Recipe'
            ? rights.recipe
            : k === 'Transfer'
              ? v.source === 'shared' && v.destination === site
              : v.source === site &&
                (k === 'Production' || k === 'Substitute'
                  ? rights.production
                  : k === 'Loss'
                    ? rights.waste
                    : true)),
      );
    return storeWrite(
      db,
      (await db.outlet.findUniqueOrThrow({ where: { id: site } })).propertyId,
      user,
      true,
      cmd.data,
      site,
    );
  }
  const parsed = action.safeParse(input);
  check(parsed.success, 'Check the kitchen action and reference.');
  const b = parsed.data,
    who = user.id,
    k = b.action;
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`set local jit=off`;
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${site},383))`;
      const { o, p, rights, lock, config } = await access(tx, site, user, locked);
      const duplicate = await tx.$queryRaw<
        { id: string }[]
      >`select id from kitchen_log where id=${b.request} and site=${site} and actor=${who}`;
      if (duplicate.length) return { saved: true };
      let subject = b.subject;
      const detail: Record<string, unknown> = { note: b.note };
      if (k === 'profile') {
        permit(rights.manager && subject !== who);
        const person = (await team(tx, p, site)).find((t) => t.id === subject);
        check(
          person?.roles.includes('kitchen') && b.duty && b.permissions,
          'Select a kitchen team member and duties.',
        );
        Object.assign(detail, { station: b.station, duty: b.duty, permissions: b.permissions });
      } else if (k === 'target') {
        permit(rights.targets);
        check(
          /^(default|(sku|category)\/.+)$/.test(subject) && b.value && b.value <= 1440,
          'Choose a target from 1 to 1,440 minutes.',
        );
        detail.value = b.value;
      } else if (k === 'breakfast') {
        permit(!lock && (rights.claim || rights.production || rights.manager));
        const day = b.scope?.from ?? localToday(o.property.timeZone);
        const name = b.note.replace(/\s+/g, ' ').trim();
        check(
          name.length > 1 &&
            name.length <= 100 &&
            b.value !== undefined &&
            b.value <= 100000 &&
            day >= localToday(o.property.timeZone),
          'Enter a breakfast dish and available quantity for today or later.',
        );
        subject = day + '/' + name.toLowerCase();
        const [previous] = await log(tx, site, [subject]);
        check((previous?.id ?? 'new') === b.subject, 'Quantity changed. Refresh before saving.');
        Object.assign(detail, { note: name, value: b.value, day });
      } else if (k === 'count') {
        permit(rights.inventory);
        const balance = await tx.stockBalance.findFirst({
          where: { locationKey: site, propertyId: p, menuItemId: subject },
        });
        check(
          balance && b.value !== undefined && ['Opening', 'Closing'].includes(b.note),
          'Choose a balance, count type and physical quantity.',
        );
        Object.assign(detail, {
          value: b.value,
          expected: balance.onHand,
          variance: b.value - balance.onHand,
        });
      } else if (k === 'sign' || k === 'handover') {
        permit(k === 'sign' ? rights.review : rights.claim || rights.review);
        check(
          b.scope?.view === 'history' && b.note.length >= 4,
          'Enter the handover or verification reference.',
        );
        const report = await data(tx, site, user, locked, b.scope);
        check('period' in report && report.period, 'Choose a report period.');
        subject = report.period;
        const handover = report.notes.find((e) => e.action === 'handover');
        if (k === 'sign') {
          permit(handover && handover.actor !== who);
          check(+report.end <= Date.now(), 'Certification opens at the end of the period.');
          check(
            !report.notes.some((e) => e.action === 'sign' && e.created > handover.created),
            'Already certified.',
          );
          detail.handover = handover.id;
        }
        Object.assign(detail, {
          from: report.start,
          to: report.end,
          tickets: report.rows.length,
          snapshot: report.rows.map((r) => [
            r.id,
            r.revision,
            r.stage,
            r.items.map((i) => [i.sku, i.qty, i.status]),
          ]),
        });
      } else if (['printing', 'printed', 'uncertain', 'retry'].includes(k)) {
        permit(!lock && (rights.claim || rights.manager));
        const [notice] = await tx.$queryRaw<
          { id: string }[]
        >`select id from kitchen_log where site=${site} and id=${subject} and action in ('amend','cancel')`;
        check(notice, 'Unknown change notice.');
        const [last] = await log(tx, site, [subject]);
        if (k === 'printing') {
          if (last && last.action !== 'retry')
            throw new ConflictException('Print already reserved');
        } else if (k === 'retry') {
          permit(rights.review);
          check(
            last &&
              ['uncertain', 'printing'].includes(last.action) &&
              Date.now() - +last.created > 60000 &&
              b.note,
            'Verify the printer before retrying.',
          );
        } else permit(last?.action === 'printing' && last.actor === who);
      } else {
        const now = new Date();
        const [row] = await tickets(
          tx,
          site,
          p,
          now,
          now,
          false,
          lock ? [lock] : allStations,
          false,
          subject,
        );
        check(row, 'Ticket outside this kitchen.');
        const events = await log(tx, site, [subject]);
        const stage = kitchenStage(row.stage, events);
        check(
          !['archived', 'rejected', 'cancelled', 'voided', 'delivered'].includes(stage),
          'Ticket is already closed.',
        );
        check(!row.release || row.release <= now, 'Ticket is scheduled for later.');
        if (k === 'claim') {
          permit(rights.claim || rights.assign);
          check(['accepted', 'preparing'].includes(stage), 'Accept the ticket before claiming it.');
          const previous = events.find((e) => e.action === 'claim');
          if (previous && !rights.assign)
            throw new ConflictException('A chef has already claimed this ticket.');
          if (b.user) {
            permit(rights.assign);
            const person = (await team(tx, p, site)).find(
              (t) => t.id === b.user && t.roles.includes('kitchen'),
            );
            const profile = (await log(tx, site, [b.user])).find((e) => e.action === 'profile');
            check(
              person &&
                (!profile?.detail.station ||
                  row.items.some((i) => i.station === profile.detail.station)),
              'Choose a chef assigned to this station.',
            );
            Object.assign(detail, { user: b.user, note: person.name });
          }
        } else if (k === 'collect' || k === 'deliver') {
          permit(rights.handoff);
          check(
            k === 'collect' ? stage === 'ready' : stage === 'collected',
            'Check the current handover stage.',
          );
          check(b.note.length >= 2, 'Record the recipient or delivery reference.');
          if (k === 'collect') {
            const person = (await team(tx, p, site)).find((t) => t.id === b.user);
            check(person, 'Select who collected the meal.');
            Object.assign(detail, { user: person.id, note: person.name + ' · ' + b.note });
          }
        } else if (k === 'priority') {
          permit(rights.assign);
          check(['VIP', 'Urgent', 'Normal'].includes(b.note), 'Choose a priority.');
        } else if (k === 'resolve') {
          permit(rights.review);
          check(
            events.find((e) => ['issue', 'resolve'].includes(e.action))?.action === 'issue' &&
              b.note,
            'No outstanding kitchen issue.',
          );
        } else if (k === 'escalate') {
          permit(rights.claim);
          const minutes = Math.max(
            ...row.items.map(
              (i) =>
                ['sku/' + i.sku, 'category/' + i.categoryId, 'default']
                  .map((key) => config.find((e) => e.subject === key)?.detail.value)
                  .find(Boolean) ?? 30,
            ),
          );
          check(
            ['placed', 'accepted', 'preparing', 'waiting'].includes(row.stage) &&
              +now >= Math.max(+row.placed, Number(row.release)) + 60000 * minutes,
            'Not overdue.',
          );
          check(!events.some((e) => e.action === 'escalate'), 'Already escalated');
          detail.note = 'Preparation target exceeded';
        } else {
          permit(k === 'issue' && rights.claim);
          check(b.note.length >= 3, 'Describe the issue.');
        }
        detail.number = row.number;
      }
      await tx.$executeRaw`insert into kitchen_log(id,site,subject,actor,action,detail) values(${b.request},${site},${subject},${who},${k},${JSON.stringify(detail)}::jsonb)`;
      await tx.auditLog.create({
        data: {
          actorId: who,
          actorType: 'staff',
          propertyId: p,
          targetType: 'kitchen_operation',
          targetId: subject,
          action: 'kitchen.' + k,
          after: { site, reference: b.request },
        },
      });
      return { saved: true };
    },
    { timeout: 20000 },
  );
}
