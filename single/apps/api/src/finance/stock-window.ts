import type { Prisma } from '@prisma/client';

export type StockPoint = {
  before: number | null;
  added: number | null;
  after: number | null;
  stockOutlet: string;
  sku: string;
};
// Rewind on-hand (not available-to-promise). Half-open dates match the register.
// Backfilled opening counts take effect at the first counted shift, not import time.
export async function stockWindow(
  db: Prisma.TransactionClient,
  property: string,
  locations: string[],
  orders: string[],
  start: Date,
  end: Date,
) {
  if (!orders.length || !locations.length) return new Map<string, StockPoint>();
  const rows = await db.$queryRaw<(StockPoint & { line: string })[]>`
 with sold as (
 select i.id line,coalesce(s.outlet_id,x."outletId") site,x."menuItemId" item
 from order_items i join outlet_menu_items x on x.id=i."outletMenuItemId"
 left join shift_stock_lines s on s.line_id=i.id
 where i."orderId"=any(${orders}::text[])
 ), points as (
 select distinct site,item from sold where site=any(${locations}::text[])
 ), readings as (
 select p.*,m.sku,o."nameI18n"->>'en' as "stockOutlet",
 case when first_seen<=${start} then b."onHand"-opening_delta end::int as before,
 case when first_seen<${end} then additions end::int as added,
 case when first_seen<${end} then b."onHand"-closing_delta end::int as after
 from points p join outlets o on o.id=p.site and o."propertyId"=${property}
 join menu_items m on m.id=p.item and m."propertyId"=${property}
 left join shift_stock_sites site_config on site_config.outlet_id=o.id
 left join stock_balances b on b."menuItemId"=m.id and b."locationKey"=p.site and b."propertyId"=${property}
 left join lateral (
 select coalesce(min(effective),b."updatedAt") first_seen,
 coalesce(sum(quantity) filter(where effective>=${start} and not baseline),0) opening_delta,
 -- Stock received or counted up. Releasing a sale or undoing a duplicate
 -- debit does not deliver any new units to the outlet.
 coalesce(sum(quantity) filter(where effective>=${start} and effective<${end}
   and not baseline and quantity>0 and kind in ('receive','transfer_in','adjustment','count')
   and "eventKey" not like 'duty:shift/%' and "eventKey" not like 'shift-correction26dec/%'),0) additions,
 coalesce(sum(quantity) filter(where effective>=${end}),0) closing_delta
 from (select quantity,kind,"eventKey",case when initial then site_config.first_shift else "createdAt" end effective,
 initial and site_config.first_shift<=${start} baseline
 from (select m.quantity,m.kind,m."eventKey",
 case when c.starts>=site_config.first_shift then c.effective else m."createdAt" end "createdAt",site_config.first_shift is not null and "eventKey" like 'close26dec/%' and "eventKey" not like '%/paid' initial
 from stock_movements m
 left join shift_stock_lines sl on sl.line_id=split_part(m."eventKey",'/',2) and m."eventKey" like 'duty:shift/%'
 left join order_shift_credit c on c.order_id=sl.order_id and c.property_id=m."propertyId"
 where m."balanceId"=b.id and m."propertyId"=${property}) raw) events
 ) history on true
 where b.id is not null or (site_config.outlet_id is not null and shift_drink(m,(select code from menu_categories where id=m."categoryId")))
 )
 select line,sku,"stockOutlet",before,added,after from sold join readings using(site,item)`;
  return new Map(rows.map(({ line, ...point }) => [line, point]));
}

// Keep the original sales rows for financial totals. Both rows for the same
// product share one opening, one receipt total and one expected closing count.
export function withClosingStock<
  T extends { name: string; executive: boolean; qty: number; stock?: StockPoint },
>(rows: T[]): T[] {
  const units = new Map<string, number>();
  const key = (row: T) =>
    JSON.stringify([
      row.executive ? row.name.replace(/^Internal · /, '') : row.name,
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
    const after = before === null || added === null ? null : before + added - units.get(key(row))!;
    return { ...row, stock: { ...row.stock, after } };
  });
}
