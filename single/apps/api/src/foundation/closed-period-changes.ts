import { Prisma } from '@prisma/client';

// hotel_close_drift's FULL JOIN prevents the planner from pushing an outer filter
// into the ledger. Scope both sides first, including when a posting disappeared.
export function closedPeriodChanges(property: string) {
  return Prisma.sql`with cutoff as (
    select s.document, (s.through_day+1)::timestamp at time zone p."timeZone" as until_at
    from store_periods22 s join properties p on p.id=s.property_id
    where s.property_id=${property} and s.opened_by is null
      and exists(select from store_closed24 d where d.property_id=s.property_id and d.document=s.document)
    order by s.through_day desc limit 1
  ), frozen as (
    select e.property_id,e.event,e.location,e.created,e.reference,e.debit,e.credit,e.amount
    from store_closed24 e join cutoff s on s.document=e.document
    where e.property_id=${property}
  ), actual as (
    select e.property_id,e.event,e.location,e.created,e.reference,e.debit,e.credit,e.amount
    from store_ledger23 e join cutoff s on e.created<s.until_at
    where e.property_id=${property}
  )
  select coalesce(a.event,f.event) event, to_jsonb(f) previous, to_jsonb(a) current_entry
  from frozen f full join actual a using(property_id,event)
  where to_jsonb(f) is distinct from to_jsonb(a)`;
}
