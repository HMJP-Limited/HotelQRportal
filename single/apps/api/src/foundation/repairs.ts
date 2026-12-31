import { repairReference } from './forms.js';
import { z } from 'zod';
import { lockRooms } from './availability.js';
import {
  current,
  lookup,
  permit,
  requireThat,
  save,
  type Control,
  type Ctx,
  type Data,
} from './model.js';
import { rule } from './registration-gate.js';

const ticket = (x: Control) =>
  [x.data.number, x.data.severity, x.data.stage, x.data.eta, 'v' + x.revision, x.code].join(' · ');
function people(c: Ctx, key: string) {
  return Array.from(
    new Set(
      c.staff
        .filter(
          (s) =>
            !s.outlet &&
            (s.role === 'group_admin' ||
              c.repairs.some((g) => g.assignment === s.assignment && g.task === 'repair.' + key)),
        )
        .map((s) => s.name.slice(0, 55) + ' · ' + s.id),
    ),
  );
}
async function outlets(c: Ctx) {
  const list = await c.tx.outlet.findMany({
    where: { propertyId: c.p, status: 'active' },
    select: { id: true, nameI18n: true },
  });
  return list.map(
    (x) =>
      String((x.nameI18n as Record<string, string>).en || 'Outlet').slice(0, 55) + ' · ' + x.id,
  );
}
const keyOf = (label: string) => label.split(' · ').at(-1)!;
export async function repairForms(
  c: Ctx,
  visible: Record<string, { hint: string; fields: string }>,
  choices: Record<string, string[]>,
) {
  const a = c.access;
  if (!a.repairBlock && !a.repairManage && !a.repairComplete && !a.repairVerify && !a.repairClear)
    return;
  if (a.repairBlock || a.repairManage) {
    choices.assignedEngineer = people(c, 'complete');
    choices.dutyManager = people(c, 'manage');
    choices.notifyOutlet = await outlets(c);
  }
  const orders = c.controls.filter(
    (x) =>
      x.kind === 'RepairOrder' &&
      x.data.stage !== 'Closed' &&
      (a.repairManage || a.repairVerify || a.repairClear || x.data.engineer === c.who),
  );
  choices.repairTicket = orders.map(ticket);
  if (a.repairManage)
    choices.affectedBooking = Array.from(new Set(orders.flatMap((x) => affectedLabels(x.data))));
  for (const op of [
    'ExtendRepair',
    'RepairContact',
    'FinishRepair',
    'VerifyRepair',
    'ClearRepair',
  ]) {
    const form = visible[op];
    if (!form) continue;
    const list = orders.filter((x) => op !== 'FinishRepair' || x.data.engineer === c.who);
    visible[op] = {
      ...form,
      fields: [form.fields, repairReference(c, op)].filter(Boolean).join(' '),
      hint: [
        form.hint,
        ...list.map((x) => {
          const d = x.data;
          return [
            'Room ' + d.number,
            d.severity,
            d.stage,
            d.fault,
            'Due ' + d.eta,
            d.assignedEngineer?.split(' · ')[0],
            d.workDone,
            d.partsUsed,
            d.verification,
            ...(a.repairManage
              ? [
                  'Affected at notice: ' + d.affected,
                  d.affectedBooking,
                  d.alternative,
                  d.contactReference,
                ]
              : []),
          ]
            .filter(Boolean)
            .join(' · ');
        }),
      ].join(' | '),
    };
  }
}

