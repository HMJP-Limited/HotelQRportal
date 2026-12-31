import type { Prisma } from '@prisma/client';

import type { StockEntry } from '../reports/stock-entries.js';

export type StockPoint = {
  entries?: StockEntry[];
  before: number | null;
  added: number | null;
  after: number | null;
  stockOutlet: string;
  sku: string;
  transferredIn?: number;
  transferredOut?: number;
  returns?: number;
  damages?: number;
  adjustments?: number;
  other?: number;
  netMovement?: number;
};

type LedgerEntry = {
  id: string;
  key: string;
  kind: string;
  at: string;
  staff: string | null;
  recordedBy: string | null;
  executive: boolean | null;
  quantity: number;
};
type Evidence = {
  key: string;
  movement: string | null;
  correction: string | null;
  receipt: string | null;
  original: string | null;
  automated: boolean;
  actor: string | null;
};

function describeStock(
  point: StockPoint,
  events: LedgerEntry[],
  evidence: Map<string, Evidence>,
): StockPoint {
  if (!events.length) return point;
  const receipts = new Map(
    events.filter((e) => e.kind === 'receive' && e.quantity > 0).map((e) => [e.id, e.key]),
  );
  const stock = { ...point };
  stock.entries = events.map((e) => {
    const proof = evidence.get(e.key);
    const duty = e.key.startsWith('duty:shift/');
    const staff = e.staff ?? proof?.actor ?? (proof?.automated ? 'System' : 'Staff not recorded');
    const q = e.quantity;
    let action: string;
    if (duty) action = q > 0 ? 'Sale reversal' : e.executive ? 'Executive' : 'Sold';
    else if (
      e.kind === 'adjustment' &&
      proof?.movement === e.id &&
      proof.correction === 'receipt'
    ) {
      action = 'Receipt adjustment';
      // A linked correction changes ADDED only if the source was included
      // in this same outlet, product and time window. Keep both audit lines.
      if (
        proof.receipt &&
        proof.original &&
        receipts.get(proof.receipt) === proof.original &&
        stock.added != null
      ) {
        action = 'Receipt correction';
        if (q < 0) {
          stock.added += q;
          stock.adjustments = (stock.adjustments ?? 0) - q;
        }
      }
    } else if (
      e.kind === 'adjustment' &&
      proof?.movement === e.id &&
      proof.correction === 'flavour reclassification'
    ) {
      action = 'Reclassified';
      if (q > 0 && stock.added != null) {
        stock.added -= q;
        stock.adjustments = (stock.adjustments ?? 0) + q;
      }
    } else {
      action =
        (
          {
            receive: 'Received',
            transfer_in: 'Transfer in',
            transfer: 'Transfer out',
            transfer_out: 'Transfer out',
            waste: 'Waste',
            damage: 'Damage',
            return: 'Return',
            opening: 'Opening',
            fulfill: 'Fulfilled',
            count: 'Count',
            adjustment: 'Adjustment',
          } as Record<string, string>
        )[e.kind] ?? e.kind.replaceAll('_', ' ');
    }
    return {
      at: e.at,
      action,
      staff,
      quantity: q,
      ...(e.recordedBy ? { recordedBy: e.recordedBy } : {}),
    };
  });
  return stock;
}

