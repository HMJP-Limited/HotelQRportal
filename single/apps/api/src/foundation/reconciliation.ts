import type { Tx } from './model.js';

// Include earlier placements recognised in this period and frozen postings.
// Never substitute a recalculated amount for a historical journal entry.
export async function postings(tx: Tx, p: string, zone: string, from: string, through: string) {
  return tx.$queryRaw<
    {
      bill: string;
      reference: string;
      outlet: string;
      gross: number;
      adjustment: number;
      tax: number;
      first: string;
      last: string;
    }[]
  >`
with entries as (
 select coalesce(m."orderId",case when e.event like 'sale/%' then split_part(e.event,'/',2) end,'event-'||e.event) as bill,
 e.reference,coalesce(u."nameI18n"->>'en',e.location) outlet,
 (e.created at time zone ${zone})::date as day,
 case when e.event like 'sale/%' then e.amount else 0 end gross,
 case when e.event like 'adjust/%' then e.amount else 0 end adjustment,
 case when e.credit='VAT payable' then e.amount else 0 end tax
 from store_effective24 e left join manager_action_requests m on e.event='adjust/'||m.id and m."propertyId"=e.property_id
 left join outlets u on u.id=e.location and u."propertyId"=e.property_id
 where e.property_id=${p} and (e.event like 'sale/%' or e.event like 'adjust/%')
 and (e.created at time zone ${zone})::date between ${from}::date and ${through}::date)
 select bill,reference,outlet,sum(gross)::float8 gross,sum(adjustment)::float8 adjustment,sum(tax)::float8 tax,
 min(day)::text first,max(day)::text last from entries group by bill,reference,outlet order by bill,reference,outlet`;
}
export async function tills(tx: Tx, p: string, from: string, through: string) {
  return tx.$queryRaw<
    {
      id: string;
      day: string;
      outlet: string;
      register: string;
      cashier: string;
      opening: number;
      expected: number | null;
      counted: number | null;
      closed: boolean;
      siteClosed: boolean;
    }[]
  >`
 select t.id,b."businessDate"::date::text as day,coalesce(o."nameI18n"->>'en',o.id) outlet,t."registerName" register,
 coalesce(u.name,'Unassigned') cashier,t."openingMinor" opening,t."expectedMinor" expected,t."countedMinor" counted,
 t."closedAt" is not null as closed,b.status='closed' "siteClosed"
 from till_shifts t join business_days b on b.id=t."businessDayId" join outlets o on o.id=b."outletId" left join users u on u.id=t."cashierId"
 where b."propertyId"=${p} and b."businessDate" between ${from}::date and ${through}::date order by b."businessDate",t.id`;
}
