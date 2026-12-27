import type { Tx } from './model.js';
// Bucket a late adjustment with the original service day. Compare lifetime
// recognised VAT, including reversals, rather than two unrelated date windows.
export function closeBlocks(tx: Tx, p: string, zone: string, from: string, through: string) {
  return tx.$queryRaw<{ day: string; outlet: string; reason: string; ref: string }[]>`
 with bills as (
 select o.id,o.number,o."outletId" outlet,(o."placedAt" at time zone 'UTC' at time zone ${zone})::date d,
 o.status,c.net_tax,c.due,cardinality(c.issues) issues from order_financial_checks c join active_orders o on o.id=c.id
 where o."propertyId"=${p} and not o."isSynthetic" and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date),
 vat as (select coalesce(m."orderId",split_part(e.event,'/',2)) bill,sum(case when e.credit='VAT payable' then e.amount when e.debit='VAT payable' then -e.amount else 0 end) n
 from store_effective24 e left join manager_action_requests m on e.event='adjust/'||m.id and m."propertyId"=e.property_id
 where e.property_id=${p} and (e.event like 'sale/%' or e.event like 'adjust/%') group by 1)
 select d::text as day,outlet,case when status not in ('completed','delivered','completed_with_comp') then 'Service pending'
 when issues>0 then 'Bill calculation' when net_tax<>coalesce(n,0) then 'VAT difference' else 'Guest balance' end reason,number ref
 from bills left join vat on bill=id where status not in ('completed','delivered','completed_with_comp') or issues>0 or net_tax<>coalesce(n,0) or due>0
 union all select b."businessDate"::date::text,b."outletId",'Till deposit',t."registerName"
 from till_shifts t join business_days b on b.id=t."businessDayId" where b."propertyId"=${p} and b."businessDate" between ${from}::date and ${through}::date
 and t."closedAt" is not null and t."countedMinor"-t."openingMinor">coalesce((select sum(a.amount) from store_allocations26 a where a.property_id=${p} and a.shift_id=t.id),0)
 and not exists(select from store_bank25 a where a.property_id=${p} and a.shift_id=t.id)
 union all select data->>'day',data->>'location',data->>'problem',code from hotel_controls where property_id=${p} and kind='BankIssue' and data->>'state'='Open' and data->>'day' between ${from} and ${through}
 order by 1,2,3,4`;
}
