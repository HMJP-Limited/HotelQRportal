import type { Tx } from './model.js';

type Line = {
  line: string;
  ticket: string;
  date: string;
  source: string;
  outlet: string;
  sku: string;
  name: string;
  person: string;
  duty: string | null;
  requested: number;
  actual: number;
  covered: boolean;
  price: number | null;
  expected: number;
  movements: number;
  linked: number;
  evidence: string | null;
  destination: string;
  product: string;
  stamp: Date;
  wrong: boolean;
  missing: boolean;
  tracked: boolean;
};
// Audit using the recorded split and preparation ticket. A subsequent routing
// policy edit must not transfer yesterday's drinks to a different outlet.
export async function stockIntegrity(
  tx: Tx,
  p: string,
  zone: string,
  from: string,
  through: string,
) {
  const rows = await tx.$queryRaw<Line[]>`
 with candidates as (
 select i.id line,o.number ticket,to_char(o."placedAt" at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI') as date,
 coalesce(origin."nameI18n"->>'en',origin.id) as source, o."placedAt" stamp,
 coalesce(s.destination,t.destination,o."outletId") destination,
 m.id product,m.sku,coalesce(m."baseNameI18n"->>'en',m.sku) name,m."costPriceMinor" price,m."stockTracked" tracked,
 case when o.status in ('voided','cancelled','expired') or i.status in ('cancelled','voided','rejected','unavailable') then 0 else i.quantity end expected,
 shift_drink(m,c.code) drink
 from active_orders o join outlets origin on origin.id=o."outletId"
 join order_items i on i."orderId"=o.id join outlet_menu_items x on x.id=i."outletMenuItemId"
 join menu_items m on m.id=x."menuItemId" and m."propertyId"=o."propertyId"
 left join menu_categories c on c.id=m."categoryId"
 left join lateral (select destination from split_sales where order_id=o.id and i.id=any(line_ids) order by id limit 1) s on true
 left join lateral (select destination from prep_tickets where order_id=o.id and stage<>'cancelled'
 and lines @> jsonb_build_array(jsonb_build_object('id',i.id)) order by id limit 1)t on true
 where o."propertyId"=${p} and not o."isSynthetic" and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date),
 movements as (
 select split_part("eventKey",'/',2) line, -sum(quantity)::float8 n from stock_movements
 where "propertyId"=${p} and "eventKey" like 'duty:shift/%' group by 1)
 select c.*, coalesce(d."nameI18n"->>'en',c.destination) outlet,
 coalesce(u.name,'Unassigned') person,l.shift_id duty,coalesce(l.requested,c.expected) requested,
 coalesce(l.deducted,0) actual,coalesce(l.covered,false) covered,coalesce(v.n,0)::float8 movements,
 coalesce((h.data->>'units')::float8,0) linked,h.data->>'movement' evidence,
 l.line_id is null missing, l.line_id is not null and (l.outlet_id<>c.destination or l.item_id<>c.product) wrong
 from candidates c left join shift_stock_sites z on z.property_id=${p} and z.outlet_id=c.destination
 left join hotel_controls h on h.property_id=${p} and h.kind='StockLink' and h.code=c.line and h.data->>'site'=c.destination and h.data->>'product'=c.product
 left join shift_stock_lines l on l.line_id=c.line
 left join outlets d on d.id=c.destination and d."propertyId"=${p}
 left join users u on u.id=l.staff_id left join movements v on v.line=c.line
 where l.line_id is not null or coalesce(v.n,0)<>0 or (c.drink and not c.tracked and c.stamp>=z.first_shift and c.expected>0)
 order by c.stamp,c.line`;
  const options = rows.some((r) => r.movements < r.actual && !r.evidence)
    ? await tx.$queryRaw<
        { id: string; available: number; site: string; product: string; at: Date; label: string }[]
      >`
  select m.id,b."locationKey" site,b."menuItemId" product,m."createdAt" as at,
  to_char(m."createdAt" at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI')||' · '||coalesce(m."eventKey",m.id) label,
  (-m.quantity-coalesce((select sum((h.data->>'units')::float8) from hotel_controls h where h.property_id=${p} and h.kind='StockLink' and h.data->>'movement'=m.id),0))::float8 available
  from stock_movements m join stock_balances b on b.id=m."balanceId" and b."propertyId"=m."propertyId"
  where m."propertyId"=${p} and m.kind='adjustment' and m.quantity<0 and m."eventKey" not like 'duty:%'
  and (m."createdAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date-2 and ${through}::date+2 order by m.id`
    : [];
  return rows.map((r) => {
    const units = r.actual - r.movements;
    const links =
      units > 0 && !r.evidence && !r.wrong && !r.missing && r.expected >= r.actual
        ? options
            .filter(
              (m) =>
                m.site === r.destination &&
                m.product === r.product &&
                m.available >= units &&
                Math.abs(m.at.getTime() - r.stamp.getTime()) <= 172800000,
            )
            .map(({ id, label, available }) => ({
              id,
              label: label + ' · ' + available + ' available',
              units,
            }))
        : [];

    const gap = r.covered ? 0 : r.expected - r.actual;
    const issues = [
      r.wrong && 'Source or product changed',
      r.missing && 'Missing deduction record',
      r.tracked && 'Review tracking transition',
      r.expected !== r.requested && 'Quantity changed',
      r.movements + r.linked !== r.actual && 'Movement mismatch',
      r.covered && r.actual !== 0 && 'Prior count also debited',
      gap > 0 && 'Short deduction',
      gap < 0 && 'Excess deduction',
      !r.duty && 'No matching shift',
    ].filter(Boolean) as string[];
    const cost = r.price && r.price > 0 ? r.price : null;
    return {
      ...r,
      gap,
      links,
      issues,
      cost,
      status:
        issues[0] ??
        (r.evidence ? 'Opening adjustment linked' : r.covered ? 'Covered at opening' : 'Deducted'),
    };
  });
}