// Rewind on-hand (not available-to-promise). Half-open dates match the register.
// Backfilled opening counts take effect at the first counted shift, not import time.
export async function stockWindow(
  db: Prisma.TransactionClient,
  property: string,
  locations: string[],
  orders: string[],
  start: Date,
  end: Date,
  movements?: { name: string; stock: StockPoint }[],
  inventory?: { name: string; stock: StockPoint }[],
) {
  if (!locations.length) return new Map<string, StockPoint>();
  const rows = await db.$queryRaw<
    (StockPoint & {
      net: number;
      moved: boolean;
      name: string;
      lines: string[];
      events: LedgerEntry[] | null;
    })[]
  >`
 with sold as (
 select i.id line,coalesce(s.outlet_id,x."outletId") site,x."menuItemId" item
 from order_items i join outlet_menu_items x on x.id=i."outletMenuItemId"
 left join shift_stock_lines s on s.line_id=i.id
 where i."orderId"=any(${orders}::text[])
 ), points as (
 select distinct site,item from sold where site=any(${locations}::text[])
 union
 select b."locationKey",b."menuItemId" from stock_balances b
 join shift_stock_sites cfg on cfg.outlet_id=b."locationKey"
 where ${!!movements || !!inventory} and b."propertyId"=${property} and b."locationKey"=any(${locations}::text[])
 ), readings as (
 select p.*,history.events,m.sku,coalesce(m."baseNameI18n"->>'en',m.sku) as name,
 incoming::int as "transferredIn", outgoing::int as "transferredOut", returns_qty::int as returns,
 damage::int as damages, adjustments::int as adjustments, net, moved,o."nameI18n"->>'en' as "stockOutlet",
 case when first_seen<=${start} then b."onHand"-opening_delta end::int as before,
 case when first_seen<${end} then additions end::int as added,
 case when first_seen<${end} then b."onHand"-closing_delta end::int as after
 from points p join outlets o on o.id=p.site and o."propertyId"=${property}
 join menu_items m on m.id=p.item and m."propertyId"=${property}
 left join shift_stock_sites site_config on site_config.outlet_id=o.id
 left join stock_balances b on b."menuItemId"=m.id and b."locationKey"=p.site and b."propertyId"=${property}
 left join lateral (
 with events as materialized (select raw.*,case when initial then site_config.first_shift else "createdAt" end effective,
 initial and site_config.first_shift<=${start} baseline
 from (select m.id,m.quantity,m.kind,m."eventKey",m."actorId",sl.staff_id,sl.order_id,
 case when c.starts>=site_config.first_shift then c.effective
      else coalesce((allocation.after->>'effectiveUtc')::timestamp,m."createdAt") end "createdAt",site_config.first_shift is not null and "eventKey" like 'close26dec/%' and "eventKey" not like '%/paid' initial
 from stock_movements m
 -- A receipt may belong to the incoming shift during a handover overlap.
 -- Use one audited cutover for opening, additions and closing, keeping the ledger immutable.
 left join audit_logs allocation on m.kind='receive' and allocation.id='stock.receipt_shift/'||m.id
   and allocation."propertyId"=m."propertyId" and allocation."targetId"=m.id
   and allocation."targetType"='stock_movement' and allocation.action='stock.receipt_shift'
 left join shift_stock_lines sl on sl.line_id=split_part(m."eventKey",'/',2) and m."eventKey" like 'duty:shift/%'
 left join order_shift_credit c on c.order_id=sl.order_id and c.property_id=m."propertyId"
 where m."balanceId"=b.id and m."propertyId"=${property}) raw)
 select (
   select jsonb_agg(jsonb_build_object(
     'id',e.id,'key',e."eventKey",'kind',e.kind,'quantity',e.quantity,
     'at',to_char(e.effective,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
     'staff',nullif(trim(u.name),''),'recordedBy',nullif(trim(rec.name),''),
     'executive',ord."paymentMethod"='owner_internal'
   ) order by e.effective,e.id)
   from events e
   left join duty_stock_losses loss on loss.movement_id=e.id and loss.property_id=${property} and loss.outlet_id=p.site
   left join users u on u.id=coalesce(loss.staff_id,e."actorId",e.staff_id)
     and (u."propertyId"=${property} or exists(select from role_assignments ra where ra."userId"=u.id and ra."propertyId"=${property}))
   left join users rec on rec.id=loss.recorded_by and rec.id<>loss.staff_id and rec."propertyId"=${property}
   left join orders ord on ord.id=e.order_id and ord."propertyId"=${property}
   where not e.baseline and e.effective>=${start} and e.effective<${end} and e.quantity<>0
 ) events,
 coalesce(min(effective),b."updatedAt") first_seen,
 coalesce(sum(quantity) filter(where effective>=${start} and not baseline),0) opening_delta,
 coalesce(sum(quantity) filter(where receipt),0) additions,
 coalesce(sum(quantity) filter(where receipt and kind='transfer_in'),0) incoming,
 coalesce(-sum(quantity) filter(where active and kind in ('transfer','transfer_out') and quantity<0),0) outgoing,
 coalesce(-sum(quantity) filter(where active and kind in ('waste','damage') and quantity<0),0) damage,
 coalesce(sum(quantity) filter(where active and (kind='return' or (duty and quantity>0))),0) returns_qty,
 coalesce(sum(quantity) filter(where active and not receipt and not duty and kind in ('count','adjustment')),0) adjustments,
 coalesce(sum(quantity) filter(where active),0)::int net,
 bool_or(active and quantity<>0) moved,
 coalesce(sum(quantity) filter(where effective>=${end}),0) closing_delta
 -- Net edits and reversals per shift line within each reporting interval.
 from (select *,active and quantity>0 and kind in ('receive','transfer_in','adjustment','count')
   and not duty and not correction receipt
 from (select sum(quantity) quantity, min(effective) effective,baseline,kind,duty,correction,
 min(effective)>=${start} and min(effective)<${end} and not baseline active
 from (select *, "eventKey" like 'duty:shift/%' duty, "eventKey" like 'shift-correction26dec/%' correction,
 case when "eventKey" like 'duty:shift/%' then split_part("eventKey",'/',2) else "eventKey" end movement_id
 from events) keyed
 group by movement_id,kind,baseline,duty,correction,effective>=${start},effective<${end}) grouped) classified
 ) history on true
 where b.id is not null or (site_config.outlet_id is not null and shift_drink(m,(select code from menu_categories where id=m."categoryId")))
 )
 select net,moved,array(select sold.line from sold where sold.site=readings.site and sold.item=readings.item) as lines,events,name,sku,"stockOutlet",before,added,after,"transferredIn","transferredOut",returns,damages,adjustments
 from readings where exists(select from sold where sold.site=readings.site and sold.item=readings.item) or moved or (${!!inventory} and after is not null)`;
  const points = new Map<string, StockPoint>();
  // Match audit evidence only for the returned movements. Never join an audit
  // directly into the quantity sum (more than one record may describe a movement).
  const keys = rows.flatMap(({ events }) =>
    (events ?? []).filter((e) => !e.key.startsWith('duty:shift/')).map((e) => e.key),
  );
  const evidence = keys.length
    ? await db.$queryRaw<Evidence[]>`
    select distinct on (a.after->>'eventKey') a.after->>'eventKey' as key,
      a.after->>'movement' as movement, a.after->>'correction' as correction,
      a.after->>'receiptMovement' as receipt, a.after->>'corrects' as original,
      a."actorType" in ('automation','system') as automated, nullif(trim(u.name),'') as actor
    from audit_logs a left join users u on u.id=a."actorId" and u."propertyId"=a."propertyId"
    where a."propertyId"=${property} and a."targetType"='outlet' and a."targetId"=any(${locations}::text[])
    and a.action in ('stock.receive','duty-stock.adjust','stock.adjust','stock.opening')
    and a.after->>'eventKey'=any(${keys}::text[])
    order by a.after->>'eventKey',a."createdAt" desc,a.id desc`
    : [];
  const byKey = new Map(evidence.map((e) => [e.key, e]));
  for (const { net, moved, lines, events, name, ...point } of rows) {
    const stock = describeStock(point, events ?? [], byKey);
    for (const line of lines) points.set(line, stock);
    if (moved) movements?.push({ name, stock });
    // Include untouched and zero balances only if a ledger existed during the period.
    if (stock.after !== null) inventory?.push({ name, stock: { ...stock, netMovement: net } });
  }
  return points;
}