function affectedLabels(d: Data): string[] {
  const labels = JSON.parse(d.references) as string[];
  return d.occupied === 'Yes' ? [...labels, 'Occupied room ' + d.number] : labels;
}
async function impact(c: Ctx, room: string, start: string, end: string | null) {
  const rows = await c.tx.$queryRaw<{ reference: string }[]>`
 select b.reference from hotel_bookings b join booking_room_status r on r.room=b.room and r.property_id=b.property_id
 where b.property_id=${c.p} and b.room=${room} and (b.state in ('Confirmed','In house') or (b.state='Held' and b.expires>statement_timestamp()))
 and (b.departure+coalesce(r.departure_time,time '00:00')>${start}::date or b.state='In house')
 and (${end}::date is null or b.arrival<${end}::date)
 and not exists(select from desk_current_segments s where s.id=b.id and s."checkedOutAt" is not null)
 order by b.arrival,b.reference`;
  return rows.map((x) => x.reference);
}
const ref = z.string().regex(/^[A-Za-z][A-Za-z0-9_./-]{1,63}$/);
export async function repair(c: Ctx, k: string, v: Data, id: string) {
  const { p, tx, who, today } = c,
    policy = rule(c, 'maintenance');
  if (k === 'AssignException') return assignException(c, v, id);
  const opening = k === 'ReportRepair';
  const previous = opening ? undefined : lookup(c, 'RepairOrder', keyOf(v.repairTicket));
  if (!opening)
    current(previous && ticket(previous) === v.repairTicket && previous.data.stage !== 'Closed');
  const d: Data = { ...previous?.data };
  const code = previous?.code ?? id,
    room = opening ? v.room : d.room;
  await lockRooms(c, [room]);
  const [r] = await tx.$queryRaw<
    { number: string; occupied: boolean; version: number; cleaning: string }[]
  >`
 select v.number,v.occupied,coalesce(v.work_version,0) version,v.cleaning from booking_room_status v
 join booking_inventory i on i.room=v.room and i.property_id=v.property_id
 where v.room=${room} and v.property_id=${p}`;
  requireThat(r, 'Register the room in QR Admin first.');
  if (opening || k === 'ExtendRepair') {
    if (opening) {
      requireThat(
        v.start >= today && (v.severity !== 'Safety' || v.start === today),
        'Safety closures start today. Never backdate a block.',
      );
      requireThat(v.fault.length >= 5, 'Describe the fault.');
      Object.assign(d, {
        room,
        number: r.number,
        severity: v.severity,
        fault: v.fault,
        start: v.start,
        stage: 'Open',
      });
    }
    requireThat(
      z.iso.date().safeParse(v.returnDate).success &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(v.returnTime),
      'Enter a valid return date and time.',
    );
    const eta = v.returnDate + ' ' + v.returnTime;
    const [now] = await tx.$queryRaw<
      { local: string }[]
    >`select to_char(statement_timestamp() at time zone ${c.zone},'YYYY-MM-DD HH24:MI') local`;
    requireThat(
      v.returnDate >= d.start && eta > now.local && (opening || eta >= d.eta),
      'Choose a future return time without shortening this closure.',
    );
    requireThat(
      people(c, 'complete').includes(v.assignedEngineer) &&
        people(c, 'manage').includes(v.dutyManager) &&
        (await outlets(c)).includes(v.notifyOutlet),
      'Select authorised hotel staff and an active outlet.',
    );
    const engineer = keyOf(v.assignedEngineer),
      manager = keyOf(v.dutyManager);
    requireThat(
      opening || d.stage === 'Open' || d.engineer === engineer,
      'Completed work must retain the original engineer.',
    );
    const ends =
      d.severity === 'Safety'
        ? null
        : new Date(Date.parse(v.returnDate) + 86400000).toISOString().slice(0, 10);
    if (opening)
      await tx.$executeRaw`insert into booking_restrictions(id,property_id,room,starts,ends,reason,work_version) values(${code},${p},${room},${v.start}::date,${ends}::date,${'Repair · ' + v.severity},${r.version})`;
    else
      current(
        await tx.$executeRaw`update booking_restrictions set ends=${ends}::date where id=${code} and property_id=${p} and room=${room} and cleared is null`,
      );
    const affected = await impact(c, room, d.start, ends);
    Object.assign(d, {
      engineer,
      manager,
      eta,
      assignedEngineer: v.assignedEngineer,
      references: JSON.stringify(affected),
      affected: affected.join(', ') || 'None',
      occupied: r.occupied ? 'Yes' : 'No',
    });
    await tx.$executeRaw`insert into staff_desk_items(id,property_id,outlet_id,kind,author,assignee,title,note,urgent,status,ends)
 values(${id},${p},${keyOf(v.notifyOutlet)},'handover',${who},${manager},${'Room ' + r.number + ' · ' + d.severity + ' repair'},
 ${(r.occupied ? 'Occupied. Coordinate safe access or relocation. ' : '') + affected.length + ' reservation(s) at risk. Review Hotel controls → Reservations → Record alternative and guest contact. Return estimate ' + eta},
 ${policy.urgentAll || r.occupied || !!affected.length || d.severity === 'Safety'},'open',${eta}::timestamp at time zone ${c.zone})`;
  } else if (k === 'RepairContact') {
    requireThat(
      affectedLabels(d).includes(v.affectedBooking) &&
        ref.safeParse(v.contactReference).success &&
        v.alternative.length >= 5,
      'Record a communication reference and agreed alternative.',
    );
    Object.assign(d, {
      affectedBooking: v.affectedBooking,
      contactReference: v.contactReference,
      alternative: v.alternative,
    });
  } else if (k === 'FinishRepair') {
    permit(who === d.engineer);
    requireThat(
      d.stage === 'Open' && today >= d.start && !r.occupied,
      'Complete only an open repair in a vacant room after the start date.',
    );
    requireThat(v.workDone.length >= 5 && v.partsUsed.length >= 2, 'Record work and parts used.');
    Object.assign(d, {
      stage: 'Completed',
      workDone: v.workDone,
      partsUsed: v.partsUsed,
      partsReference: v.partsReference ?? '',
    });
  } else if (k === 'VerifyRepair') {
    permit(who !== d.engineer);
    requireThat(!r.occupied && d.stage === 'Completed', 'Verify completed work in a vacant room.');
    requireThat(v.verification.length >= 5, 'Describe the verification.');
    Object.assign(d, {
      stage: v.finding === 'Pass' ? 'Verified' : 'Open',
      verifiedBy: who,
      verification: v.verification,
      verificationReference: v.verificationReference ?? '',
      baseline: String(r.version),
    });
    if (v.finding === 'Pass')
      await tx.$executeRaw`update hotel_room_work set state='Rework',worker=null,inspected_by=null,version=version+1,updated=clock_timestamp(),opened_at=clock_timestamp(),reassigned_at=null where room=${room} and property_id=${p}`;
  } else {
    permit(k === 'ClearRepair' && who !== d.engineer);
    requireThat(
      d.stage === 'Verified' &&
        !r.occupied &&
        r.cleaning === 'Released' &&
        r.version > Number(d.baseline),
      'Verify the repair, clean and independently release the vacant room first.',
    );
    current(
      await tx.$executeRaw`update booking_restrictions set cleared=clock_timestamp() where property_id=${p} and room=${room} and id=${code} and cleared is null`,
    );
    d.stage = 'Closed';
  }
  await tx.$executeRaw`update booking_inventory set version=version+1 where property_id=${p} and room=${room}`;
  await save(c, 'RepairOrder', code, d, id);
  // Keep booking references out of the reporting employee's and engineer's history.
  return {
    order: code,
    room,
    before: previous?.data.stage ?? 'New',
    after: d.stage,
    engineer: d.engineer,
    manager: d.manager,
    eta: d.eta,
    revision: (previous?.revision ?? 0) + 1,
  };
}

