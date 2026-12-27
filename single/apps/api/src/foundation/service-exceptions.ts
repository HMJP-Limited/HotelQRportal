import type { Tx } from './model.js';

// Operational timers are independent of the payment state and the trading day close.
export async function serviceExceptions(
  tx: Tx,
  property: string,
  zone: string,
  from: string,
  through: string,
  minutes: number,
) {
  return tx.$queryRaw<
    {
      id: string;
      at: string;
      site: string | null;
      ref: string;
      status: string;
      info: string;
      token: string;
      age: number;
      late: boolean;
    }[]
  >`
 with bills as (
   select id,number,"outletId",status,"releaseAt" at time zone 'UTC' released,
     "placedAt" at time zone 'UTC' placed
   from active_orders where "propertyId"=${property} and not "isSynthetic"
   and ("placedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date
 ), work(id,site,ref,status,info,token,since,target) as (
 select 'prep/'||t.id,t.destination,o.number,
   case when t.stage='issue' then 'Station issue' when t.print_state='failed' then 'Print failed'
   when t.stage='waiting' then 'Awaiting acknowledgement' when t.stage='ready' then 'Awaiting pickup' else 'In preparation' end,
   concat_ws(' · ',t.section,t.stage,'Print '||t.print_state,case when t.stage='issue' then 'Resolve at station' end),
   concat_ws('/',t.revision,t.updated,t.print_state),
   greatest(o.released,coalesce(t.ready_at,t.accepted_at,t.waiting_since,t.updated)),
   case when t.stage='issue' or t.print_state='failed' then 0 when t.stage='waiting' then 5 else ${minutes}::int end
 from bills o join prep_tickets t on t.order_id=o.id
 where t.archived_at is null and t.stage<>'cancelled' and coalesce(o.released,o.placed)<=now()
 and o.status in ('placed','accepted','preparing','ready')
 union all
 select 'portion/'||s.id,s.destination,o.number,'Unassigned portion',s.section||' · Check receiving outlet',s.version::text,greatest(o.released,o.placed),5
 from bills o join split_sales s on s.order_id=o.id where s.staff_id is null and cardinality(s.line_ids)>0
 and o.status in ('placed','accepted','preparing','ready') and coalesce(o.released,o.placed)<=now()
 union all
 select 'delivery/'||d.id,o."outletId",o.number,'Delivery '||d.status,d.type||' · Check resolution and adjustment',d."updatedAt"::text,d."createdAt" at time zone 'UTC',case when d.status='failed' then 0 else ${minutes}::int end
 from bills o join delivery_exceptions d on d."orderId"=o.id where d.status in ('pending','failed')
 union all
 select 'proof/'||d.id,o."outletId",o.number,case when d."expiresAt" <= now() at time zone 'UTC' then 'Proof expired' else 'Proof pending' end,
 'Check delivery evidence before confirming',d."updatedAt"::text,d."createdAt" at time zone 'UTC',case when d."expiresAt" <= now() at time zone 'UTC' then 0 else ${minutes}::int end
 from bills o join delivery_proofs d on d."orderId"=o.id where d.status='pending' and o.status not in ('cancelled','expired','voided')
 union all
 select 'meal/'||b."serviceDate"||'/'||b."roomId"||'/'||n,null,'Room '||r.number,
 'Breakfast '||(e->>'status'),'Service day '||b."serviceDate"||' · Check breakfast register',b.revision::text,
 coalesce((e->>'at')::timestamptz,b."updatedAt"),case when b."serviceDate"<(now() at time zone ${zone})::date then 0 else ${minutes}::int end
 from breakfast_register b join rooms r on r.id=b."roomId" and r."propertyId"=b."propertyId"
 cross join lateral jsonb_array_elements(b.entries) with ordinality as q(e,n)
 where b."propertyId"=${property} and b."serviceDate" between ${from}::date and ${through}::date
 and e->>'status' in ('waiting','pending','requested','ready')
 )
 select id,site,ref,status,info,token,to_char(since at time zone ${zone},'YYYY-MM-DD HH24:MI') as at,
 greatest(0,floor(extract(epoch from now()-since)/60))::float8 age,now()>=since+target*interval '1 min' late
 from work order by late desc,since,id`;
}