// Keep the original sales rows for financial totals. Both rows for the same
// product share one opening, one receipt total and one expected closing count.
export function withClosingStock<
  T extends { name: string; executive: boolean; qty: number; stock?: StockPoint },
>(rows: T[]): T[] {
  const units = new Map<string, number>();
  const key = (row: T) =>
    JSON.stringify([
      row.stock?.sku || (row.executive ? row.name.replace(/^Internal · /, '') : row.name),
      row.stock?.stockOutlet,
      row.stock?.sku,
    ]);
  for (const row of rows) {
    if (!row.stock) continue;
    const product = key(row);
    units.set(product, (units.get(product) ?? 0) + row.qty);
  }
  return rows.map((row) => {
    if (!row.stock) return row;
    const { before, added } = row.stock;
    if (row.stock.returns !== undefined) {
      const { returns, transferredOut = 0, damages = 0, adjustments = 0, after } = row.stock;
      if (before === null || added === null || after === null) return row;
      // A personal sales selection can cover fewer units than the outlet ledger.
      const expected =
        before + added + returns + adjustments - units.get(key(row))! - transferredOut - damages;
      const other = after - expected;
      return { ...row, stock: { ...row.stock, other, after: expected + other } };
    }
    const after = before === null || added === null ? null : before + added - units.get(key(row))!;
    return { ...row, stock: { ...row.stock, after } };
  });
}
