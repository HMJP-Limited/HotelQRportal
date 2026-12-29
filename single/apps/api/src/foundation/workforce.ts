import {
  members,
  permit,
  requireThat,
  amount,
  dayOffset,
  type Tx,
  type Data,
  type Input,
} from './model.js';
import { forms, descriptor, validate } from './workforce-forms.js';
import { interval, payslip, type Entry } from './pay-engine.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
type Snapshot = { employee: string; number: string; details: Data };
type RecordRow = Entry & {
  author: string;
  reason: string;
  decision: string | null;
  reviewer: string | null;
  comment?: string;
  lines?: Snapshot[];
  created: Date;
};
type Stored = Omit<RecordRow, 'fields' | 'reason'> & { sealed: string; reason: string | null };
const gates: Data = {
  Applicant: 'recruitment',
  Development: 'training',
  Incident: 'cases',
  Time: 'timekeeping',
  Leave: 'leave',
  Balance: 'leave',
  Adjustment: 'benefits',
  Pool: 'servicePool',
  Points: 'servicePool',
  Loan: 'benefits',
  Benefit: 'benefits',
  Overtime: 'timekeeping',
};
function preview(rows: RecordRow[], period: string) {
  const lines: Snapshot[] = [];
  const start = period + '-01',
    end = dayOffset(start, 32 - new Date(dayOffset(start, 32)).getUTCDate());
  for (const e of rows.filter(
    (x) => x.kind === 'Employee' && !['Agency', 'Contractor'].includes(x.fields.employment),
  )) {
    const terms = rows.filter((x) => x.kind === 'Contract' && x.fields.employee === e.id);
    requireThat(terms.length, 'Missing employment terms for ' + e.fields.number);
    if (
      !terms.some((x) => x.fields.start <= end && x.fields.end >= start) ||
      rows.some((x) => x.kind === 'Exit' && x.fields.employee === e.id && x.fields.day < start)
    )
      continue;
    lines.push({ employee: e.id, number: e.fields.number, details: payslip(rows, e.id, period) });
  }
  requireThat(lines.length, 'No eligible employees');
  for (const pool of rows.filter((x) => x.kind === 'Pool' && x.fields.period === period)) {
    const credits = rows.filter(
      (x) =>
        x.kind === 'Points' &&
        x.fields.poolId === pool.id &&
        lines.some((l) => l.employee === x.fields.employee),
    );
    requireThat(
      credits.reduce((n, x) => n + amount(x.fields.points), 0) === amount(pool.fields.points),
      'Unallocated service points',
    );
  }
  return lines.sort((a, b) => a.number.localeCompare(b.number));
}
export function reconcile(lines: Snapshot[], csv: string) {
  const expected = new Map(lines.map((x) => [x.number, x.details]));
  for (const row of csv.trim().split(/\r?\n/)) {
    const [number, ...values] = row.split(',').map((x) => x.trim());
    const d = expected.get(number);
    requireThat(
      d &&
        values.length === 4 &&
        ['gross', 'deductions', 'net', 'employerCost'].every(
          (k, i) => amount(values[i]) === amount(d[k]),
        ),
      'Missing, duplicate or different employee totals',
    );
    expected.delete(number);
  }
  requireThat(!expected.size, 'Incomplete provider file');
}
export async function workforce(
  tx: Tx,
  p: string,
  user: StaffUserData,
  crypto: PhoneEncryptionService,
  input?: Input,
) {
  const who = user.id;
  permit(
    user.familyId &&
      !user.mcpGrantId &&
      !user.lockedStation &&
      user.roles.some((r) => r.propertyId === p),
  );
  const [hotel] = await tx.$queryRaw<
    { today: string; now: string; currency: string }[]
  >`select (now() at time zone "timeZone")::date::text today,to_char(now() at time zone "timeZone",'YYYY-MM-DD"T"HH24:MI') as now,"baseCurrency" currency from properties where id=${p} and status='active'`;
  const testUsers = await tx.user.findMany({
    where: { isTestAccount: true, roleAssignments: { some: { propertyId: p } } },
    select: { id: true },
  });
  const staff = (await members(tx, p)).filter((x) => !testUsers.some((u) => u.id === x.id)),
    mine = staff.filter((x) => x.id === who);
  permit(hotel && mine.length);
  const has = (role: string) => mine.some((x) => !x.outlet && x.role === role);
  const duty = (d: string) => mine.some((x) => !x.outlet && x.duty === d);
  const owner = has('group_admin'),
    admin = owner || has('property_admin') || has('hotel_manager');
  const hr = duty('HR'),
    pay = duty('Payroll');
  const stored = await tx.$queryRaw<
    Stored[]
  >`select id,kind,author,sealed,decision,reason,reviewer,created from workforce_records where property_id=${p} order by decided desc nulls first,created desc`;
  const all: RecordRow[] = stored.map(({ sealed, reason, ...r }) => ({
    ...r,
    ...JSON.parse(crypto.decrypt(sealed)),
    comment: reason ? crypto.decrypt(reason) : undefined,
  }));
  const rows = all.filter((x) => x.decision === 'Approved');
  const grant = (d: string) =>
    rows.find(
      (x) =>
        x.kind === 'Grant' &&
        x.fields.duty === d &&
        mine.some((a) => !a.outlet && a.assignment === x.fields.assignment),
    )?.fields.action === 'Grant';
  const review = grant('review') && !pay,
    treasury = grant('treasury') && !pay && !review;
  const employees = rows.filter((x) => x.kind === 'Employee');
  const profile = (id: string) =>
    rows.find((x) => x.kind === 'Profile' && x.fields.employee === id) ??
    employees.find((x) => x.id === id);
  const me = employees.find((x) => x.fields.login === who);
  const team = employees.filter((x) => profile(x.id)?.fields.supervisor === who);
  const leads = team.length > 0;
  const rights: Record<string, boolean> = {
    admin,
    hr,
    pay,
    time: hr || leads,
    review,
    treasury,
    self: !has('director'),
  };
  const policy = rows
    .filter((x) => x.kind === 'Policy' && x.fields.start <= hotel.today)
    .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
  const allowed = (k: string) =>
    Object.hasOwn(forms, k) &&
    rights[forms[k].duty] &&
    (!gates[k] || policy?.[gates[k]] === 'Enabled') &&
    (k !== 'Grant' || owner);
  const teamScope = (v: Data) => hr || team.some((x) => x.id === v.employee);
  const canSee = (r: RecordRow) => {
    const k = r.kind;
    if (k === 'Request') return hr || r.author === who;
    if (k === 'Time' || k === 'Leave')
      return teamScope(r.fields) || (!!me && me.id === r.fields.employee);
    if (k === 'Policy' || k === 'Grade' || k === 'Calendar') return admin || hr || pay || review;
    if (k === 'Run') return pay || review;
    if (k === 'Reconcile') return review;
    if (k === 'Payment') return review || treasury;
    if (k === 'Bank') return review || treasury;
    if (
      k === 'Employee' ||
      k === 'Profile' ||
      k === 'Contract' ||
      k === 'Balance' ||
      k === 'Development'
    )
      return hr || (!!me && (me.id === r.fields.employee || r.id === me.id));
    return rights[forms[k].duty];
  };
  const canReview = (r: RecordRow) => {
    if (r.author === who || r.decision || !canSee(r)) return false;
    const v = r.fields;
    if (
      (v.employee === me?.id && me) ||
      v.login === who ||
      mine.some((a) => a.assignment === v.assignment)
    )
      return false;
    if (r.kind === 'Request') return hr;
    if (r.kind === 'Grant') return admin;
    if (r.kind === 'Run') return review && !pay;
    if (r.kind === 'Reconcile') return review && rows.find((x) => x.id === v.run)?.author !== who;
    if (r.kind === 'Payment' || r.kind === 'Bank') return review && !treasury;
    if (r.kind === 'Time' || r.kind === 'Leave') return teamScope(v);
    return rights[forms[r.kind].duty];
  };
  const audit = async (action: string) =>
    tx.$executeRaw`insert into workforce_access(property_id,actor,action) values(${p},${who},${action})`;
  if (!input) {
    await audit(
      'Read ' +
        Object.keys(rights)
          .filter((k) => rights[k])
          .join(','),
    );
    const options = (k: string, key: string) => {
      if (key === 'employee')
        return employees
          .filter((x) => !['Time', 'Leave'].includes(k) || teamScope({ employee: x.id }))
          .map((e) => [e.id, e.fields.number + ' · ' + e.fields.legalName]);
      if (key === 'login' || key === 'supervisor')
        return Array.from(new Map(staff.map((x) => [x.id, x.name])));
      if (key === 'assignment')
        return Array.from(
          new Map(
            staff
              .filter((x) => !x.outlet && x.id !== who)
              .map((x) => [x.assignment, x.name + ' · ' + x.role]),
          ),
        );
      if (key === 'poolId')
        return rows
          .filter((x) => x.kind === 'Pool')
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.pool]);
      if (key === 'work')
        return rows
          .filter((x) => x.kind === 'Time')
          .map((x) => [x.id, x.fields.arrival + ' · ' + x.fields.reference]);
      if (key === 'grade')
        return Array.from(
          new Set(rows.filter((x) => x.kind === 'Grade').map((x) => x.fields.code)),
        ).map((x) => [x, x]);
      if (key === 'run')
        return rows
          .filter((x) => x.kind === 'Run')
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.reference]);
      if (key === 'calendar')
        return rows
          .filter((x) => x.kind === 'Calendar')
          .map((x) => [x.id, x.fields.scheme + ' · ' + x.fields.deadline]);
    };
    const name = (id: string | null) =>
      id ? (staff.find((x) => x.id === id)?.name ?? 'Inactive account') : '';
    const auditLog = duty('Auditor')
      ? await tx.$queryRaw<
          { actor: string; action: string; recorded: string }[]
        >`select actor,action,recorded::text from workforce_access where property_id=${p} order by recorded desc limit 50`
      : undefined;
    const latest = rows
      .filter(
        (x) =>
          x.kind === 'Run' && rows.some((t) => t.kind === 'Reconcile' && t.fields.run === x.id),
      )
      .sort((a, b) => b.fields.period.localeCompare(a.fields.period))[0];
    const summary =
      admin || has('director') || has('accountant') || pay || review
        ? {
            employeeFiles: String(employees.length),
            exits: String(rows.filter((x) => x.kind === 'Exit').length),
            outstandingObligations: String(
              rows.filter(
                (x) =>
                  x.kind === 'Calendar' &&
                  !rows.some((y) => y.kind === 'Filing' && y.fields.calendar === x.id),
              ).length,
            ),
            latestPeriod: latest?.fields.period ?? 'Awaiting reconciliation',
            ...(latest?.lines && latest.lines.length >= 5
              ? {
                  payees: String(latest.lines.length),
                  payrollCost: (
                    latest.lines.reduce((n, x) => n + amount(x.details.employerCost), 0) / 100
                  ).toFixed(2),
                }
              : {}),
          }
        : undefined;
    const personal =
      me && policy?.statements === 'Enabled'
        ? rows
            .filter(
              (r) =>
                r.kind === 'Run' &&
                rows.some((t) => t.kind === 'Reconcile' && t.fields.run === r.id),
            )
            .flatMap(
              (r) =>
                r.lines
                  ?.filter((x) => x.employee === me.id)
                  .map((x) => ({ period: r.fields.period, number: x.number, ...x.details })) ?? [],
            )
        : [];
    const records = all.filter(canSee).map((r) => ({
      ...r,
      canReview: canReview(r),
      submittedBy: name(r.author),
      reviewedBy: name(r.reviewer),
      title: forms[r.kind].title,
      area: forms[r.kind].area,
      fields: {
        ...r.fields,
        ...(r.fields.assignment
          ? {
              assignment:
                staff.find((x) => x.assignment === r.fields.assignment)?.name ?? 'Inactive',
            }
          : {}),
        ...(r.fields.run ? { run: rows.find((x) => x.id === r.fields.run)?.fields.reference } : {}),
        ...(r.fields.employee
          ? {
              employee:
                employees.find((e) => e.id === r.fields.employee)?.fields.number ??
                r.fields.employee,
            }
          : {}),
        ...(r.fields.login
          ? { login: staff.find((x) => x.id === r.fields.login)?.name ?? 'Inactive' }
          : {}),
        ...(r.fields.supervisor
          ? { supervisor: staff.find((x) => x.id === r.fields.supervisor)?.name ?? 'Inactive' }
          : {}),
      },
    }));
    return {
      today: hotel.today,
      records,
      summary,
      audit: auditLog?.map((x) => ({ ...x, actor: name(x.actor) })),
      personal,
      forms: Object.keys(forms)
        .filter(allowed)
        .map((k) => ({
          kind: k,
          ...forms[k],
          fields: forms[k].keys.map((key) => ({ ...descriptor(key), choices: options(k, key) })),
        })),
      balances: employees
        .filter((e) => hr || e.id === me?.id)
        .flatMap((e) =>
          ['Annual', 'Sick', 'Maternity', 'Compassionate', 'Unpaid', 'Other'].flatMap((type) => {
            const relevant = rows.filter(
              (x) =>
                ['Balance', 'Leave'].includes(x.kind) &&
                x.fields.employee === e.id &&
                x.fields.leaveType === type,
            );
            return relevant.length
              ? [
                  {
                    number: e.fields.number,
                    type,
                    days: relevant.reduce(
                      (n, x) => n + (x.kind === 'Balance' ? 1 : -1) * Number(x.fields.units),
                      0,
                    ),
                  },
                ]
              : [];
          }),
        ),
    };
  }
  const deciding = input.kind === 'Approve' || input.kind === 'Decline';
  const target = all.find((x) => x.id === input.fields.id);
  if (deciding) {
    permit(target && canReview(target));
    if (input.kind === 'Decline') {
      await tx.$executeRaw`update workforce_records set decision='Declined',reason=${crypto.encrypt(input.reason)},reviewer=${who},decided=clock_timestamp() where property_id=${p} and id=${target.id}`;
      await audit('Decline ' + target.id);
      return { ok: true };
    }
  } else {
    permit(allowed(input.kind));
    requireThat(!all.some((x) => x.id === input.id), 'Already submitted');
  }
  const k = deciding ? target!.kind : input.kind,
    v = deciding ? target!.fields : input.fields;
  validate(k, v);
  requireThat(!gates[k] || policy?.[gates[k]] === 'Enabled', 'Disabled by policy');
  if (k === 'Employee' || k === 'Profile') {
    let supervisor: string | undefined = v.supervisor;
    const seen = new Set([v.login || employees.find((x) => x.id === v.employee)?.fields.login]);
    while (supervisor) {
      requireThat(!seen.has(supervisor), 'Supervisor cycle');
      seen.add(supervisor);
      const next = employees.find((x) => x.fields.login === supervisor);
      if (!next) break;
      supervisor = profile(next.id)?.fields.supervisor;
    }
  }
  const same = rows.filter((x) => x.kind === k).map((x) => x.fields);
  const unique = (...keys: string[]) =>
    requireThat(
      !same.some((x) => keys.every((key) => x[key] === v[key])),
      'An approved entry already exists for this selection',
    );
  if (v.employee)
    requireThat(
      employees.some((x) => x.id === v.employee),
      'Unknown employee',
    );
  if (v.login || v.supervisor)
    for (const id of [v.login, v.supervisor].filter(Boolean))
      permit(staff.some((x) => x.id === id));
  if (k === 'Request' && v.requestType === 'Leave')
    requireThat(policy?.leave === 'Enabled', 'Leave requests are disabled');
  if (k === 'Grant') {
    const a = staff.find((x) => x.assignment === v.assignment && !x.outlet);
    permit(a && a.id !== who && a.id !== (target?.author ?? who));
    if (v.action === 'Grant') permit(!staff.some((x) => x.id === a.id && x.duty === 'Payroll'));
  }
  if (k === 'Employee') {
    unique('number');
    if (v.login) unique('login');
  }
  if (k === 'Grade') unique('code', 'start');
  if (k === 'Policy')
    requireThat(
      same.every((x) => x.employer === v.employer),
      'Use one legal employer per property',
    );
  if (k === 'Assignment') {
    requireThat(
      rows.some(
        (x) => x.kind === 'Grade' && x.fields.code === v.grade && x.fields.start <= v.start,
      ),
      'Grade must be approved',
    );
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          x.fields.start <= v.start &&
          x.fields.end >= v.end,
      ),
      'Check contract dates',
    );
    unique('employee', 'start');
  }
  if (k === 'Contract') {
    requireThat(
      rows.some(
        (x) => x.kind === 'Grade' && x.fields.code === v.grade && x.fields.start <= v.start,
      ),
      'Approve the grade first',
    );
    requireThat(
      !same.some((x) => x.employee === v.employee && x.start <= v.end && x.end >= v.start),
      'Overlapping employment terms',
    );
  }
  if (k === 'Exit') unique('employee');
  if (k === 'Bank') requireThat(v.verifiedThrough >= hotel.today, 'Expired verification');
  if (k === 'Payment')
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Bank' &&
          x.fields.employee === v.employee &&
          x.fields.verifiedThrough >= hotel.today,
      ),
      'Verify payee details first',
    );
  if (k === 'Time' || k === 'Leave' || k === 'Contract')
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Exit' &&
          x.fields.employee === v.employee &&
          x.fields.day < (v.end || v.departure.slice(0, 10)),
      ),
      'Check separation date',
    );
  if (k === 'Policy') {
    for (const [flag, rate] of [
      ['NHF', 'housingRate'],
      ['NSITF', 'compensationRate'],
      ['ITF', 'trainingRate'],
    ]) {
      requireThat(
        v[flag] !== 'Enabled' || +v[rate] > 0,
        'Use an evidenced exemption instead of zero rate',
      );
    }
  }
  if (k === 'Time' || k === 'Leave') {
    permit(teamScope(v));
    const a = v.arrival || v.start + 'T00:00',
      b = v.departure || dayOffset(v.end, 1) + 'T00:00';
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          a >= x.fields.start &&
          b <= dayOffset(x.fields.end, 1) + 'T00:00',
      ),
      'Employment terms must cover the interval',
    );
    if (k === 'Time') {
      interval(v);
      requireThat(b <= hotel.now && Number.isInteger(+v.breakMinutes), 'Check departure or break');
    }
    requireThat(
      !rows.some(
        (x) =>
          ['Time', 'Leave'].includes(x.kind) &&
          x.fields.employee === v.employee &&
          (x.fields.arrival || x.fields.start + 'T00:00') < b &&
          (x.fields.departure || dayOffset(x.fields.end, 1) + 'T00:00') > a,
      ),
      'Work or leave already recorded in this interval',
    );
  }
  if (k === 'Adjustment' || k === 'Balance' || k === 'Pool') unique('reference');
  if (k === 'Pool') {
    requireThat(+v.points > 0 && +v.amount > 0, 'Set a positive amount and points');
    unique('period', 'pool');
  }
  if (k === 'Points') {
    unique('employee', 'poolId');
    const pool = rows.find((x) => x.kind === 'Pool' && x.id === v.poolId);
    requireThat(
      pool &&
        +v.points > 0 &&
        pool.fields.period === v.period &&
        same
          .filter((x) => x.poolId === v.poolId)
          .reduce((s, x) => s + amount(x.points), amount(v.points)) <= amount(pool.fields.points),
      'Check period and remaining service points',
    );
  }
  if (k === 'Overtime') {
    unique('work');
    const shift = rows.find(
      (x) => x.kind === 'Time' && x.id === v.work && x.fields.employee === v.employee,
    );
    requireThat(
      shift &&
        shift.fields.arrival.startsWith(v.period) &&
        Number.isInteger(+v.minutes) &&
        +v.minutes > 0 &&
        +v.minutes <= interval(shift.fields).minutes &&
        +v.hourlyRate > 0,
      'Check approved shift, period, minutes and hourly rate',
    );
  }
  if (k === 'Loan') unique('reference');
  if (k === 'Adjustment' && ['Loan', 'Advance'].includes(v.category)) {
    const principal = rows
      .filter(
        (x) =>
          x.kind === 'Loan' &&
          x.fields.employee === v.employee &&
          x.fields.category === v.category &&
          x.fields.day.slice(0, 7) <= v.period,
      )
      .reduce((sum, x) => sum + amount(x.fields.value), 0);
    requireThat(
      same
        .filter((x) => x.employee === v.employee && x.category === v.category)
        .reduce((sum, x) => sum + amount(x.value), amount(v.value)) <= principal,
      'Recovery exceeds approved balance',
    );
  }
  if (k === 'Leave') {
    const available = rows
      .filter((x) => x.fields.employee === v.employee && x.fields.leaveType === v.leaveType)
      .reduce((sum, x) => sum + (x.kind === 'Balance' ? 1 : -1) * amount(x.fields.units), 0);
    requireThat(
      +v.units > 0 &&
        +v.units <= 1 + (Date.parse(v.end) - Date.parse(v.start)) / 86400000 &&
        (v.leaveType === 'Unpaid' || amount(v.units) <= available),
      'Check working days and available leave credits',
    );
  }
  if (k === 'Contract')
    requireThat(
      !employees.some(
        (x) => x.id === v.employee && ['Agency', 'Contractor'].includes(x.fields.employment),
      ),
      'Keep agency and contractor invoices outside direct payroll',
    );
  if (['Adjustment', 'Points', 'Pool', 'Overtime', 'External'].includes(k))
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Reconcile' &&
          rows.some((t) => t.id === x.fields.run && t.fields.period === v.period),
      ),
      'Use a later adjustment for a reconciled period',
    );
  if (k === 'Declaration') unique('employee', 'year', 'reference');
  if (k === 'External') unique('employee', 'scheme', 'period');
  if (k === 'Salary' || k === 'Exception')
    requireThat(
      !same.some(
        (x) =>
          x.employee === v.employee &&
          x.scheme === v.scheme &&
          x.start <= v.end &&
          x.end >= v.start,
      ),
      'Overlapping exception',
    );
  if (k === 'Filing') {
    unique('calendar');
    requireThat(
      rows.some((x) => x.id === v.calendar && x.kind === 'Calendar'),
      'Unknown obligation',
    );
  }
  let lines: Snapshot[] | undefined;
  if (k === 'Run') {
    requireThat(
      policy?.preview === 'Enabled' && policy['Group life'] !== 'Unresolved',
      'Enable previews and resolve group life first',
    );
    requireThat(hotel.currency === 'NGN', 'This preview supports NGN only');
    unique('period', 'reference');
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Reconcile' &&
          rows.some((r) => r.id === x.fields.run && r.fields.period === v.period),
      ),
      'Period already reconciled',
    );
    lines = preview(rows, v.period);
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Inputs changed. Decline and prepare again.',
      );
  }
  if (k === 'Reconcile' || k === 'Payment') {
    const run = rows.find((x) => x.kind === 'Run' && x.id === v.run);
    requireThat(run?.lines, 'Missing approved run');
    if (k === 'Reconcile') {
      permit(run.author !== who);
      requireThat(
        !same.some((x) =>
          rows.some((t) => t.id === x.run && t.fields.period === run.fields.period),
        ),
        'Period already reconciled',
      );
      requireThat(
        JSON.stringify(run.lines) === JSON.stringify(preview(rows, run.fields.period)),
        'Recalculate after changes',
      );
      reconcile(run.lines, v.providerLines);
    } else {
      unique('reference');
      requireThat(
        rows.some((x) => x.kind === 'Reconcile' && x.fields.run === run.id) &&
          amount(v.value) ===
            amount(run.lines.find((x) => x.employee === v.employee)?.details.net ?? ''),
        'Verify reconciled net amount',
      );
      requireThat(
        !same.some((x) => x.run === v.run && x.employee === v.employee && x.outcome !== 'Rejected'),
        'Already settled or unknown response outstanding',
      );
    }
  }
  if (deciding) {
    await tx.$executeRaw`update workforce_records set decision='Approved',reason=${crypto.encrypt(input.reason)},reviewer=${who},decided=clock_timestamp() where property_id=${p} and id=${target!.id}`;
  } else {
    const sealed = crypto.encrypt(JSON.stringify({ fields: v, reason: input.reason, lines }));
    await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed) values(${p},${input.id},${who},${k},${sealed})`;
  }
  await audit(input.kind + ' ' + (deciding ? target!.id : input.id));
  return { ok: true };
}