// A later departure starts a new cycle. Passing inspection is not necessarily release.
async function dailyExceptions(c: Ctx, day: string) {
  const { tx, p, zone } = c;
  const cycles = await tx.$queryRaw<
    { room: string; number: string; version: number; minutes: number; open: boolean }[]
  >`
with periods as (select t.*,lead(version) over(partition by room order by version) next from room_turnovers t where property_id=${p}),
releases as (select t.room,t.version,t.next,t.opened_at,min(e.created) released from periods t
 left join hotel_evidence e on e.property_id=${p} and e.operation in ('Inspect','ReleaseRoom') and e.result->>'room'=t.room and e.result->>'after'='Released'
 and e.created>=t.opened_at and (e.result->>'jobVersion')::int>t.version and (t.next is null or (e.result->>'jobVersion')::int<t.next)
 group by t.room,t.version,t.next,t.opened_at)
 select t.room,r.number,t.version,t.released is null as open,
 floor(extract(epoch from (coalesce(t.released,statement_timestamp())-t.opened_at))/60)::int minutes
 from releases t join rooms r on r.id=t.room and r."propertyId"=${p}
 where (t.released at time zone ${zone})::date=${day}::date or (t.released is null and t.next is null and ${day}=${c.today})
 order by r.number,t.version`;
  const failed = await tx.$queryRaw<
    { number: string; id: string }[]
  >`select r.number,e.id from hotel_evidence e join rooms r on r.id=e.result->>'room' and r."propertyId"=e.property_id where e.property_id=${p} and e.operation='Inspect' and e.result->>'after'='Rework' and (e.created at time zone ${zone})::date=${day}::date order by e.created`;
  const [now] = await tx.$queryRaw<
    { local: string }[]
  >`select to_char(statement_timestamp() at time zone ${zone},'YYYY-MM-DD HH24:MI') local`;
  const overdue = c.controls.filter(
    (x) => x.kind === 'RepairOrder' && x.data.stage !== 'Closed' && x.data.eta < now.local,
  );
  const released = cycles.filter((x) => !x.open),
    pending = cycles.filter((x) => x.open);
  const all = [
    ...failed.map((x) => 'Failed inspection · ' + x.number + ' · ' + x.id),
    ...overdue.map(
      (x) => 'Overdue repair · ' + x.data.number + ' · ' + x.data.eta + ' · ' + x.code,
    ),
    ...pending.map((x) => 'Pending release · ' + x.number + ' · v' + x.version + ' · ' + x.room),
  ];
  const assigned = await tx.$queryRaw<
    { item: string; name: string }[]
  >`select e.request->'fields'->>'roomException' item,u.name from hotel_evidence e join users u on u.id=e.result->>'manager' where e.property_id=${p} and e.operation='AssignException' and e.result->>'day'=${c.today}`;
  return {
    available: day === c.today ? all.filter((x) => !assigned.some((a) => a.item === x)) : [],
    summary: [
      day +
        ' · ' +
        released.length +
        ' releases · ' +
        failed.length +
        ' failed inspections · ' +
        overdue.length +
        ' overdue repairs now.',
      ...cycles.map(
        (x) =>
          'Room ' +
          x.number +
          ' v' +
          x.version +
          ' · ' +
          x.minutes +
          ' min ' +
          (x.open ? 'waiting' : 'departure to release'),
      ),
      ...all.map(
        (item) =>
          item.split(' · ').slice(0, -1).join(' · ') +
          ' · ' +
          (day === c.today
            ? assigned.find((x) => x.item === item)?.name || 'Unassigned'
            : 'Review'),
      ),
    ].join(' | '),
  };
}
export async function exceptionForm(
  c: Ctx,
  visible: Record<string, { hint: string; fields: string }>,
  choices: Record<string, string[]>,
  day: string,
) {
  const form = visible.AssignException;
  if (!form) return;
  const report = await dailyExceptions(c, day);
  visible.AssignException = { ...form, hint: report.summary + ' | ' + form.hint };
  choices.roomException = report.available;
}
async function assignException(c: Ctx, v: Data, id: string) {
  const { tx, p, who, today } = c;
  current((await dailyExceptions(c, today)).available.includes(v.roomException));
  requireThat(
    people(c, 'manage').includes(v.dutyManager) && (await outlets(c)).includes(v.notifyOutlet),
    'Select an authorised supervisor and active outlet.',
  );
  const manager = keyOf(v.dutyManager);
  await tx.$executeRaw`insert into staff_desk_items(id,property_id,outlet_id,kind,author,assignee,title,note,urgent,status,ends)
values(${id},${p},${keyOf(v.notifyOutlet)},'handover',${who},${manager},'Daily room exception',${v.roomException},true,'open',now()+interval '1 day')`;
  return { manager, day: today };
}
