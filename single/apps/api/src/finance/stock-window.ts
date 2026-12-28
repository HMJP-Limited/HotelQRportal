import type { Prisma } from '@prisma/client';

export type StockPoint = {
  before: number | null;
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
 case when first_seen<${end} then b."onHand"-closing_delta end::int as after
 from points p join outlets o on o.id=p.site and o."propertyId"=${property}
 join menu_items m on m.id=p.item and m."propertyId"=${property}
 left join shift_stock_sites site_config on site_config.outlet_id=o.id
 left join stock_balances b on b."menuItemId"=m.id and b."locationKey"=p.site and b."propertyId"=${property}
 left join lateral (
 select coalesce(min(effective),b."updatedAt") first_seen,
 coalesce(sum(quantity) filter(where effective>=${start} and not baseline),0) opening_delta,
 coalesce(sum(quantity) filter(where effective>=${end}),0) closing_delta
 from (select quantity,case when initial then site_config.first_shift else "createdAt" end effective,
 initial and site_config.first_shift<=${start} baseline
 from (select quantity,"createdAt",site_config.first_shift is not null and "eventKey" like 'close26dec/%' and "eventKey" not like '%/paid' initial
 from stock_movements where "balanceId"=b.id and "propertyId"=${property}) raw) events
 ) history on true
 where b.id is not null or (site_config.outlet_id is not null and shift_drink(m,(select code from menu_categories where id=m."categoryId")))
 )
 select line,sku,"stockOutlet",before,after from sold join readings using(site,item)`;
  return new Map(rows.map(({ line, ...point }) => [line, point]));
}
