import type { Entry } from './pay-engine.js';
import type { Data, Member } from './model.js';
const of = (rows: Entry[], kind: string) =>
  rows.filter((r) => r.kind === kind).map((r) => r.fields);
export const launchTasks = [
  'Legal employer',
  'Departments and employment types',
  'Staff import and login matching',
  'Grades and contracts',
  'Leave and attendance rules',
  'Opening balances',
  'Independent approval routing',
  'Parallel payroll sign-off',
];
export function launchSteps(rows: Entry[], today: string, staff: Member[] = []): Data[] {
  const active = rows.filter(
    (r) =>
      r.kind === 'Employee' &&
      !rows.some((x) => x.kind === 'Exit' && x.fields.employee === r.id && x.fields.day <= today),
  );
  const has = (kind: string) => of(rows, kind).some((f) => !f.start || f.start <= today);
  const logins = active.map((e) => e.fields.login).filter(Boolean);
  const currentGrants = new Map<string, Data>();
  for (const g of of(rows, 'Grant')) {
    const key = g.assignment + '|' + g.duty;
    if (!currentGrants.has(key)) currentGrants.set(key, g);
  }
  const reviewers = [...currentGrants.values()].filter(
    (g) =>
      g.action === 'Grant' && g.duty === 'review' && (!g.accessUntil || g.accessUntil >= today),
  );
  const reviewersByUser = new Set(
    staff
      .filter(
        (m) =>
          !m.outlet &&
          reviewers.some((g) => g.assignment === m.assignment) &&
          !staff.some((a) => a.id === m.id && a.duty === 'Payroll'),
      )
      .map((m) => m.id),
  );
  const approvedTrial = of(rows, 'ParallelSignoff')[0];
  const valid = [
    has('Policy'),
    !!active.length && active.every((e) => e.fields.department && e.fields.employment),
    !!active.length &&
      new Set(logins).size === logins.length &&
      logins.every((login) => staff.some((m) => m.id === login)) &&
      staff.every(
        (m) =>
          logins.includes(m.id) ||
          rows.some(
            (r) =>
              r.kind === 'StaffExclusion' &&
              r.fields.login === m.id &&
              r.fields.verifiedThrough >= today,
          ),
      ),
    !!active.length &&
      active.every((e) =>
        of(rows, 'Contract').some(
          (c) =>
            c.employee === e.id &&
            c.start <= today &&
            c.end >= today &&
            of(rows, 'Grade').some((g) => g.code === c.grade && g.start <= today),
        ),
      ),
    has('Policy'),
    has('OpeningTrial'),
    reviewersByUser.size >= 2,
    !!approvedTrial &&
      comparePeriod(rows).some((r) => r.period === approvedTrial.period && r.next === 'Complete') &&
      acceptance(rows, today).every((v) => v.next === 'Complete'),
  ];
  const steps = launchTasks.map((step, i) => {
    const f = of(rows, 'LaunchStep').find((v) => v.launchTask === step);
    return {
      step,
      owner: f?.owner ?? 'Unassigned',
      renew: f?.verifiedThrough ?? '—',
      next: !valid[i]
        ? 'Review source records'
        : !f || f.verifiedThrough < today || f.milestoneStatus !== 'Completed'
          ? 'Verify evidence'
          : 'Complete',
    };
  });
  const progress =
    Math.floor((100 * steps.filter((s) => s.next === 'Complete').length) / steps.length) + '%';
  return steps.map((s) => ({ ...s, progress }));
}
type EventRow = Entry & { created?: Date };
export function personnelHistory(rows: EventRow[], today: string): Data[] {
  const names = new Map(
    rows
      .filter((r) => r.kind === 'Employee')
      .map((r) => [r.id, r.fields.number + ' · ' + r.fields.legalName]),
  );
  const kinds = new Set([
    'Employee',
    'Profile',
    'Document',
    'FileReview',
    'Personnel',
    'QualificationRecord',
    'Custody',
    'Fitness',
    'Milestone',
    'ProbationReview',
    'ExitStep',
    'ContactRecord',
    'Contract',
    'Assignment',
    'StaffAppraisal',
    'GoalCheck',
    'LifeEvent',
    'Induction',
    'Exit',
    'JoinCheck',
  ]);
  return rows
    .filter((r) => kinds.has(r.kind))
    .map((r) => {
      const f = r.fields;
      const date = f.day || f.start || r.created?.toISOString().slice(0, 10) || today;
      const staff = names.get(r.kind === 'Employee' ? r.id : f.employee) || '—';
      const category =
        f.fileSection ||
        f.documentType ||
        f.joinStep ||
        f.careerEvent ||
        f.assetType ||
        f.milestone ||
        f.handoverStep ||
        r.kind;
      return {
        staff,
        date,
        category,
        record: [
          f.department,
          f.position,
          f.grade,
          f.qualification,
          f.relationship,
          f.movement,
          f.reference,
        ]
          .filter(Boolean)
          .join(' · '),
        renew: f.verifiedThrough || '—',
        next: f.verifiedThrough && f.verifiedThrough < today ? 'Expired at review' : 'Complete',
      };
    })
    .sort((a, b) => a.staff.localeCompare(b.staff) || b.date.localeCompare(a.date));
}
import { dayOffset } from './model.js';
import { duties } from './rota.js';
export function shiftLoad(rows: Entry[], today: string): Data[] {
  const plan = duties(rows).filter(
    (d) =>
      d.arrival.slice(0, 10) >= dayOffset(today, -30) &&
      d.arrival.slice(0, 10) <= dayOffset(today, 30),
  );
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((r) => {
      const jobs = plan.filter((d) => d.employee === r.id);
      const missed = jobs.filter(
        (d) =>
          d.departure.slice(0, 10) < today &&
          !of(rows, 'Time').some(
            (t) => t.employee === r.id && t.arrival < d.departure && t.departure > d.arrival,
          ) &&
          !of(rows, 'AttendanceCase').some((c) => c.dutyRef === d.reference),
      );
      return {
        staff: r.fields.number,
        department: r.fields.department,
        nights: String(jobs.filter((j) => night(j.arrival)).length),
        weekends: String(jobs.filter((j) => weekend(j.arrival)).length),
        unmatched: String(missed.length),
        next: missed.length
          ? 'Review with supervisor · ' + missed.map((m) => m.reference).join(', ')
          : 'Complete',
      };
    });
}
import { night, weekend } from './rota.js';
import { money } from './pay-engine.js';
import { amount } from './model.js';
type Run = Entry & { lines?: { employee: string; number: string; details: Data }[] };
export function comparePeriod(rows: Run[]): Data[] {
  const periods = new Set([...of(rows, 'ParallelLedger'), ...of(rows, 'Run')].map((f) => f.period));
  return [...periods]
    .sort()
    .reverse()
    .map((period) => {
      const lines = rows.find((r) => r.kind === 'Run' && r.fields.period === period)?.lines ?? [];
      const opening = new Map<string, Data>();
      for (const f of of(rows, 'ParallelLedger'))
        if (f.period === period && !opening.has(f.employee)) opening.set(f.employee, f);
      let variance = 0;
      const issues: string[] = [];
      const ids = new Set([...opening.keys(), ...lines.map((l) => l.employee)]);
      for (const id of ids) {
        const a = opening.get(id),
          l = lines.find((s) => s.employee === id),
          b = l?.details;
        variance += (b ? amount(b.net) : 0) - (a ? amount(a.net) : 0);
        const changes = !a
          ? 'Missing register entry'
          : !b
            ? 'Missing payroll line'
            : ['gross', 'employeePension', 'paye', 'net', 'employerCost']
                .filter((k) => amount(a[k]) !== amount(b[k]))
                .join(', ');
        if (changes) issues.push((l?.number || a?.reference) + ' · ' + changes);
      }
      return {
        period,
        employees: String(ids.size),
        netVariance: money(variance),
        exceptions: String(issues.length),
        next: issues.join(' | ') || (ids.size ? 'Complete' : 'Empty period'),
      };
    });
}
export function myAgenda(rows: Entry[], id: string, today: string): Data[] {
  return rows
    .filter(
      (r) =>
        r.fields.employee === id &&
        ['Duty', 'Leave', 'Milestone', 'GoalCheck', 'ExitStep', 'Contract', 'Assignment'].includes(
          r.kind,
        ),
    )
    .map((r) => {
      const f = r.fields;
      return {
        date: f.arrival || f.deadline || f.start || f.day,
        activity: r.kind,
        detail: f.outlet || f.leaveType || f.handoverStep || f.milestone || f.goal || '—',
        until: f.departure || f.end || f.verifiedThrough || f.deadline,
      };
    })
    .filter((r) => r.date && (!r.until || r.until.slice(0, 10) >= today))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export const departmentMetrics: Record<string, string[]> = {
  Restaurant: ['Sales', 'Covers', 'Service minutes', 'Incorrect orders'],
  Bar: ['Sales', 'Stock variance', 'Waste'],
  Housekeeping: ['Rooms serviced', 'Turnaround minutes', 'Passed inspections'],
  Reception: ['Check-ins', 'Booking errors', 'Guest satisfaction'],
  Kitchen: ['Preparation minutes', 'Waste', 'Incorrect orders'],
  Maintenance: ['Response minutes', 'Outstanding repairs'],
  Security: ['Attendance', 'Incidents', 'Response minutes'],
  Accounts: ['Reconciliation exceptions', 'Accounts matched'],
  Stores: ['Stock accuracy', 'Replenishment minutes'],
  Supervision: ['Attendance', 'Compliance'],
};
export function departmentScores(rows: Entry[]): Data[] {
  return of(rows, 'DepartmentResult').map((f) => {
    const down = /minutes|variance|Waste|Incorrect|errors|Outstanding|Incidents|exceptions/.test(
      f.serviceMetric,
    );
    const delta = (+f.units - Number(f.goalUnits)) * (down ? -1 : 1);
    return {
      department: f.serviceTeam,
      period: f.period,
      outlet: f.outlet,
      measure: f.serviceMetric,
      actual: f.units,
      target: f.goalUnits,
      goal: down ? 'At most' : 'At least',
      next: delta >= 0 ? 'Complete' : 'Review with ' + f.owner,
    };
  });
}
export function ledgerBridge(rows: Entry[], runs: Run[]): Data[] {
  const statements = of(rows, 'LedgerCheck');
  const periods = new Set([
    ...statements.map((f) => f.period),
    ...runs.map((r) => r.fields.period),
  ]);
  const data = [...periods].sort().map((period) => {
    const book = statements.find((f) => f.period === period),
      run = runs.find((r) => r.fields.period === period);
    const sum = (key: string) => (run?.lines ?? []).reduce((n, l) => n + amount(l.details[key]), 0);
    const cost = sum('employerCost'),
      net = sum('net');
    const delta = book ? amount(book.employerCost) - cost : 0,
      variance = book ? amount(book.net) - net : 0;
    return {
      period,
      cost,
      net,
      delta,
      variance,
      source: book?.reference ?? '—',
      next: !run
        ? 'Await reconciliation'
        : !book
          ? 'Enter signed ledger balances'
          : delta || variance
            ? 'Investigate differences'
            : 'Complete',
    };
  });
  const output: Data[] = [];
  for (const year of new Set(data.map((r) => r.period.slice(0, 4)))) {
    const months = data.filter((r) => r.period.startsWith(year));
    const total = (key: 'cost' | 'net' | 'delta' | 'variance') =>
      months.reduce((a, b) => a + b[key], 0);
    for (const m of [
      ...months,
      {
        period: year + ' total',
        source: months.length + ' months',
        cost: total('cost'),
        net: total('net'),
        delta: total('delta'),
        variance: total('variance'),
        next:
          months.length === 12 && months.every((x) => x.next === 'Complete')
            ? 'Complete'
            : 'Open year',
      },
    ]) {
      const ready = m.next === 'Complete' || m.next === 'Investigate differences';
      output.push({
        period: m.period,
        employerCost: money(m.cost),
        net: money(m.net),
        costDifference: ready ? money(m.delta) : '—',
        netDifference: ready ? money(m.variance) : '—',
        source: m.source,
        next: m.next,
      });
    }
  }
  return output;
}
type Controlled = Run & { author?: string; reviewer?: string | null };
export function controlExceptions(rows: Controlled[], runs: Controlled[], today: string): Data[] {
  const results: Data[] = [];
  const staff = new Map(rows.filter((x) => x.kind === 'Employee').map((x) => [x.id, x]));
  for (const run of runs) {
    const seen = new Set<string>();
    for (const line of run.lines ?? []) {
      const employee = staff.get(line.employee);
      const current =
        of(rows, 'Profile').find((f) => f.employee === line.employee) ?? employee?.fields;
      const flags: string[] = [];
      if (!employee || employee.fields.number !== line.number) flags.push('Verify staff identity');
      if (seen.has(line.employee)) flags.push('Repeated salary line');
      if (run.author && run.author === run.reviewer) flags.push('Approval conflict');
      if (current && current.verifiedThrough < today) flags.push('Renew staff evidence');
      if (
        of(rows, 'Exit').some(
          (f) => f.employee === line.employee && f.day.slice(0, 7) < run.fields.period,
        )
      )
        flags.push('Review post-exit pay');
      seen.add(line.employee);
      if (flags.length)
        results.push({
          period: run.fields.period,
          staff: line.number,
          reference: run.fields.reference,
          flags: flags.join(' · '),
          next: 'Verify evidence before release',
        });
    }
  }
  return results;
}
export const trials = [
  'HR file review',
  'Accountant parallel payroll',
  'Supervisor attendance',
  'Manager operations',
  'Director oversight',
  'QR Admin recovery',
  'Year-end reconciliation',
  'Transfer interruption',
  'Backup restore',
];
export function acceptance(rows: Entry[], today: string): Data[] {
  return trials.map((test) => {
    const f = of(rows, 'Acceptance').find((v) => v.trialArea === test);
    return {
      test,
      owner: f?.owner ?? 'Unassigned',
      checked: f?.day ?? '—',
      expires: f?.verifiedThrough ?? '—',
      next:
        f?.milestoneStatus === 'Completed' && f.day <= today && f.verifiedThrough >= today
          ? 'Complete'
          : 'Needs evidence',
    };
  });
}
