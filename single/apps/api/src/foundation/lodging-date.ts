import { type Ctx, type Tx, requireThat, current, lookup, permit } from './model.js';
import { rule, policies } from './registration-gate.js';

export function nightRight(c: Ctx, id: string, operation: 'prepare' | 'approve') {
  if (!rule(c, 'business-date').enabled || !rule(c, 'night-audit').separateGrants) return true;
  return c.staff.some(
    (s) =>
      s.id === id &&
      !s.outlet &&
      (s.role === 'group_admin' ||
        c.nightGrants.some(
          (g) => g.assignment === s.assignment && g.task === 'night.' + operation,
        )),
  );
}

export async function configureCalendar(
  c: Ctx,
  page: 'business-date' | 'night-audit',
  value: unknown,
) {
  const { tx, p } = c;
  const business =
    page === 'business-date' ? policies[page].parse(value) : rule(c, 'business-date');
  const audit = page === 'night-audit' ? policies[page].parse(value) : rule(c, 'night-audit');
  const [old] = await tx.$queryRaw<{ day: string; enabled: boolean; due: boolean }[]>`
 select day::text,enabled,day<lodging_date_at(statement_timestamp(),cutoff) due from lodging_calendar where property_id=${p} for update`;
  const [pending] = await tx.$queryRaw<
    unknown[]
  >`select 1 from hotel_requests where property_id=${p} and kind='Night' and state in ('Pending','Endorsed') limit 1`;
  requireThat(!pending, 'Decide or withdraw pending nights before changing audit controls.');
  requireThat(
    !business.enabled || c.zone === 'Africa/Lagos',
    'Choose the Lagos property timezone first.',
  );
  const [now] = await tx.$queryRaw<
    { day: string }[]
  >`select lodging_date_at(statement_timestamp(),${business.cutoff}::time)::text as day`;
  const day = old?.enabled ? old.day : now.day;
  if (business.enabled)
    requireThat(
      !lookup(c, 'Night', day) &&
        (!old || old.enabled || day >= old.day || !lookup(c, 'GuestPolicy', 'business-date')),
      'The opening date has already closed.',
    );
  if (old?.enabled && !business.enabled)
    requireThat(
      !old.due && old.day === c.today,
      'Complete outstanding dates before returning to calendar days.',
    );
  await tx.$executeRaw`insert into lodging_calendar(property_id,day,cutoff,automatic,enabled) values(${p},${day}::date,${business.cutoff}::time,${audit.autoStart},${business.enabled})
 on conflict(property_id) do update set day=excluded.day,cutoff=excluded.cutoff,automatic=excluded.automatic,enabled=excluded.enabled`;
}

export async function calendar(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<{ day: string; due: boolean; cutoff: string; status: string }[]>`
 select c.day::text,c.day<lodging_date_at(statement_timestamp(),c.cutoff) due,to_char(c.cutoff,'HH24:MI') cutoff,
 case when r.ticket is not null then 'Awaiting independent review' when r.day is not null then 'Ready for preparation' else 'Open' end status
 from lodging_calendar c left join lodging_runs r using(property_id,day)
 where c.property_id=${p} and c.enabled`;
  return row;
}

// A scheduled start never creates a staff signature or advances the calendar.
export async function startDueNights(tx: Tx) {
  return tx.$executeRaw`insert into lodging_runs(property_id,day,origin)
 select c.property_id,c.day,'scheduled' from lodging_calendar c
 where c.enabled and c.automatic and c.day<lodging_date_at(statement_timestamp(),c.cutoff)
 and not exists(select from lodging_runs r where r.property_id=c.property_id and r.day=c.day)
 for update of c skip locked on conflict do nothing`;
}

export async function prepareNight(c: Ctx, day: string, id: string) {
  if (!rule(c, 'business-date').enabled) return;
  permit(nightRight(c, c.who, 'prepare'));
  const { tx, p, who } = c;
  current(
    await tx.$executeRaw`insert into lodging_runs(property_id,day,origin,ticket,preparer)
 select property_id,day,'manual',${id},${who} from lodging_calendar where property_id=${p} and enabled and day=${day}::date and day<lodging_date_at(statement_timestamp(),cutoff)
 on conflict(property_id,day) do update set ticket=excluded.ticket,preparer=excluded.preparer
 where lodging_runs.ticket is null and lodging_runs.approved is null`,
  );
}

export async function lockNight(c: Ctx, day: string, id: string) {
  if (!rule(c, 'business-date').enabled) return;
  const { tx, p, who } = c;
  const [run] = await tx.$queryRaw<
    { preparer: string }[]
  >`select r.preparer from lodging_calendar c join lodging_runs r using(property_id,day)
 where c.property_id=${p} and c.enabled and c.day=${day}::date and c.day<lodging_date_at(statement_timestamp(),c.cutoff)
 and r.ticket=${id} and r.approved is null for update of c,r`;
  current(run && run.preparer !== who);
  permit(nightRight(c, run.preparer, 'prepare') && nightRight(c, who, 'approve'));
  const [pending] = await tx.$queryRaw<
    unknown[]
  >`select 1 from folio_pending q left join lodging_event_dates d on d.property_id=q.property_id and d.kind='folio_actions' and d.event=q.id
 where q.property_id=${p} and coalesce(d.business_day,(q.created at time zone 'Africa/Lagos')::date)<=${day}::date limit 1`;
  requireThat(!pending, 'Resolve unverified claims before advancing the lodging date.');
}

export async function finishNight(c: Ctx, day: string, id: string, approved: boolean) {
  if (!rule(c, 'business-date').enabled) return;
  const { p, tx, who } = c;
  if (!approved) {
    current(
      await tx.$executeRaw`update lodging_runs set ticket=null,preparer=null where property_id=${p} and day=${day}::date and ticket=${id} and approved is null`,
    );
    return;
  }
  current(
    await tx.$executeRaw`update lodging_runs set reviewer=${who},approved=clock_timestamp() where property_id=${p} and day=${day}::date and ticket=${id} and approved is null and preparer<>${who}`,
  );
  current(
    await tx.$executeRaw`update lodging_calendar set day=day+1 where property_id=${p} and day=${day}::date and enabled`,
  );
}
