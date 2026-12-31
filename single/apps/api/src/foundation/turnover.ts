import { defaultDeskTiming } from '@hotelqr/contracts';
import { lookup, type Ctx } from './model.js';
import { rule } from './registration-gate.js';

export async function workRights(c: Ctx) {
  const policy = rule(c, 'cleaning');
  const allowed = new Set<string>();
  if (policy.taskGrants && !c.access.admin) {
    const rows = await c.tx.$queryRaw<{ task: string }[]>`
 select distinct unnest(g.tasks) task from staff_effective_grants g
 join role_assignments a on a.id=g.assignment_id and a."userId"=g.user_id and a.role=g.role and a."propertyId"=g.property_id
 where g.property_id=${c.p} and g.user_id=${c.who} and g.outlet_id is null and a."outletId" is null and coalesce(a.scope,'')<>'unassigned'`;
    for (const row of rows) allowed.add(row.task);
  }
  const can = (key: string) =>
    !policy.taskGrants || c.access.admin || allowed.has('reception.cleaning.' + key);
  return {
    Assign: can('queue') && can('assign'),
    StartCleaning: can('queue') && can('clean'),
    ReleaseRoom: can('queue') && can('release'),
    Clean: can('queue') && can('clean'),
    Inspect: can('queue') && can('inspect'),
    PrepareRoom: policy.showPreparation && can('prepare'),
    queue: can('queue'),
  };
}
type Work = {
  room: string;
  worker: string | null;
  version: number;
  state: string;
  floor: string | null;
  number: string;
  category: string | null;
  updated: Date;
  reassignedAt: Date | null;
  faults: string[];
  age: number;
  due: string | null;
  preparation: string | null;
  overdue: boolean;
  failed: boolean;
  reassigned: boolean;
  maintenance: boolean;
  occupied: boolean;
};
export async function roomWork(c: Ctx) {
  const { p, tx } = c;
  const policy = rule(c, 'cleaning');
  const minutes =
    policy.minutes ||
    Number(lookup(c, 'ReceptionTiming', 'DESK')?.data.cleanMinutes) ||
    defaultDeskTiming.cleanMinutes;
  return tx.$queryRaw<Work[]>`
 select w.room,w.worker,w.state,w.version,w.updated,w.reassigned_at "reassignedAt",
 coalesce(last_check.faults, '[]'::jsonb) faults,v.floor,v.number,coalesce(v.category,t.data->>'type') category,
 greatest(0,floor(extract(epoch from statement_timestamp()-coalesce(w.opened_at,w.updated))/60))::int as age,
 a.due,case when ${policy.showPreparation} then a.preparation end preparation,
 statement_timestamp()>=coalesce(w.opened_at,w.updated)+make_interval(mins=>${minutes}::int) and w.state<>'Released' overdue,
 w.reassigned_at is not null and w.state='Assigned' reassigned, v.maintenance is true or exists(
 select from booking_restrictions r where r.room=w.room and r.cleared is null and r.starts<=v.today) maintenance,
 v.occupied,exists(select from webhook_events e join webhook_deliveries d on d."eventId"=e.id
 where e."propertyId"=w.property_id and e.type='room.service' and e."aggregateId"=w.room and e."occurredAt">=coalesce(w.opened_at,w.updated)
 and (d.status='dead_letter' or (d.status='pending' and d.attempts>0))) failed
 from hotel_room_work w join booking_room_status v on v.property_id=w.property_id and v.room=w.room
 left join lateral (
   select e.result->'faults' faults from hotel_evidence e
   where w.state in ('Assigned','Cleaning','Rework') and w.worker is not null
     and e.property_id=w.property_id and e.created>=coalesce(w.opened_at,w.updated)
     and e.operation in ('Clean','Inspect') and e.result->>'room'=w.room
   order by e.created desc limit 1
 ) last_check on true
 left join hotel_controls t on t.property_id=w.property_id and t.kind='RoomType' and t.code=w.room
 left join lateral (
 select to_char(b.arrival+coalesce(v.arrival_time,time '00:00'),'YYYY-MM-DD HH24:MI') due,
 nullif(h.data->>'preparation','Standard') preparation
 from hotel_bookings b left join hotel_controls h on h.property_id=b.property_id and h.kind='PrepareRoom' and h.code=b.id
 where b.property_id=w.property_id and b.room=w.room and b.state='Confirmed' and b.departure>v.today
 and not exists(select from room_stays s where s.id=b.id)
 order by b.arrival,b.id limit 1
 ) a on true
 where w.property_id=${p} and (${c.access.inspector} or (${c.access.cleaner} and w.worker=${c.who}))
 order by case when ${policy.priority} then a.due end nulls last,coalesce(w.opened_at,w.updated),v.number`;
}
