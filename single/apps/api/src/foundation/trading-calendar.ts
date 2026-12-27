import type { Tx } from './model.js';
export type TradingDay = {
  outlet: string;
  name: string;
  day: string;
  status: string;
  variance: number;
  activity: boolean;
  verified: boolean;
  revision: string;
};
export function tradingCalendar(tx: Tx, p: string, zone: string, from: string, through: string) {
  return tx.$queryRaw<TradingDay[]>`
with dates as(select ${from}::date+i as d from generate_series(0,${through}::date-${from}::date)i),
activity as (
 select "outletId" site,("placedAt" at time zone 'UTC' at time zone ${zone})::date d from active_orders where "propertyId"=${p} and not "isSynthetic"
 union all select o."outletId",(coalesce(t."capturedAt",t."createdAt") at time zone 'UTC' at time zone ${zone})::date from payments t join active_orders o on o.id=t."orderId" where o."propertyId"=${p} and not o."isSynthetic"
 union all select o."outletId",(c."collectedAt" at time zone 'UTC' at time zone ${zone})::date from cash_collections c join active_orders o on o.id=c."orderId" where o."propertyId"=${p} and not o."isSynthetic"
 union all select o."outletId",(c."createdAt" at time zone 'UTC' at time zone ${zone})::date from cash_payouts c join active_orders o on o.id=c."orderId" where o."propertyId"=${p} and not o."isSynthetic"
 union all select o."outletId",(m."requestedAt" at time zone 'UTC' at time zone ${zone})::date from manager_action_requests m join active_orders o on o.id=m."orderId" where o."propertyId"=${p} and not o."isSynthetic"
 union all select s.destination,(o."placedAt" at time zone 'UTC' at time zone ${zone})::date from split_sales s join active_orders o on o.id=s.order_id where o."propertyId"=${p} and not o."isSynthetic"
 union all select location,(created at time zone ${zone})::date from store_effective24 where property_id=${p}
 union all select "outletId","incurredOn" from expenses where "propertyId"=${p}
 union all select outlet_id,(created at time zone ${zone})::date from active_owner_orders where property_id=${p}
 union all select b."locationKey",(m."createdAt" at time zone 'UTC' at time zone ${zone})::date from stock_movements m join stock_balances b on b.id=m."balanceId" where m."propertyId"=${p}
 union all select outlet_id,(recorded_at at time zone ${zone})::date from duty_stock_losses where property_id=${p}
), used as (select distinct site,d from activity where d between ${from}::date and ${through}::date)
select o.id outlet,coalesce(o."nameI18n"->>'en',o.id) name,t.d::text as day,coalesce(b.status,'missing') status,coalesce(b."varianceMinor",0) variance,u.site is not null activity,
h.id is not null and u.site is null and b.id is null verified,coalesce(b."updatedAt"::text,'') revision
from dates t cross join outlets o left join business_days b on b."propertyId"=${p} and b."outletId"=o.id and b."businessDate"=t.d
left join used u on u.site=o.id and u.d=t.d
left join hotel_controls h on h.property_id=${p} and h.kind='NoTrade' and h.code=o.id||'/'||t.d::text
where o."propertyId"=${p} and (o.status='active' or b.id is not null or u.site is not null) order by t.d,name`;
}
