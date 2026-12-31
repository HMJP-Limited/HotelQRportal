import { evidence as authorizeReview } from '../auth/business-policy.js';
import { step } from './night-review.js';
import { calendar, prepareNight, lockNight, finishNight, nightRight } from './lodging-date.js';
import { drawerForms, drawerCommand } from './drawers.js';
import { repair, exceptionForm, repairForms } from './repairs.js';
import { workRights } from './turnover.js';
import { reviewDeparture } from './desk.js';
import { allowPosting, checkoutRight } from '../foundation/checkout.js';
import { rule } from './registration-gate.js';
import { pilotChecks } from './deployment-health.js';
import { deskFolios, night } from './desk.js';
import { expenseDetails, expenseRelease } from './expenses.js';
import { createHash } from 'node:crypto';
import { forms, choices, validate, roomChecks } from './forms.js';
import {
  type Ctx,
  type Data,
  type Input,
  requireThat,
  permit,
  current,
  amount,
  lookup,
  save,
} from './model.js';
import { organisation, qualified } from './people.js';
import { roomWork, bookings, reservations } from './rooms.js';
import { finance, overview, periods } from './finance.js';

type Ticket = {
  id: string;
  kind: string;
  author: string;
  data: Data;
  note: string;
  state: string;
  endorser: string | null;
  policy: Data;
  due: string;
  overdue: boolean;
  reviewer: string | null;
  decision: string | null;
};
async function tickets(c: Ctx, id?: string) {
  return c.tx.$queryRaw<
    Ticket[]
  >`select id,kind,author,data,note,state,endorser,policy,due::text,due<now() overdue,reviewer,decision from hotel_requests where property_id=${c.p} and (${id ?? ''}='' or id=${id ?? ''}) order by (state in ('Pending','Endorsed')) desc, due desc`;
}
function canDecide(c: Ctx, t: Ticket, display = false) {
  if (
    ['Pending', 'Endorsed'].includes(t.state) &&
    (c.access.owner ||
      ((c.authorization || (display && c.approvalConfigured)) && qualified(c, c.who, t.kind)))
  )
    return true;
  if (
    !['Pending', 'Endorsed'].includes(t.state) ||
    [t.author, t.endorser].includes(c.who) ||
    (['Night', 'NightCarry'].includes(t.kind) && !nightRight(c, c.who, 'approve')) ||
    !qualified(c, c.who, t.kind)
  )
    return false;
  if (t.policy.blocked?.split(',').includes(c.who)) return false;
  const { reviewer, substitute } = t.policy;
  const primaryBlocked =
    t.policy.blocked?.split(',').includes(reviewer) ||
    [t.author, t.endorser].includes(reviewer) ||
    (['Night', 'NightCarry'].includes(t.kind) && !nightRight(c, reviewer, 'approve')) ||
    !qualified(c, reviewer, t.kind);
  return (
    !reviewer ||
    reviewer === c.who ||
    ((t.overdue || primaryBlocked) && substitute === c.who) ||
    (t.overdue && c.access.owner)
  );
}
function canSee(c: Ctx, k: string) {
  const f = forms[k];
  return (
    !!f &&
    (c.access[f.access] ||
      (c.access.audit && f.area !== 'People') ||
      (f.area === 'Reservations' &&
        ['Rate', 'RoomType', 'RoomBlock'].includes(k) &&
        c.access.front) ||
      (k === 'Centre' && c.access.finance))
  );
}
function revision(c: Ctx, k: string, v: Data) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        c.controls
          .filter(
            (x) =>
              (x.kind === 'Policy' && x.code === forms[k].area) ||
              (x.kind === 'Mapping' && x.code === v.ledger) ||
              (k === 'ResolveIssue' && x.kind === 'CloseIssue' && x.code === v.caseCode) ||
              (k === 'FiscalDecision' && x.kind === 'FiscalStatus' && x.code === v.code) ||
              (k === 'CreditBill' && x.kind === 'GuestPolicy' && x.code === 'fiscal') ||
              (x.kind === 'Centre' && x.data.code === v.code),
          )
          .map((x) => [x.id, x.revision])
          .sort(),
      ),
    )
    .digest('hex');
}
async function execute(c: Ctx, k: string, v: Data, id: string) {
  if (k === 'Pilot' || k === 'AccessMonth' || k === 'RestoreTest') {
    if (k === 'Pilot') {
      const device = (await pilotChecks(c.tx, c.p)).find((d) => d.id === v.device);
      requireThat(
        device && device.action === 'Confirmed' && device.version === v.build,
        'Check the device assignment, reported version and heartbeat.',
      );
      requireThat(
        v.printer !== 'Mobile only' || ['android', 'ios'].includes(device.platform),
        'Test printer failure and recovery on the PC.',
      );
    }
    const checked = c.today;
    const outcome = ['printer', 'interrupted', 'replay', 'sync', 'rollback', 'checks'].some(
      (x) => v[x] === 'Fail',
    )
      ? 'Review required'
      : 'Recorded';
    return save(
      c,
      k,
      k === 'Pilot' ? v.device : checked.slice(0, 7),
      { ...v, checked, outcome },
      id,
    );
  }
  if (k === 'NightPost' || k === 'NightCarry') return step(c, v, k);
  if (forms[k].access.startsWith('drawer')) return drawerCommand(c, k, v, id);
  if (forms[k].access.startsWith('repair')) return repair(c, k, v, id);
  if (k === 'Expense') return expenseRelease(c, v, id);
  if (k === 'Enforce' || k === 'Recovery' || forms[k].area === 'Accounts')
    return finance(c, k, v, id);
  if (forms[k].area === 'Reservations') return reservations(c, k, v, id);
  return organisation(c, k, v, id);
}
export async function command(c: Ctx, request: Input) {
  const { tx, p, who } = c,
    { kind: k, fields: v, id, reason } = request;
  // Keep the guest match value on the stay only. A retry must still match that stay.
  const evidence = JSON.stringify(
    k === 'Arrival' ? { ...request, fields: { ...v, guest: 'Verified' } } : request,
  );
  const [prior] = await tx.$queryRaw<
    { actor: string; match: boolean }[]
  >`select actor,request=${evidence}::jsonb as match from hotel_evidence where property_id=${p} and id=${id}`;
  if (prior) {
    current(prior.match && prior.actor === who);
    if (k === 'Arrival') {
      current(
        await tx.roomStay.findFirst({
          where: {
            id: v.booking,
            room: { propertyId: p },
            source: 'desk_pilot',
            guestNameDigest: v.guest,
          },
          select: { id: true },
        }),
      );
    }
    return { message: 'Already recorded' };
  }
  let result: object = {},
    message = 'Saved',
    subject = id;
  if (['Approve', 'Reject', 'Withdraw'].includes(k)) {
    const [t] = await tickets(c, v.ticket);
    requireThat(t && ['Pending', 'Endorsed'].includes(t.state), 'Request is no longer pending');
    subject = t.id;
    if (k === 'Withdraw') permit(t.author === who);
    else permit(canDecide(c, t));
    const state =
      k === 'Reject'
        ? 'Rejected'
        : k === 'Withdraw'
          ? 'Withdrawn'
          : !c.authorization && t.policy.two === 'yes' && !t.endorser
            ? 'Endorsed'
            : 'Approved';
    if (k !== 'Withdraw' && [t.author, t.endorser].includes(who)) {
      await authorizeReview(tx, p, who, 'hotel_requests', t.id, c.authorization);
      if (
        k === 'Approve' &&
        t.kind === 'Night' &&
        t.author === who &&
        rule(c, 'business-date').enabled
      ) {
        for (const dest of ['lodging_reports', 'lodging_runs'])
          await authorizeReview(tx, p, who, dest, t.id, c.authorization);
      }
    }
    if (k === 'Approve') {
      if (t.kind === 'Departure') {
        await checkoutRight(tx, p, t.author);
        await checkoutRight(tx, p, who, true);
        if (t.endorser) await checkoutRight(tx, p, t.endorser, true);
      }
      requireThat(
        qualified(c, t.author, t.kind),
        'The submitter no longer has access. Reject and resubmit with an authorised employee.',
      );
      current(revision(c, t.kind, t.data) === t.policy.revision);
      validate(c, t.kind, t.data);
      if (t.kind === 'CertifyMonth') {
        const closed = (await periods(tx, p)).find((x) => x.day === t.data.day);
        requireThat(
          closed && closed.document === t.policy.period && closed.fingerprint === t.policy.snapshot,
          'The closing snapshot changed. Reject this request and submit the new period.',
        );
      }
      if (t.kind === 'NightCarry') permit(nightRight(c, t.author, 'prepare'));
      if (t.kind === 'Night' && state === 'Approved') await lockNight(c, t.data.day, t.id);
      if (state === 'Approved') result = await execute(c, t.kind, t.data, t.id);
    }
    if (t.kind === 'Night' && state !== 'Endorsed')
      await finishNight(c, t.data.day, t.id, state === 'Approved');
    if (state === 'Endorsed')
      await tx.$executeRaw`update hotel_requests set endorser=${who},state='Endorsed' where property_id=${p} and id=${t.id}`;
    else
      await tx.$executeRaw`update hotel_requests set reviewer=${k === 'Withdraw' ? null : who},decision=${reason},decided=now(),state=${state} where property_id=${p} and id=${t.id}`;
    result = {
      ...result,
      request: t.id,
      source: t.kind,
      original: t.data,
      author: t.author,
      endorser: t.endorser,
      state,
    };
    message = state;
  } else {
    const f = validate(c, k, v);
    if (k === 'Deposit') {
      await allowPosting(tx, p, v.booking);
      if (rule(c, 'receipts').enabled)
        requireThat(v.direction === 'Refund', 'Use the guest folio to request payment.');
      const booking = (await bookings(c)).find((b) => b.id === v.booking);
      requireThat(
        booking && ['Confirmed', 'In house'].includes(booking.state),
        'Select a confirmed reservation or open stay for finance review.',
      );
    }
    if (k === 'NightCarry') {
      permit(nightRight(c, who, 'prepare'));
      await step(c, v, k);
    }
    if (f.review) {
      const policy = lookup(c, 'Policy', f.area)?.data ?? {};
      const expense = k === 'Expense' ? await expenseDetails(c, v) : null;
      if (expense)
        requireThat(
          !!lookup(c, 'Policy', 'Expenses'),
          'No additional expense route has been configured',
        );
      const blocked = [
        who,
        ...(expense ? [expense.createdBy, expense.submittedBy] : []),
        ...(f.area === 'People' ? [v.employee] : []),
      ].filter(Boolean);
      const size =
        v.total ||
        (v.salary ? String((amount(v.salary) + amount(v.allowance)) / 100) : v.actual) ||
        '0';
      const exposure =
        k === 'AccrualPlan'
          ? amount(size) *
            (1 +
              (Number(v.end.slice(0, 4)) - Number(v.start.slice(0, 4))) * 12 +
              Number(v.end.slice(5, 7)) -
              Number(v.start.slice(5, 7)))
          : Math.abs(amount(size, true));
      const two = Number(policy.limit) > 0 && exposure > amount(policy.limit);
      const eligible = new Set(
        c.staff
          .filter(
            (s) =>
              !blocked.includes(s.id) &&
              qualified(c, s.id, k) &&
              (!['Night', 'NightCarry'].includes(k) || nightRight(c, s.id, 'approve')) &&
              (!policy.reviewer || [policy.reviewer, policy.substitute].includes(s.id)),
          )
          .map((s) => s.id),
      );
      requireThat(
        c.authorization || eligible.size >= (two ? 2 : 1),
        'Assign enough independent eligible reviewers before submitting',
      );
      const snapshot =
        k === 'CertifyMonth' ? (await periods(tx, p)).find((x) => x.day === v.day) : undefined;
      if (k === 'CertifyMonth') {
        requireThat(snapshot, 'Close this month and resolve pending changes first');
        requireThat(
          lookup(c, k, v.day)?.data.document !== snapshot.document,
          'This closing snapshot is already certified',
        );
        requireThat(
          c.authorization ||
            c.staff.some(
              (s) => s.role === 'accountant' && !s.outlet && (s.id === who || eligible.has(s.id)),
            ),
          'Assign a property accountant as submitter or independent reviewer',
        );
      }
      if (k === 'Departure') {
        await checkoutRight(tx, p, who);
        await allowPosting(tx, p, v.booking);
        const [stay] = await tx.$queryRaw<
          { room: string; deposit: number }[]
        >`select room,deposit::int from hotel_bookings where property_id=${p} and id=${v.booking}`;
        requireThat(stay, 'Select an active stay.');
        await reviewDeparture(c, v, stay.deposit, stay.room);
      }
      const rules = {
        ...(k === 'NightCarry' && {
          resolutionHours: String(rule(c, 'night-audit-exceptions').resolveHours),
        }),
        ...(snapshot && { period: snapshot.document, snapshot: snapshot.fingerprint }),
        ...policy,
        two: two ? 'yes' : 'no',
        blocked: blocked.join(','),
        revision: revision(c, k, v),
      };
      await tx.$executeRaw`insert into hotel_requests(property_id,id,kind,data,note,author,due,policy,state) values(${p},${id},${k},${JSON.stringify(v)}::jsonb,${reason},${who},now()+${Number(policy.hours ?? 24)}*interval '1 hour',${JSON.stringify(rules)}::jsonb,'Pending')`;
      if (k === 'Night') await prepareNight(c, v.day, id);
      result = { state: 'Pending', policy: rules };
      message = two ? 'Sent for two independent reviews' : 'Sent for independent review';
    } else {
      result = await execute(c, k, v, id);
      if ((k === 'Clean' || k === 'Inspect') && 'after' in result && result.after === 'Rework')
        message = 'Rework recorded. The assigned cleaner is responsible for follow-up.';
    }
  }
  await tx.$executeRaw`insert into hotel_evidence(property_id,id,actor,operation,request,result) values(${p},${id},${who},${k},${evidence}::jsonb,${JSON.stringify(result)}::jsonb)`;
  // Sensitive personnel information stays in the restricted evidence register.
  await tx.auditLog.create({
    data: {
      actorId: who,
      actorType: 'staff',
      propertyId: p,
      action: 'hotel.control.' + k,
      targetType: 'HotelControl',
      targetId: subject,
      after: { evidence: id, decision: message },
      reason: 'See restricted decision record ' + id,
    },
  });
  return { message };
}

