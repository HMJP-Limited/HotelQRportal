import { amount, type Data, type Member } from './model.js';
import { money, type Entry } from './pay-engine.js';
type Row = Entry & {
  decision?: string | null;
  lines?: { employee: string; number: string; details: Data }[];
};
export function linkExceptions(rows: Row[], staff: { id: string }[]): Data[] {
  const files = rows.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  const ids = new Set(staff.map((x) => x.id));
  const counts = new Map<string, number>();
  const keys = (f: Data) =>
    [f.number?.trim().toUpperCase(), f.login].map((v, i) => (v ? i + '-' + v : ''));
  for (const { fields: f } of files)
    for (const k of keys(f)) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  return files.flatMap(({ fields: f, id }) => {
    const [number, login] = keys(f);
    const issues = [
      !number ? 'Missing number' : counts.get(number)! > 1 ? 'Duplicate number' : '',
      !login
        ? 'Link existing account'
        : !ids.has(f.login)
          ? 'Review inactive or unavailable account'
          : counts.get(login)! > 1
            ? 'Account linked twice'
            : '',
    ].filter(Boolean);
    return issues.length
      ? [{ record: id.slice(-8), number: f.number || '—', next: issues.join(' · ') }]
      : [];
  });
}
export function rates(rows: Entry[], day: string, policy: Data): Data[] {
  const active = rows
    .filter(({ fields: f }) => f.start <= day && (!f.end || day <= f.end))
    .sort((a, b) => b.fields.start.localeCompare(a.fields.start));
  return rows
    .filter(
      (x) =>
        x.kind === 'Employee' &&
        !rows.some((e) => e.kind === 'Exit' && e.fields.employee === x.id && e.fields.day <= day),
    )
    .map((x) => {
      const get = (kind: string) =>
        active.filter((y) => y.kind === kind && y.fields.employee === x.id);
      const terms = get('Contract'),
        overrides = get('Salary'),
        assign = get('Assignment');
      const grade = (assign[0] ?? terms[0])?.fields.grade;
      const base = active.find((r) => r.kind === 'Grade' && r.fields.code === grade);
      const salary = overrides[0] ?? base;
      const value = salary
        ? ['basic', 'housing', 'transport', 'other'].reduce(
            (n, k) => n + amount(salary.fields[k] || '0'),
            0,
          )
        : 0;
      const flags = [
        !terms.length && 'Missing contract',
        terms.length > 1 && 'Overlapping contracts',
        assign.length > 1 && 'Check assignments',
        overrides.length > 1 && 'Review salary overrides',
        !base && 'Missing grade',
        value < amount(policy.minimum || '0') && 'Below minimum',
        policy.end && policy.end < day && 'Renew policy',
      ].filter(Boolean);
      return {
        number: x.fields.number,
        grade: grade || '—',
        source: overrides.length ? 'Override' : base ? 'Grade' : '—',
        monthly: money(value),
        next: flags.join(' · ') || 'Check statutory elections',
      };
    });
}
export function verifyLines(rows: Row[]): Data[] {
  const last = new Map<string, { period: string; net: number }>();
  return rows
    .filter((r) => r.kind === 'Run')
    .sort((a, b) => a.fields.period.localeCompare(b.fields.period))
    .flatMap((r) =>
      (r.lines ?? []).map((l) => {
        const v = l.details;
        const keys = ['employeePension', 'nhf', 'health', 'paye', 'recovery'];
        const prior = last.get(l.employee),
          period = r.fields.period;
        const net = amount(v.net),
          gross = amount(v.gross);
        const expected = gross - keys.reduce((n, k) => n + amount(v[k] || '0'), 0);
        last.set(l.employee, { period, net });
        return {
          period,
          number: l.number,
          net: money(net),
          calculated: money(expected),
          previous: prior?.period ?? '—',
          change: prior ? money(net - prior.net) : '—',
          next:
            prior?.period === period
              ? 'Duplicate employee'
              : keys.some((k) => !v[k]) || !v.deductions
                ? 'Incomplete register'
                : expected !== net || amount(v.deductions) !== gross - net
                  ? 'Investigate deductions'
                  : prior && net !== prior.net
                    ? 'Verify change'
                    : 'Balanced',
        };
      }),
    );
}
import { duties } from './rota.js';
import { dayOffset } from './model.js';
export function coverage(rows: Entry[], day: string): Data[] {
  const start = dayOffset(day, -30);
  const plan = duties(rows);
  const times = rows.filter((x) => x.kind === 'Time').map((x) => x.fields);
  const output: Data[] = [];
  for (const [source, other, label] of [
    [plan, times, 'Duty'],
    [times, plan, 'Time'],
  ] as const) {
    for (const f of source) {
      if (f.departure.slice(0, 10) >= day || f.departure.slice(0, 10) < start) continue;
      let cursor = f.arrival;
      const record = (end: string) =>
        output.push({
          source: label,
          number: rows.find((x) => x.id === f.employee)?.fields.number || '—',
          from: cursor,
          to: end,
          next: label === 'Duty' ? 'Check missing clock or leave' : 'Verify unscheduled time',
        });
      for (const a of other
        .filter(
          (a) => a.employee === f.employee && a.departure > f.arrival && a.arrival < f.departure,
        )
        .sort((a, b) => a.arrival.localeCompare(b.arrival))) {
        if (a.arrival > cursor) record(a.arrival);
        if (a.departure > cursor) cursor = a.departure;
      }
      if (cursor < f.departure) record(f.departure);
    }
  }
  return output;
}
export function costs(rows: Entry[], runs: Row[]): Data[] {
  return runs.flatMap((r) => {
    const buckets = new Map<string, number[]>();
    for (const l of r.lines ?? []) {
      const dept =
        rows.find((x) => x.kind === 'Profile' && x.fields.employee === l.employee)?.fields
          .department ||
        rows.find((x) => x.id === l.employee)?.fields.department ||
        'Unallocated';
      const b = buckets.get(dept) ?? [0, 0, 0, 0];
      b[0] += amount(l.details.employerCost);
      b[1] += amount(l.details.net);
      b[2] += amount(l.details.deductions || '0');
      b[3] += ['employerPension', 'employerHealth', 'nsitf', 'itf'].reduce(
        (n, k) => n + amount(l.details[k] || '0'),
        0,
      );
      buckets.set(dept, b);
    }
    return [...buckets].map(([department, [cost, net, deductions, contributions]]) => {
      const variance = cost - net - deductions - contributions;
      return {
        period: r.fields.period,
        department,
        cost: money(cost),
        net: money(net),
        deductions: money(deductions),
        contributions: money(contributions),
        variance: money(variance),
        next: variance
          ? 'Reconcile journal'
          : department === 'Unallocated'
            ? 'Assign department'
            : 'Balanced',
      };
    });
  });
}
export function pensionChecks(rows: Entry[], runs: Row[]): Data[] {
  const files = rows.filter((x) => x.kind === 'Declaration');
  const normalize = (v: string) => v?.toUpperCase().replace(/\s/g, '');
  return runs.flatMap((r) =>
    (r.lines ?? []).flatMap((l) => {
      const period = r.fields.period,
        year = period.slice(0, 4);
      const yearFiles = files.filter((f) => f.fields.year === year);
      const file = yearFiles.find((x) => x.fields.employee === l.employee)?.fields;
      const total =
        amount(l.details.employeePension || '0') + amount(l.details.employerPension || '0');
      if (!total) return [];
      const pin = normalize(file?.rsa ?? '');
      const duplicate =
        pin &&
        yearFiles.some((x) => x.fields.employee !== l.employee && normalize(x.fields.rsa) === pin);
      return [
        {
          period,
          number: l.number,
          provider: file?.pfa || '—',
          contribution: money(total),
          next:
            !pin || !file?.pfa
              ? 'Complete declaration'
              : duplicate
                ? 'Resolve duplicate registration'
                : 'Match remittance evidence',
        },
      ];
    }),
  );
}
export function recoveryAction(status: string, monitor: string, checks: number) {
  if (monitor !== 'normal') return 'Freeze retries and reconcile with Finance';
  if (status === 'queued' && !checks) return 'Verify dispatch window';
  if (status === 'cleared') return 'Reconcile bank evidence';
  if (status === 'rejected') return 'Verify final rejection before replacement';
  return checks >= 3
    ? 'Escalate with original reference · do not resend'
    : 'Query original reference · do not resend';
}
export function recoveryDrill(): Data[] {
  return ['queued', 'checking', 'attention', 'rejected', 'cleared', 'disputed'].map((scenario) => ({
    scenario,
    action: recoveryAction(
      scenario,
      scenario === 'disputed' ? 'disputed' : 'normal',
      scenario === 'attention' ? 3 : 0,
    ),
  }));
}
import { acceptance, launchSteps } from './workforce-launch.js';
export function readiness(rows: Entry[], today: string, staff: Member[] = []): Data[] {
  const steps = launchSteps(rows, today, staff);
  const trials = acceptance(rows, today);
  const actions = trials.map((x) => ({
    ...x,
    priority:
      x.next !== 'Complete' || x.checked > today
        ? '1 · Verify'
        : x.expires <= dayOffset(today, 14)
          ? '2 · Renew'
          : '3 · Current',
    activity:
      x.test === 'Backup restore'
        ? 'Restore isolated backup and compare totals'
        : x.test === 'QR Admin recovery'
          ? 'Review access and test recovery'
          : x.test === 'Transfer interruption'
            ? 'Simulate lost response and verify no duplicate'
            : 'Demonstrate role tasks and attach evidence',
  }));
  return [
    {
      test: 'Launch prerequisites',
      owner: 'QR Admin',
      checked: today,
      expires: '—',
      priority: steps.some((s) => s.next !== 'Complete') ? '1 · Verify' : '3 · Current',
      activity: steps.filter((s) => s.next !== 'Complete').length + ' outstanding launch steps',
    },
    ...actions,
  ].sort((a, b) => a.priority.localeCompare(b.priority));
}
export function migrationBatch(all: Row[], staff: { id: string; name: string }[]): Data[] {
  const normalize = (s: string) => s.trim().toLowerCase().split(/\s+/).sort().join(' ');
  const files = all.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  return staff
    .filter((s) => !files.some((x) => x.fields.login === s.id))
    .map((s) => {
      const candidates = files.filter(
        (x) => normalize(x.fields.legalName || '') === normalize(s.name),
      );
      const ambiguous =
        staff.filter((x) => normalize(x.name) === normalize(s.name)).length > 1 ||
        candidates.length > 1;
      return {
        legalName: s.name,
        login: s.id,
        candidates: String(candidates.length),
        number: ambiguous ? '' : (candidates[0]?.fields.number ?? ''),
        next: ambiguous
          ? 'Resolve names independently'
          : candidates.length
            ? 'Check existing file before linking'
            : 'Stage a new file for approval',
      };
    });
}
export function renewals(rows: Entry[], day: string): Data[] {
  const terms = rows.filter((x) => x.kind === 'Contract').map((x) => x.fields);
  return terms
    .filter((f) => f.end && f.end >= day && f.end <= dayOffset(day, 60))
    .sort((a, b) => a.end.localeCompare(b.end))
    .map((f) => {
      const starts = terms
        .filter((t) => t !== f && t.employee === f.employee && t.start >= f.start)
        .map((t) => t.start)
        .sort();
      const from = dayOffset(f.end, 1);
      return {
        number: rows.find((e) => e.id === f.employee)?.fields.number ?? '—',
        grade: f.grade,
        end: f.end,
        required: from,
        successor: starts[0] || '—',
        next: !starts.length
          ? 'Request renewal or exit'
          : starts[0] < from
            ? 'Review overlap'
            : starts[0] > from
              ? 'Review coverage gap'
              : 'Continuous',
      };
    });
}
export function collisions(rows: Entry[], day: string): Data[] {
  const result: Data[] = [],
    active = new Map<string, Data>(),
    from = dayOffset(day, -31);
  for (const { fields: f } of rows
    .filter((r) => r.kind === 'Time' && r.fields.departure >= from)
    .sort((a, b) => a.fields.arrival.localeCompare(b.fields.arrival))) {
    const p = active.get(f.employee);
    if (p && p.departure > f.arrival)
      result.push({
        number: rows.find((e) => e.id === f.employee)?.fields.number ?? '—',
        arrival: f.arrival,
        departure: f.departure,
        priorEnd: p.departure,
        next:
          p.arrival === f.arrival && p.departure === f.departure
            ? 'Check duplicate submission'
            : 'Reconcile overlapping clocks',
      });
    if (!p || p.departure < f.departure) active.set(f.employee, f);
  }
  return result;
}
export function trialDelta(rows: Row[]): Data[] {
  const registers = new Map<string, Map<string, number>>();
  for (const r of rows.filter((r) => r.kind === 'Run')) {
    const b = registers.get(r.fields.period) ?? new Map<string, number>();
    for (const l of r.lines ?? []) b.set(l.number, (b.get(l.number) ?? 0) + amount(l.details.net));
    registers.set(r.fields.period, b);
  }
  const [current, last] = [...registers.keys()].sort().reverse();
  if (!last) return [];
  const a = registers.get(current)!,
    b = registers.get(last)!;
  return [...new Set([...a.keys(), ...b.keys()])].map((number) => ({
    number,
    previous: last,
    period: current,
    before: money(b.get(number) ?? 0),
    now: money(a.get(number) ?? 0),
    difference: money((a.get(number) ?? 0) - (b.get(number) ?? 0)),
    check: !a.has(number)
      ? 'Verify exit or omission'
      : !b.has(number)
        ? 'Verify new payee'
        : a.get(number) !== b.get(number)
          ? 'Explain movement'
          : 'Unchanged',
  }));
}
export function journalPreview(runs: Row[]): Data[] {
  return runs.flatMap((r) => {
    const accounts = [
      'employerCost',
      'net',
      'paye',
      'employeePension',
      'employerPension',
      'employeeHealth',
      'employerHealth',
      'nhf',
      'nsitf',
      'itf',
      'recovery',
    ];
    const totals = accounts.map((k) =>
      (r.lines ?? []).reduce(
        (sum, l) => sum + amount(l.details[k === 'employeeHealth' ? 'health' : k] || '0'),
        0,
      ),
    );
    const variance = totals[0] - totals.slice(1).reduce((n, x) => n + x, 0);
    return accounts
      .map((account, i) => ({
        register: r.id,
        period: r.fields.period,
        account,
        debit: money(i ? 0 : totals[i]),
        credit: money(i ? totals[i] : 0),
        variance: money(variance),
        status: variance || !totals[0] ? 'Hold' : 'Balanced preview',
      }))
      .filter((_, i) => !i || totals[i]);
  });
}
export function filingVersions(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Calendar')
    .map(({ id, fields: f }) => {
      const stages = rows
        .filter((x) => x.kind === 'FilingStage' && x.fields.calendar === id)
        .map((x) => x.fields);
      const proof = rows.filter((x) => x.kind === 'Filing' && x.fields.calendar === id);
      const last = stages[0]?.filingStep || 'Not started';
      return {
        scheme: f.scheme,
        period: f.payPeriod,
        deadline: f.deadline,
        stage: last,
        submissions: String(stages.filter((x) => x.filingStep === 'Submitted').length),
        rejections: String(stages.filter((x) => x.filingStep === 'Rejected').length),
        evidence: String(proof.length),
        next:
          last === 'Rejected'
            ? 'Prepare corrected filing'
            : last === 'Closed' && proof.length
              ? 'Archive'
              : f.deadline < today
                ? 'Escalate overdue'
                : !proof.length
                  ? 'Collect independent receipt'
                  : 'Verify status',
      };
    });
}
export function dispatchPriority(
  status: string,
  monitor: string,
  checks: number,
  due: string,
  now: Date,
) {
  if (monitor !== 'normal' || status === 'attention' || checks >= 3)
    return 'Immediate independent review';
  const t = Date.parse((due || '').replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(t)) return 'Check scheduling';
  return t < now.getTime() - 900000 ? 'Overdue · check original reference' : 'Monitor';
}
export function dispatchScenarios(): Data[] {
  return ['queued', 'checking', 'attention'].map((status) => ({
    status,
    action: dispatchPriority(
      status,
      'normal',
      1,
      '2026-01-01 00:00',
      new Date('2026-01-01T00:20Z'),
    ),
    next: recoveryAction(status, 'normal', 1),
  }));
}
export function recoveryAssurance(rows: Entry[], today: string): Data[] {
  const trials = acceptance(rows, today).filter((x) =>
    ['Backup restore', 'QR Admin recovery'].includes(x.test),
  );
  return trials.map((t) => ({
    ...t,
    control:
      t.owner === 'Unassigned'
        ? 'Assign independent reviewer'
        : trials.some((x) => t !== x && x.owner === t.owner)
          ? 'Check independent oversight'
          : t.next === 'Complete'
            ? 'Review evidence at renewal'
            : 'Run isolated rehearsal',
  }));
}
export function trainingPack(rows: Entry[], today: string): Data[] {
  const guides: Record<string, string[]> = {
    'HR file review': [
      'Match account to permanent staff number and check employment and emergency details',
      'Approved sample file and exception list',
    ],
    'Accountant parallel payroll': [
      'Compare a closed period against the trial register by staff number and reconcile liabilities',
      'Signed variance report',
    ],
    'Supervisor attendance': [
      'Replay offline punches and resolve missed or overlapping clock intervals',
      'Reviewed register and exception decisions',
    ],
    'Manager operations': [
      'Follow a Restaurant order through Kitchen and compare the signed handover to the shift report',
      'Sample ticket and independently checked shift totals',
    ],
    'Director oversight': [
      'Verify scope and dual approval on a paid void and compare the audit trail',
      'Redacted approval record',
    ],
    'QR Admin recovery': [
      'Recover a test account and verify MFA with an independent reviewer',
      'Recovery test record without credentials',
    ],
    'Year-end reconciliation': [
      'Tie monthly payroll journals and remittances to annual statements',
      'Reconciliation and filing receipts',
    ],
    'Transfer interruption': [
      'Simulate a timeout and query the original reference before any retry',
      'Evidence of a single settlement',
    ],
    'Backup restore': [
      'Restore a fresh backup on an isolated host and reconcile order and payment counts',
      'Restore log and signed control totals',
    ],
  };
  return acceptance(rows, today).map((x) => ({
    ...x,
    exercise: guides[x.test]?.[0] || 'Review procedure',
    proof: guides[x.test]?.[1] || 'Signed evidence',
  }));
}
export function gradePlan(rows: Entry[], day: string): Data[] {
  const live = rows
    .filter(
      (x) => (!x.fields.start || x.fields.start <= day) && (!x.fields.end || x.fields.end >= day),
    )
    .sort((a, b) => (b.fields.start || '').localeCompare(a.fields.start || ''));
  const contracts = live.filter((x) => x.kind === 'Contract'),
    grades = live.filter((x) => x.kind === 'Grade');
  return Array.from(
    new Set([...grades.map((x) => x.fields.code), ...contracts.map((x) => x.fields.grade)]),
  ).map((code) => {
    const g = grades.find((x) => x.fields.code === code)?.fields;
    const pay = ['basic', 'housing', 'transport', 'other'].reduce(
      (v, k) => v + amount(g?.[k] || '0'),
      0,
    );
    const people = new Set(
      contracts.filter((c) => c.fields.grade === code).map((x) => x.fields.employee),
    );
    const outlets = new Set(
      contracts.filter((c) => c.fields.grade === code).map((x) => x.fields.outlet),
    );
    const gaps = [...outlets].filter(
      (o) =>
        !live.some((x) => x.kind === 'Premium' && x.fields.outlet === o) ||
        !live.some((x) => x.kind === 'DutyPay' && x.fields.outlet === o),
    );
    return {
      grade: code,
      contracts: String(people.size),
      monthlyDefault: money(pay),
      beforeOverrides: money(pay * people.size),
      outletsWithoutBothRates: String(gaps.length),
      next: !g
        ? 'Missing grade'
        : pay < amount(g.floor || '0') || (g.ceiling && pay > amount(g.ceiling))
          ? 'Review grade limits'
          : gaps.length
            ? 'Check weekend, night and holiday eligibility'
            : 'Check individual overrides',
    };
  });
}
export function kioskAudit(rows: Entry[]): Data[] {
  const result: Data[] = [],
    open = new Map<string, Data>();
  function show(f: Data, next: string) {
    result.push({
      number: rows.find((x) => x.id === f.employee)?.fields.number || '—',
      at: new Date(Number(f.captured)).toISOString(),
      direction: f.direction,
      next,
    });
  }
  for (const { fields: f } of rows
    .filter(
      (x) => x.kind === 'KioskEvent' && x.fields.employee && /^\d{13}$/.test(x.fields.captured),
    )
    .sort((a, b) => Number(a.fields.captured) - Number(b.fields.captured))) {
    const p = open.get(f.employee);
    if (f.direction.toUpperCase() === 'IN') {
      if (p) show(p, 'Repeated arrival');
      open.set(f.employee, f);
    } else if (f.direction.toUpperCase() === 'OUT') {
      if (!p) show(f, 'Missing arrival');
      else if (+f.captured - +p.captured > 86400000) show(p, 'Review shift over 24 hours');
      open.delete(f.employee);
    }
  }
  for (const f of open.values()) show(f, 'Awaiting departure');
  return result;
}
export function parallelProof(rows: Row[]): Data[] {
  const result: Data[] = [];
  for (const r of rows.filter((r) => r.kind === 'Run')) {
    const period = r.fields.period,
      refs = rows.filter((x) => x.kind === 'ParallelLedger' && x.fields.period === period),
      lines = r.lines ?? [];
    for (const employee of new Set([
      ...refs.map((x) => x.fields.employee),
      ...lines.map((l) => l.employee),
    ])) {
      const actual = lines.filter((l) => l.employee === employee),
        expected = refs.filter((x) => x.fields.employee === employee);
      const data: Data = {
        period,
        number: actual[0]?.number || rows.find((x) => x.id === employee)?.fields.number || '—',
        next: 'Compare payslip',
      };
      if (actual.length !== 1 || expected.length !== 1)
        data.next = !actual.length
          ? 'Missing payee'
          : !expected.length
            ? 'Obtain reference register'
            : 'Check duplicate entries';
      else
        for (const k of ['gross', 'paye', 'employeePension', 'net', 'employerCost']) {
          const value = actual[0].details[k],
            target = expected[0].fields[k];
          if (!value || !target) {
            data.next = 'Incomplete evidence';
            continue;
          }
          const delta = amount(value) - amount(target);
          data[k + 'Variance'] = money(delta);
          if (delta) data.next = 'Investigate before approval';
        }
      result.push(data);
    }
  }
  return result;
}
export function ledgerProof(rows: Entry[], runs: Row[]): Data[] {
  const evidence = rows.filter((x) => x.kind === 'LedgerCheck');
  return Array.from(new Set([...evidence, ...runs].map((x) => x.fields.period)))
    .sort()
    .map((period) => {
      const registers = runs.filter((r) => r.fields.period === period);
      const journal = journalPreview(registers);
      const checks = evidence.filter((c) => c.fields.period === period);
      const debit = journal.reduce((s, x) => s + amount(x.debit), 0);
      const net = journal.reduce((s, x) => s + (x.account === 'net' ? amount(x.credit) : 0), 0);
      const costGap = debit - amount(checks[0]?.fields.employerCost || '0');
      const netGap = net - amount(checks[0]?.fields.net || '0');
      return {
        period,
        registers: String(registers.length),
        evidence: String(checks.length),
        expense: money(debit),
        net: money(net),
        expenseGap: checks.length === 1 ? money(costGap) : '—',
        netGap: checks.length === 1 ? money(netGap) : '—',
        next:
          !journal.length || journal.some((x) => x.status === 'Hold')
            ? 'Hold · reconcile register'
            : checks.length !== 1
              ? 'Hold · identify one ledger reference'
              : costGap || netGap
                ? 'Hold · investigate differences'
                : 'Matched · independent close review required',
      };
    });
}
export function assuranceCalendar(rows: Entry[], day: string, controls: readonly string[]): Data[] {
  return controls.map((control) => {
    const evidence = rows.filter((r) => r.kind === 'Assurance' && r.fields.control === control);
    const expiry = evidence[0]?.fields.verifiedThrough;
    const days = (Date.parse(expiry || '') - Date.parse(day)) / 86400000;
    return {
      control,
      expires: expiry || '—',
      days: Number.isFinite(days) ? String(days) : '—',
      action: !Number.isFinite(days)
        ? 'Missing · collect independent proof'
        : days < 0
          ? 'Expired · repeat control'
          : days <= 30
            ? 'Renew within 30 days'
            : 'Current · retain evidence',
    };
  });
}
export function compensationExposure(rows: Entry[], day: string): Data[] {
  const active = rows
    .filter(
      (x) => (!x.fields.start || x.fields.start <= day) && (!x.fields.end || x.fields.end >= day),
    )
    .sort((a, b) => (b.fields.start || '').localeCompare(a.fields.start || ''));
  const fixed = (f: Data) =>
    ['basic', 'housing', 'transport', 'other'].reduce((n, k) => n + amount(f[k] || '0'), 0);
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((e) => {
      const own = active.filter((x) => x.fields.employee === e.id);
      const contract = own.find((x) => x.kind === 'Contract')?.fields;
      const overrides = own.filter((x) => x.kind === 'Salary');
      const grade =
        contract &&
        active.find((x) => x.kind === 'Grade' && x.fields.code === contract.grade)?.fields;
      const override = overrides[0]?.fields;
      const pay = grade ? fixed(override || grade) : 0;
      return {
        number: e.fields.number,
        department:
          own.find((r) => r.kind === 'Profile')?.fields.department ||
          e.fields.department ||
          'Unallocated',
        grade: contract?.grade || '—',
        standard: grade ? money(fixed(grade)) : '—',
        monthly: grade ? money(pay) : '—',
        variance: grade ? money(pay - fixed(grade)) : '—',
        expires: override?.end || contract?.end || '—',
        review: !contract
          ? 'Missing current contract'
          : !grade
            ? 'Missing grade'
            : overrides.length > 1
              ? 'Review overlapping overrides'
              : pay < amount(grade.floor || '0') || (grade.ceiling && pay > amount(grade.ceiling))
                ? 'Outside grade limits'
                : override
                  ? 'Check signed override'
                  : 'Grade rate',
      };
    });
}
export function trialSettlement(rows: Row[]): Data[] {
  return rows
    .filter((x) => x.kind === 'Run' && x.lines?.length)
    .flatMap((r) => {
      const lines = r.lines!;
      const expected = lines.reduce((s, l) => s + amount(l.details.net || '0', true), 0);
      const invalid =
        lines.some((l) => amount(l.details.net || '0', true) <= 0) ||
        new Set(lines.map((l) => l.employee)).size !== lines.length;
      const scenarios = [
        ['Confirmed'],
        ['Timeout'],
        ['Failed'],
        ['Timeout', 'Confirmed'],
        ['Confirmed', 'Confirmed'],
        ['Confirmed', 'Failed'],
      ];
      return scenarios.map((events) => {
        const settled = new Set<string>();
        for (const event of events)
          if (event === 'Confirmed' && !invalid)
            for (const line of lines) settled.add(line.employee);
        const paid = lines.reduce(
          (s, l) => s + (settled.has(l.employee) ? amount(l.details.net) : 0),
          0,
        );
        return {
          period: r.fields.period,
          register: r.id.slice(-8),
          scenario: events.join(' → '),
          expected: money(expected),
          simulated: money(paid),
          unresolved: money(expected - paid),
          next: invalid
            ? 'Hold invalid or duplicate payees'
            : events.at(-1) === 'Timeout'
              ? 'Query original reference before retry'
              : events.at(-1) === 'Failed'
                ? paid
                  ? 'Hold conflicting events for review'
                  : 'Review failure before authorised retry'
                : events[0] === 'Confirmed' && events.length === 2
                  ? 'Ignore replay'
                  : 'Match independent bank statement',
        };
      });
    });
}

export function budgets(rows: Entry[], day: string): Data[] {
  const rates = compensationExposure(rows, day);
  return [...new Set(rates.map((r) => r.department))].map((department) => {
    const team = rates.filter((r) => r.department === department);
    const valid = team.filter((r) => r.monthly !== '—');
    const cost = valid.reduce((a, r) => a + amount(r.monthly), 0);
    return {
      department,
      staff: String(team.length),
      missingRates: String(team.length - valid.length),
      monthlyFixed: money(cost),
      annualRunRate: money(cost * 12),
      review: String(team.filter((r) => r.review !== 'Grade rate').length),
    };
  });
}
