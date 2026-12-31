import { billPayments, billPaymentState, dueOnBill } from '../finance/bill-balance.js';
import type { Prisma } from '@prisma/client';
import type { StaffGrant } from '@hotelqr/contracts';
import { splitRoutes } from './pos-operations.js';
type Role = { role: string; outletId?: string | null };
type Row = {
  area: string;
  ref: string;
  site: string;
  detail: string;
  action: string;
  urgent?: boolean;
  at?: Date | null;
  owner?: string | null;
};
export async function dutyBoard(
  tx: Prisma.TransactionClient,
  p: string,
  roles: Role[],
  tasks: StaffGrant[],
  blind: boolean,
  start: Date,
  end: Date,
  now: Date,
  today: string,
) {
  const supervisor = roles.some((r) => r.role === 'supervisor'),
    keeper = roles.some((r) => r.role === 'stock_keeper');
  if (!supervisor && !keeper && !tasks.some((g) => g.tasks.some((t) => t.startsWith('duty.'))))
    return;
  const sites = await tx.$queryRaw<
    { id: string; name: string; enabled: boolean }[]
  >`select o.id,o."nameI18n"->>'en' name,coalesce(c.enabled,false) enabled from outlets o left join outlet_stock_controls c on c.property_id=o."propertyId" and c.outlet_id=o.id where o."propertyId"=${p} and o.status='active' order by name`;
  function scope(key: string, base = '') {
    const matches = [
      ...roles.filter((r) => r.role === base),
      ...tasks.filter((g) => g.propertyId === p && g.tasks.some((t) => t === 'duty.' + key)),
    ];
    return sites
      .filter((s) => matches.some((r) => !r.outletId || r.outletId === s.id))
      .map((s) => s.id);
  }
  const service = scope('service', 'supervisor'),
    bills = scope('bills'),
    stock = blind ? [] : scope('stock', 'stock_keeper'),
    lots = blind ? [] : scope('lots'),
    counts = blind ? [] : scope('counts'),
    moves = blind ? [] : scope('transfers');
  const rows: Row[] = [],
    scores: { label: string; pass: number; total: number; goal: number }[] = [];
  const add = (r: Row[]) => {
    for (const x of r) rows.push(x);
  };
  const areas: string[] = [];
  if (service.length) {
    areas.push('Coverage', 'Handover', 'Preparation', 'Requests', 'Urgent support');
    areas.push('Terminals');
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Terminals' area,coalesce(d.terminal->>'name',right(d.id,6)) ref,o."nameI18n"->>'en' site,t."seenAt" at,concat(coalesce(t.version,'Unknown version'),' · ',coalesce(t.status,'No check-in'),' · Local outbox unverified') detail,case when t."seenAt" is null or t."seenAt"<now()-interval '15 minutes' then 'Check connection and local queue' when coalesce(d.terminal->>'printer','')='' then 'Verify printer' else 'Monitor' end action,t."seenAt" is null or t."seenAt"<now()-interval '15 minutes' urgent from staff_devices d join outlets o on o.id=d.terminal->>'outletId' left join pos_updates t on t."deviceId"=d.id where d."propertyId"=${p} and o.id=any(${service}::text[]) and d.platform='windows' and d.status='approved'`,
    );
    const shifts = await tx.$queryRaw<
      {
        id: string;
        site: string;
        owner: string;
        role: string;
        origin: string;
        signed: boolean;
        relief: string | null;
        from: Date;
        until: Date;
        accepted: boolean;
      }[]
    >`select s.id,coalesce(o."nameI18n"->>'en','Hotel') site,u.name owner,s.role,s.origin,u."lastAuthenticatedAt" between s."startsAt" and s."endsAt" as signed,(select v.name from staff_shifts n join users v on v.id=n."userId" where n."propertyId"=s."propertyId" and n."outletId" is not distinct from s."outletId" and n.role=s.role and n.status<>'cancelled' and v.status='active' and not v."isTestAccount" and n."userId"<>s."userId" and n."startsAt" between s."endsAt"-interval '30 minutes' and s."endsAt"+interval '30 minutes' order by n."startsAt" limit 1) relief,s."startsAt" as "from",s."endsAt" as until,exists(select from staff_desk_items h where h.property_id=${p} and h.kind='handover' and h.shift_id=s.id and h.outlet_id=any(${service}::text[]) and h.status in ('acknowledged','resolved')) accepted
 from staff_shifts s join users u on u.id=s."userId" left join outlets o on o.id=s."outletId" where s."propertyId"=${p} and not u."isTestAccount" and s.status<>'cancelled' and (s."outletId"=any(${service}::text[]) or (s."outletId" is null and ${roles.some((r) => r.role === 'supervisor' && !r.outletId) || tasks.some((g) => !g.outletId && g.tasks.includes('duty.service'))})) and s."startsAt"<${end} and s."endsAt">${start} order by s."startsAt"`;
    for (const s of shifts) {
      const active = s.from <= now && s.until > now,
        login = s.origin === 'staff_login' || s.signed,
        ending = active && +s.until - +now <= 1800000;
      rows.push({
        area: 'Coverage',
        ref: s.role === 'supervisor' ? 'Duty supervisor' : s.role || 'Shift',
        site: s.site,
        owner: s.owner,
        at: s.until,
        detail: `${login ? 'Login recorded' : 'Planned · attendance unverified'} · ${s.from.toISOString()} · Relief ${s.relief || 'unconfirmed'}`,
        action: ending
          ? 'Arrange relief'
          : active && !login
            ? 'Confirm attendance'
            : active
              ? 'On duty'
              : s.from > now
                ? 'Confirm cover'
                : s.accepted
                  ? 'Handover accepted'
                  : 'Check handover',
        urgent: ending || (active && !login && +now - +s.from > 300000),
      });
    }
    for (const site of sites.filter((s) => service.includes(s.id)))
      if (
        !shifts.some(
          (s) =>
            s.site === site.name && (now < start || now >= end || (s.from <= now && s.until > now)),
        )
      )
        rows.push({
          area: 'Coverage',
          ref: 'No confirmed outlet cover',
          site: site.name,
          detail: 'Check hotel-wide cover',
          action: 'Confirm staffing',
          urgent: true,
        });
    const leads = shifts.filter((s) => s.role === 'supervisor' && s.until <= now);
    scores.push({
      label: 'Supervisor shifts with accepted handover',
      pass: leads.filter((s) => s.accepted).length,
      total: leads.length,
      goal: 100,
    });
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Handover' area,left(h.id,8) ref,o."nameI18n"->>'en' site,u.name owner,h.created at,h.status detail,case when h.status='acknowledged' then 'Verify completion' when h.created<now()-interval '15 minutes' then 'Escalate to relief' else 'Request acceptance' end action,h.urgent or h.created<now()-interval '15 minutes' urgent from staff_desk_items h join outlets o on o.id=h.outlet_id left join users u on u.id=h.assignee where h.property_id=${p} and h.outlet_id=any(${service}::text[]) and h.kind='handover' and h.status in ('open','acknowledged','pending','offered')`,
    );
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Preparation' area,o.number ref,a."nameI18n"->>'en' site,min(t.waiting_since) at,string_agg(distinct concat(b."nameI18n"->>'en',' · ',t.section,' · ',t.stage,' · print ',t.print_state),', ') detail,case when min(t.waiting_since)<now()-interval '10 minutes' then 'Escalate' when min(t.waiting_since)<now()-interval '5 minutes' then 'Follow up' else 'Monitor' end action,min(t.waiting_since)<now()-interval '5 minutes' urgent from prep_tickets t join active_orders o on o.id=t.order_id join outlets a on a.id=o."outletId" join outlets b on b.id=t.destination where o."propertyId"=${p} and (o."outletId"=any(${service}::text[]) or t.destination=any(${service}::text[])) and not o."isSynthetic" and t.archived_at is null and t.stage not in ('cancelled','ready','completed') and o.status not in ('cancelled','voided','expired','refunded') group by o.id,o.number,a.id`,
    );
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Requests' area,r.type ref,o."nameI18n"->>'en' site,u.name owner,r."createdAt" at,concat(r."serviceTeam",' · ',r.status) detail,case when u.id is null then 'Dispatch' else 'Verify service' end action,r."escalatedAt" is not null urgent from service_requests r join outlets o on o.id=r."outletId" left join users u on u.id=r."assignedStaffId" where r."propertyId"=${p} and r."outletId"=any(${service}::text[]) and r.status in ('open','claimed')`,
    );
    const tickets = await tx.$queryRaw<
      (Row & { met: boolean; period: boolean; open: boolean })[]
    >`select 'Urgent support' area,t.number::text ref,o."nameI18n"->>'en' site,u.name owner,t.created at,t.category detail,case when e.first is null then 'Acknowledge' else 'Follow up' end action,e.first is null urgent,e.first<=t.created+interval '5 minutes' met,t.created>=${start} and t.created<${end} period,t.state not in ('closed','resolved') as open from service_tickets t join outlets o on o.id=t.outlet left join users u on u.id=t.assignee left join lateral(select min(sent) as first from service_events where ticket=t.id and author<>t.requester and kind in ('reply','claim','accept','resolve')) e on true where t.property=${p} and t.outlet=any(${service}::text[]) and t.priority='Urgent' and (t.state not in ('closed','resolved') or t.created>=${start} and t.created<${end})`;
    add(tickets.filter((t) => t.open));
    scores.push({
      label: 'Urgent response within 5 min',
      pass: tickets.filter((t) => t.period && t.met).length,
      total: tickets.filter((t) => t.period).length,
      goal: 95,
    });
  }
  if (bills.length) {
    areas.push('Settlement');
    const flags = await tx.$queryRaw<{ id: string; review: boolean; late: boolean }[]>`
    with activity as (
      select o.id,o."placedAt",
       exists(select from paid_order_reversals v where v.order_id=o.id and v.state='pending') or
       exists(select from transaction_reviews t where t."orderId"=o.id and t.status='pending') as review,
       greatest((select max(coalesce("paidAt","capturedAt")) from payments where "orderId"=o.id and status in ('captured','refund_pending','refund_unknown','refund_initiating')),
                (select max("collectedAt") from cash_collections where "orderId"=o.id)) as collected
      from active_orders o where o."propertyId"=${p} and o."outletId"=any(${bills}::text[]) and not o."isSynthetic"
      and o."paymentMethod"<>'owner_internal' and o.status not in ('cancelled','voided','expired','refunded','cart_pending')
    ) select id,review,coalesce(collected>=${end} or ("placedAt"<${start} and collected>=${start}),false) late
      from activity where review or ("placedAt">=${start} and "placedAt"<${end}) or ("placedAt"<${start} and collected>=${start} and collected<${end})`;
    const byId = new Map(flags.map((x) => [x.id, x]));
    const orders = await tx.order.findMany({
      where: { propertyId: p, outletId: { in: bills }, id: { in: [...byId.keys()] } },
      select: {
        ...billPayments,
        id: true,
        outletId: true,
        placedAt: true,
        number: true,
        status: true,
        paymentMethod: true,
        currency: true,
        totalMinor: true,
      },
    });
    for (const o of orders) {
      const due = dueOnBill(o),
        state = billPaymentState(o, due),
        flag = byId.get(o.id)!;
      const actions = [
        flag.review && 'Review request',
        state === 'paid' && o.status === 'placed' && 'Confirm delivery',
        flag.late && 'Verify late payment',
        due > 0 && 'Check balance',
      ].filter(Boolean);
      if (actions.length)
        rows.push({
          area: 'Settlement',
          ref: o.number,
          site: sites.find((s) => s.id === o.outletId)!.name,
          at: o.placedAt,
          detail: [o.status, state, o.currency + ' ' + (due / 100).toFixed(2) + ' due'].join(' · '),
          urgent: true,
          action: actions.join(' · '),
        });
    }
  }

  const stores = await tx.$queryRaw<
    { id: string; name: string }[]
  >`select id,name from store_locations where property_id=${p}`;
  const extra = ['shared', ...stores.map((x) => x.id)];
  const names = new Map(
    [...sites, ...stores, { id: 'shared', name: 'Shared stock' }].map((s) => [s.id, s.name]),
  );
  for (const [key, ids] of Object.entries({ stock, lots, transfers: moves }))
    if (
      !blind &&
      (tasks.some((g) => !g.outletId && g.tasks.some((t) => t === 'duty.' + key)) ||
        (key === 'stock' && roles.some((r) => r.role === 'stock_keeper' && !r.outletId)))
    )
      ids.push(...extra);
  const inbound = new Map<string, number>();
  if (moves.length) {
    areas.push('Deliveries');
    const docs = await tx.$queryRaw<
      {
        number: string;
        source: string;
        destination: string;
        kind: string;
        state: string;
        updated: Date;
        owner: string;
        item: string;
        qty: string;
        actual: string;
        due: string;
        lines: string;
      }[]
    >`select d.number::text,d.source,d.destination,d.kind,d.state,d.updated,u.name owner,d.item,d.data->>'qty' qty,d.data->>'actual' actual,d.data->>'due' due,d.data->>'lineItems' lines from store_documents d left join users u on u.id=d.author where d.property_id=${p} and d.kind in ('Order','Transfer','Shipment','Purchase') and (d.source=any(${moves}::text[]) or d.destination=any(${moves}::text[])) and d.state not in ('Rejected','Closed','Cancelled','Received','Matched') order by d.updated`;
    for (const d of docs) {
      const to = d.destination || d.source;
      const lines: { item: string; sku?: string; qty: number; sent?: number; received?: number }[] =
        d.lines
          ? JSON.parse(d.lines)
          : [{ item: d.item, qty: Number(d.qty), received: Number(d.actual) }];
      for (const l of lines) {
        const pending = Math.max(0, (l.sent ?? l.qty) - (l.received ?? 0));
        if (moves.includes(to) && ['In transit', 'Ordered', 'Part received'].includes(d.state))
          inbound.set(to + l.item, (inbound.get(to + l.item) ?? 0) + pending);
        const late = !!d.due && d.due.slice(0, 10) < today;
        rows.push({
          area: 'Deliveries',
          ref: 'ST-' + d.number + ' · ' + (l.sku || d.kind),
          site: [d.source, d.destination]
            .filter(Boolean)
            .map((x) => (moves.includes(x) ? names.get(x) : 'Partner'))
            .join(' → '),
          detail: `${d.state} · Qty ${l.qty} · Sent ${l.sent ?? (d.state === 'In transit' ? l.qty : '—')} · Received ${l.received ?? 0} · Due ${d.due || 'unconfirmed'}`,
          at: d.updated,
          owner: d.owner,
          action:
            d.state === 'Discrepancy'
              ? 'Quarantine & investigate'
              : late
                ? 'Escalate delay'
                : d.state === 'In transit'
                  ? 'Independent receipt'
                  : 'Check document',
          urgent: late || d.state === 'Discrepancy',
        });
      }
    }
  }
  if (stock.length) {
    areas.push('Locations', 'Availability');
    const routes = (await splitRoutes(tx, p)).rules;
    const balances = await tx.$queryRaw<
      {
        item: string;
        name: string;
        sku: string;
        unit: string;
        site: string;
        available: number;
        held: number;
        reserved: number;
        active: boolean;
        min: number | null;
        target: number | null;
        pack: number;
        at: Date;
      }[]
    >`select b."menuItemId" item,coalesce(b.product,b.sku,'Unknown') name,b.sku,i."stockUnit" unit,b."locationKey" site,b."onHand"-b.reserved available,b."onHand" held,b.reserved,i."isActive" active,r.minimum min,r.target,r.pack,b."updatedAt" at from operational_balances b left join menu_items i on i.id=b."menuItemId" and i."propertyId"=${p} left join store_rules r on r.property_id=${p} and r.item=b."menuItemId" and r.location=b."locationKey" where b."propertyId"=${p} and b."locationKey"=any(${stock}::text[]) order by available,name`;
    const current = roles.find((r) => r.role === 'stock_keeper' && r.outletId)?.outletId;
    const route = routes.find((x) => x.source === current);
    const rank = (x: string) =>
      x === current ? 0 : route && (route.food === x || route.drinks === x) ? 1 : 2;
    for (const id of stock.sort((a, b) => rank(a) - rank(b))) {
      const site = names.get(id)!,
        local = balances.filter((b) => b.site === id),
        rule = routes.find((r) => r.source === id),
        supply = [
          ...new Set(
            [rule?.drinks, rule?.food].filter(
              (v): v is string => !!v && v !== id && stock.includes(v),
            ),
          ),
        ];
      rows.push({
        area: 'Locations',
        site,
        ref:
          rank(id) === 0
            ? 'Assigned outlet'
            : rank(id) === 1
              ? 'Supplying outlet'
              : local.length
                ? 'Stockholding'
                : supply.length
                  ? 'Supplied'
                  : 'Unconfirmed',
        detail: `${local.length} positions · ${local.filter((b) => b.available <= 0).length} unavailable · ${local.filter((b) => b.min === null).length} without rules`,
        action: supply.length
          ? 'Supply · ' + supply.map((v) => names.get(v)).join(', ')
          : local.length
            ? 'Review levels'
            : 'Verify mapping',
        urgent: !local.length && !supply.length,
      });
      for (const b of local) {
        const due = inbound.get(id + b.item) ?? 0;
        const need =
          moves.includes(id) && b.target !== null && b.min !== null && b.available <= b.min
            ? Math.ceil(Math.max(0, b.target - b.available - due) / Math.max(1, b.pack)) *
              Math.max(1, b.pack)
            : 0;
        const source =
          need &&
          balances.find(
            (v) =>
              v.site !== id && v.item === b.item && v.min !== null && v.available - v.min >= need,
          );
        const action =
          !b.sku || !b.item
            ? 'Link SKU'
            : !b.active
              ? 'Review inactive item'
              : b.min === null
                ? 'Set min & target'
                : !moves.includes(id) && b.available <= b.min
                  ? 'Check inbound first'
                  : source
                    ? 'Transfer ' + need + ' from ' + names.get(source.site)
                    : need
                      ? 'Review purchase · ' + need
                      : due
                        ? 'Track delivery'
                        : 'Monitor';
        rows.push({
          area: 'Availability',
          ref: b.name + ' · ' + (b.sku || '—'),
          site,
          at: b.at,
          detail: `${b.available} ${b.unit || 'units'} available · ${b.held} held · ${b.reserved} reserved · Min ${b.min ?? '—'} / target ${b.target ?? '—'} · Inbound ${moves.includes(id) ? due : 'unknown'}`,
          action,
          urgent: b.available <= (b.min ?? 0) || !b.active || !b.sku,
        });
      }
    }
  }
  if (lots.length) {
    areas.push('Expiry', 'Losses');
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Expiry' area,concat(b.product,' · ',l.lot) ref,b.location site,concat(l.remaining,' left · ',l.expires::text) detail,case when l.expires<${today}::date then 'Quarantine' when l.expires<=${today}::date+7 then 'Use first · 7 days' when l.expires<=${today}::date+14 then '14 days' else '30 days' end action,l.expires<=${today}::date+7 urgent from sku_lots l join operational_balances b on b.id=l.balance_id and b."propertyId"=l.property_id where l.property_id=${p} and b."locationKey"=any(${lots}::text[]) and l.remaining>0 and l.expires<=${today}::date+30 order by l.expires`,
    );
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Losses' area,l.name ref,o."nameI18n"->>'en' site,concat(quantity,' ',unit,' · ',reason) detail,recorded_at at,'Verify evidence' action,count(*) over(partition by outlet_id,item_id)>1 urgent from duty_stock_losses l join outlets o on o.id=l.outlet_id where l.property_id=${p} and outlet_id=any(${lots}::text[]) and recorded_at>=${start} and recorded_at<${end}`,
    );
  }
  if (counts.length) {
    areas.push('Counts', 'Variance', 'Deductions');
    const checks = await tx.$queryRaw<
      (Row & { done: boolean })[]
    >`select 'Counts' area,phase.key ref,o."nameI18n"->>'en' site,u.name owner,coalesce(c.recorded_at,phase.due) at,case when c.phase is null then 'Missing evidence' else 'Recorded' end detail,case when c.phase is null then 'Confirm count' else 'Review' end action,c.phase is null urgent,c.phase is not null done from staff_shifts s join users u on u.id=s."userId" join outlet_stock_controls k on k.property_id=s."propertyId" and k.enabled and k.outlet_id=s."outletId" join outlets o on o.id=k.outlet_id cross join lateral(values('opening',s."startsAt"),('closing',s."endsAt")) phase(key,due) left join duty_stock_counts c on c.shift_id=s.id and c.property_id=k.property_id and c.outlet_id=k.outlet_id and c.phase=phase.key where s."propertyId"=${p} and k.outlet_id=any(${counts}::text[]) and s.status<>'cancelled' and not u."isTestAccount" and phase.due>=${start} and phase.due<${end} and phase.due<=now() and exists(select from role_assignments a where a."propertyId"=${p} and a."userId"=u.id and a.role in ('cashier','stock_keeper') and (a."outletId" is null or a."outletId"=k.outlet_id))`;
    add(checks);
    scores.push({
      label: 'Outlet count events due',
      pass: checks.filter((x) => x.done).length,
      total: checks.length,
      goal: 100,
    });
    const diffs = await tx.$queryRaw<
      Row[]
    >`select 'Variance' area,l->>'name' ref,o."nameI18n"->>'en' site,c.recorded_at at,concat('Expected ',l->>'expected',' · Physical ',l->>'quantity',' · Difference ',l->>'variance') detail,'Independent recount' action,(l->>'variance')::numeric<>0 urgent from duty_stock_counts c join outlets o on o.id=c.outlet_id cross join lateral jsonb_array_elements(c.details->'lines') l where c.property_id=${p} and c.outlet_id=any(${counts}::text[]) and c.recorded_at>=${start} and c.recorded_at<${end} and l->>'variance' is not null`;
    add(diffs.filter((x) => x.urgent));
    scores.push({
      label: 'Exact product counts',
      pass: diffs.filter((x) => !x.urgent).length,
      total: diffs.length,
      goal: 98,
    });
    add(
      await tx.$queryRaw<
        Row[]
      >`select 'Deductions' area,a.number ref,o."nameI18n"->>'en' site,l.updated_at at,concat('Requested ',l.requested,' · Deducted ',l.deducted) detail,'Check ledger · do not repost' action,true urgent from shift_stock_lines l join active_orders a on a.id=l.order_id join outlets o on o.id=l.outlet_id where a."propertyId"=${p} and l.outlet_id=any(${counts}::text[]) and not l.covered and l.requested<>l.deducted and l.updated_at>=${start} and l.updated_at<${end}`,
    );
  }
  return { supervisor, keeper, blind, areas, rows, scores };
}