export async function read(c: Ctx, date?: string) {
  const { tx, p, who, access } = c,
    financial = access.finance || access.audit,
    rooms = access.front || access.inspector || access.cleaner || access.repairBlock;
  const day = date || c.today;
  const rights = await workRights(c);
  const visible = Object.fromEntries(
    Object.entries(forms).filter(
      ([key, form]) =>
        access[form.access] &&
        (!Object.hasOwn(rights, key) || rights[key as keyof typeof rights]) &&
        (key !== 'Expense' || lookup(c, 'Policy', 'Expenses')),
    ),
  );
  const queue = (await tickets(c))
    .filter((t) => canSee(c, t.kind))
    .map((t) => ({
      ...t,
      canDecide: canDecide(c, t, true),
      canWithdraw: t.author === who && ['Pending', 'Endorsed'].includes(t.state),
    }));
  const work = rooms && rights.queue ? await roomWork(c) : [];
  const fieldChoices = { ...choices };
  const report = financial ? await night(c, day) : null;
  if (
    !report?.audit?.posting ||
    !report.audit.missing.length ||
    report.signed ||
    !nightRight(c, who, 'prepare')
  )
    delete visible.NightPost;
  if (
    !report?.audit?.pending.some((q) => q.eligible && !q.carried) ||
    report.signed ||
    !nightRight(c, who, 'prepare')
  )
    delete visible.NightCarry;
  if (visible.Night && report) {
    const active = await calendar(tx, p);
    if (!nightRight(c, who, 'prepare')) delete visible.Night;
    else {
      fieldChoices.fingerprint = [report.key];
      visible.Night = {
        ...visible.Night,
        hint: [
          visible.Night.hint,
          active
            ? 'Lodging date ' +
              active.day +
              ' · ' +
              active.status +
              ' · ' +
              (active.due ? 'Cutoff passed' : 'Cutoff ' + active.cutoff + ' Lagos next day') +
              '. Select the lodging date before submitting.'
            : '',
          'Selected ' +
            day +
            ' · cash ' +
            (report.cash / 100).toFixed(2) +
            ' · bank ' +
            (report.bank / 100).toFixed(2) +
            ' · room ' +
            (report.room / 100).toFixed(2) +
            ' · POS ' +
            (report.pos / 100).toFixed(2),
        ]
          .filter(Boolean)
          .join(' '),
      };
    }
  }
  for (const kind of ['Clean', 'Inspect']) {
    const form = visible[kind];
    if (!form) continue;
    const checks = roomChecks(c, kind);
    Object.assign(fieldChoices, checks);
    const corrections =
      kind === 'Clean'
        ? work
            .filter((w) => w.worker === who && w.faults.length)
            .map((w) => 'Room ' + w.number + ' · ' + w.faults.join(', '))
        : [];
    visible[kind] = {
      ...form,
      fields: [form.fields, ...Object.keys(checks)].join(' '),
      hint: [
        form.hint,
        ...(Object.keys(checks).length
          ? [
              'Record every check. Describe faults in the reason without guest details. Faults require rework by the assigned cleaner.',
            ]
          : []),
        ...corrections,
      ].join(' '),
    };
  }
  drawerForms(c, visible, fieldChoices, day);
  await repairForms(c, visible, fieldChoices);
  await exceptionForm(c, visible, fieldChoices, day);
  const auditor = access.audit;
  const people = access.owner || access.hr || access.pay || access.admin || auditor;
  const staff = c.staff
    .filter(
      (s) =>
        people ||
        s.id === who ||
        (access.inspector && s.duty === 'Housekeeping') ||
        queue.some((t) => [t.author, t.reviewer, t.endorser].includes(s.id)),
    )
    .map((s) => ({
      ...s,
      duty: access.owner || (access.inspector && s.duty === 'Housekeeping') ? s.duty : null,
    }));
  const roomList = rooms
    ? await tx.room.findMany({
        where: {
          propertyId: p,
          ...(!access.front && !access.inspector && !access.repairBlock
            ? { id: { in: work.map((x) => x.room) } }
            : {}),
        },
        select: {
          id: true,
          number: true,
          stays: { where: { checkedOutAt: null }, select: { id: true } },
        },
        orderBy: { number: 'asc' },
      })
    : [];
  const [last] = await tx.$queryRaw<
    { day: string }[]
  >`select updated::text as day from hotel_controls where property_id=${p} and kind='Recovery' order by updated desc limit 1`;
  const retention = lookup(c, 'Retention', 'Retention')?.data;
  const evidence = await tx.$queryRaw<
    {
      id: string;
      operation: string;
      actor: string;
      created: string;
      reason: string;
      result: Data;
      fields: Data;
    }[]
  >`select id,operation,actor,created::text,request->>'reason' reason,request->'fields' fields,result from hotel_evidence where property_id=${p} and (actor=${who} or ${auditor}) order by created desc limit 500`;
  const expenses = access.finance
    ? await tx.expense.findMany({
        where: { propertyId: p, status: { in: ['submitted', 'approved'] } },
        select: { id: true, amountMinor: true, reference: true, status: true, incurredOn: true },
      })
    : [];
  return {
    reporting: {
      view: access.reportView && rule(c, 'reports').enabled,
      download:
        access.reportView &&
        access.reportExport &&
        rule(c, 'reports').enabled &&
        rule(c, 'reports').downloads,
      register: access.reportPrepare && rule(c, 'register-reports').enabled,
      notice: access.reportPrepare && rule(c, 'register-reports').allowNotice,
    },
    expenses,
    day,
    today: c.today,
    currency: c.currency,
    access,
    devices: access.admin ? await pilotChecks(tx, p) : [],
    forms: visible,
    choices: fieldChoices,
    staff,
    departments: access.admin
      ? await tx.staffDepartment.findMany({
          where: { propertyId: p },
          select: { id: true, name: true },
        })
      : [],
    outlets: financial
      ? await tx.outlet.findMany({ where: { propertyId: p }, select: { id: true, nameI18n: true } })
      : [],
    rooms: roomList.map((r) => ({ id: r.id, number: r.number, occupied: !!r.stays.length })),
    work,
    folios: access.front || access.finance ? await deskFolios(c) : [],
    night: report,
    bookings: access.front || access.finance ? await bookings(c) : [],
    controls: c.controls
      .filter((x) => canSee(c, x.kind))
      .map((x) =>
        x.kind === 'Rate' && x.data.tariff
          ? {
              ...x,
              data: {
                code: x.code,
                type: x.data.type,
                start: x.data.start,
                end: x.data.end,
                nightly: 'Variable · review quote',
              },
            }
          : x,
      ),
    queue,
    evidence: evidence.filter((e) => canSee(c, e.result.source ?? e.operation)),
    retention:
      auditor && retention
        ? {
            ...retention,
            last: last?.day ?? null,
            overdue:
              !last || Date.now() - Date.parse(last.day) > Number(retention.interval) * 86400000,
          }
        : null,
    periods: financial ? await periods(tx, p) : [],
    caseOwners: access.finance
      ? Array.from(new Map(c.staff.map((s) => [s.id, { id: s.id, name: s.name }])).values())
      : [],
    finance: financial ? await overview(c, day) : null,
  };
}
