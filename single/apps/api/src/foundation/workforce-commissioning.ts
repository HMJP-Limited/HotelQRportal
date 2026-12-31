import type { Entry } from './pay-engine.js';
import type { Data } from './model.js';
import { checkpoints } from './workforce-operations.js';
type Row = Entry & {
  decision?: string | null;
  lines?: { employee: string; number: string; details: Data }[];
};
export function commissioning(
  all: Row[],
  staff: { id: string; name: string }[],
  today: string,
): Data[] {
  const roster = new Map(staff.map((x) => [x.id, x.name]));
  const files = all.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  const names = Array.from(roster.values()).map((n) => n.trim().toLowerCase());
  const result: Data[] = [];
  for (const [id, name] of roster) {
    const matches = files.filter((x) => x.fields.login === id);
    const gaps: string[] = [];
    if (names.filter((n) => n === name.trim().toLowerCase()).length > 1 || matches.length > 1)
      gaps.push('Check duplicate identity');
    const e = matches[0];
    if (e?.decision === 'Approved') {
      const refs = all.filter((x) => x.decision === 'Approved' && x.fields.employee === e.id);
      const f = refs.find((x) => x.kind === 'Profile')?.fields ?? e.fields;
      for (const k of ['department', 'emergency', 'contact']) if (!f[k]?.trim()) gaps.push(k);
      if (!roster.has(f.supervisor)) gaps.push('Supervisor');
      if (!f.verifiedThrough || f.verifiedThrough < today) gaps.push('Renew file');
      if (
        !refs.some(
          (x) =>
            x.kind === 'Contract' &&
            x.fields.grade &&
            x.fields.start <= today &&
            (!x.fields.end || x.fields.end >= today),
        )
      )
        gaps.push('Active graded contract');
      if (
        !refs.some(
          (x) => ['Bank', 'Destination'].includes(x.kind) && x.fields.verifiedThrough >= today,
        )
      )
        gaps.push('Bank verification');
      const d = refs.find(
        (x) => x.kind === 'Declaration' && x.fields.year === today.slice(0, 4),
      )?.fields;
      if (!d?.taxId) gaps.push('Tax ID');
      if (!d?.rsa || !d.pfa) gaps.push('Pension details');
      if (refs.some((x) => x.kind === 'Exit' && x.fields.day <= today)) gaps.push('Exit recorded');
    }
    result.push({
      name,
      account: id.slice(-6),
      number: e?.fields.number || '—',
      stage: !e ? 'Draft required' : e.decision === 'Approved' ? 'Approved' : 'Pending approval',
      review:
        gaps.join(' · ') ||
        (!e
          ? 'Link after identity check'
          : e.decision === 'Approved'
            ? 'Run payroll eligibility checks'
            : 'Await reviewer'),
    });
  }
  return result;
}
export function onboarding(rows: Entry[], today: string, employee?: string): Data[] {
  const groups = new Map<
    string,
    { people: number; complete: number; open: number; late: number; missing: number }
  >();
  const requests: Data[] = [];
  for (const e of rows.filter((x) => x.kind === 'Employee' && (!employee || employee === x.id))) {
    const refs = rows.filter((x) => x.fields.employee === e.id);
    if (refs.some((x) => x.kind === 'Exit' && x.fields.day <= today)) continue;
    const dept = (refs.find((x) => x.kind === 'Profile') ?? e).fields.department || 'Unknown';
    const g = groups.get(dept) ?? { people: 0, complete: 0, open: 0, late: 0, missing: 0 };
    g.people++;
    const before = g.open;
    if (!refs.some((x) => x.kind === 'Document' && x.fields.verifiedThrough >= today)) g.missing++;
    for (const step of checkpoints) {
      const f = refs.find((x) => x.kind === 'JoinCheck' && x.fields.joinStep === step)?.fields;
      if (f?.milestoneStatus === 'Completed' && f.verifiedThrough >= today) continue;
      g.open++;
      if (f && (f.deadline < today || f.verifiedThrough < today)) g.late++;
      if (f && f.milestoneStatus !== 'Waived')
        requests.push({
          step,
          deadline: f.deadline,
          status:
            f.verifiedThrough < today
              ? 'Renew evidence'
              : f.deadline < today
                ? 'Overdue'
                : f.milestoneStatus,
          next: 'Contact HR with supporting information',
        });
    }
    if (g.open === before) g.complete++;
    groups.set(dept, g);
  }
  return employee
    ? requests
    : Array.from(groups, ([department, g]) => ({
        department,
        staff: String(g.people),
        complete: String(g.complete),
        progress: Math.round((100 * g.complete) / g.people) + '%',
        openSteps: String(g.open),
        overdueOrExpired: String(g.late),
        withoutCurrentDocument: String(g.missing),
      }));
}
export function integrity(all: Row[], now: string): Data[] {
  const rows = all.filter((x) => x.decision !== 'Declined');
  const found: Data[] = [];
  for (const e of rows.filter((x) => x.kind === 'Employee' && x.decision === 'Approved')) {
    const own = rows.filter((x) => x.fields.employee === e.id);
    const times = own
      .filter((x) => x.kind === 'Time')
      .sort((a, b) => a.fields.arrival.localeCompare(b.fields.arrival));
    const flag = (x: Row, reason: string) =>
      found.push({
        number: e.fields.number,
        outlet: x.fields.outlet,
        start: x.fields.arrival,
        end: x.fields.departure,
        status: x.decision || 'Pending',
        reason,
        reference: x.fields.reference,
      });
    let last: Row | undefined;
    for (const x of times) {
      const f = x.fields;
      if (last && last.fields.departure > f.arrival)
        flag(x, last.fields.arrival === f.arrival ? 'Repeated arrival' : 'Overlapping time');
      if (!last || last.fields.departure < f.departure) last = x;
      const duration = (Date.parse(f.departure + 'Z') - Date.parse(f.arrival + 'Z')) / 60000;
      if (duration > 960 || duration <= Number(f.breakMinutes))
        flag(x, 'Check duration and breaks');
    }
    for (const d of own.filter(
      (x) => x.kind === 'Duty' && x.decision === 'Approved' && x.fields.departure <= now,
    )) {
      const matched = times.filter(
        (x) =>
          x.fields.outlet === d.fields.outlet &&
          x.fields.departure > d.fields.arrival &&
          x.fields.arrival < d.fields.departure,
      );
      if (!matched.length) flag(d, 'Missing time · check leave or duty changes');
      else if (!matched.some((x) => x.decision === 'Approved')) flag(d, 'Time awaiting approval');
    }
  }
  return found;
}
import { amount } from './model.js';
import { money } from './pay-engine.js';
const figures = (f: Data, keys: string[]) => keys.reduce((sum, k) => sum + amount(f[k] || '0'), 0);
export function variances(rows: Row[]): Data[] {
  const history = new Map<string, { period: string; f: Data }>();
  const result: Data[] = [];
  for (const run of rows
    .filter((x) => x.kind === 'Run')
    .sort((a, b) => a.fields.period.localeCompare(b.fields.period))) {
    const period = run.fields.period;
    for (const l of run.lines ?? []) {
      const f = l.details,
        prev = history.get(l.employee);
      const ref = rows.find(
        (x) =>
          x.kind === 'ParallelLedger' &&
          x.fields.period === period &&
          x.fields.employee === l.employee,
      )?.fields;
      const gross = figures(f, ['basic', 'housing', 'transport', 'other', 'variable']);
      const net = gross - figures(f, ['employeePension', 'nhf', 'health', 'paye', 'recovery']);
      const cost = gross + figures(f, ['employerPension', 'employerHealth', 'nsitf', 'itf']);
      const fields = ['gross', 'net', 'paye', 'employeePension', 'employerCost'];
      const changed = (base: Data) =>
        fields.filter((k) => amount(base[k]) !== amount(f[k])).join(', ') || 'Matched';
      result.push({
        period,
        number: l.number,
        previous: prev?.period || 'First run',
        netChange: prev ? money(amount(f.net) - amount(prev.f.net)) : '—',
        history: prev ? changed(prev.f) : 'New',
        reference: ref ? changed(ref) : 'Missing register',
        calculation:
          gross === amount(f.gross) && net === amount(f.net) && cost === amount(f.employerCost)
            ? 'Balanced'
            : 'Investigate components',
      });
      history.set(l.employee, { period, f });
    }
  }
  return result.reverse();
}
export function rewards(rows: Row[]): Data[] {
  return rows
    .filter((x) => x.kind === 'Run')
    .flatMap((run) =>
      (run.lines ?? []).map((l) => {
        const period = run.fields.period;
        const shares = rows
          .filter((x) => x.kind === 'TeamPool' && x.fields.period === period)
          .flatMap((x) =>
            (x.lines ?? [])
              .filter((s) => s.employee === l.employee)
              .map((s) => ({ name: x.fields.incentive, value: amount(s.details.share) })),
          );
        const total = shares.reduce((s, x) => s + x.value, 0);
        const work = rows.filter(
          (x) => x.fields.employee === l.employee && x.fields.period === period,
        );
        const units = work
          .filter((x) => x.kind === 'WorkRate')
          .reduce(
            (s, x) =>
              s +
              Number(
                (BigInt(amount(x.fields.hourlyRate)) * BigInt(amount(x.fields.units)) + 50n) / 100n,
              ),
            0,
          );
        const extras = work.filter(
          (x) =>
            x.kind === 'Adjustment' &&
            ['Tips', 'Feeding allowance', 'Accommodation allowance', 'Meal allowance'].includes(
              x.fields.category,
            ),
        );
        return {
          period,
          number: l.number,
          distribution: shares.map((x) => x.name + ' ' + money(x.value)).join(' · ') || '—',
          pointsResidual: money(amount(l.details.serviceShare || '0') - total),
          casualWork: money(units),
          tipsAndAllowances: money(extras.reduce((s, x) => s + amount(x.fields.value), 0)),
          variable: l.details.variable,
          check:
            total > amount(l.details.serviceShare || '0')
              ? 'Investigate shortfall'
              : 'Review against source',
        };
      }),
    );
}
export function packets(rows: Entry[], today: string): Data[] {
  return rows
    .filter((x) => x.kind === 'Calendar')
    .map(({ fields: f, id }) => {
      const linked = rows.filter((x) => x.fields.calendar === id);
      const template = rows.find(
        (x) =>
          x.kind === 'FilingLayout' &&
          x.fields.authority === f.authority &&
          x.fields.scheme === f.scheme,
      )?.fields;
      const ack = linked.find((x) => x.kind === 'PortalReceipt')?.fields;
      const stage = linked.find((x) => x.kind === 'FilingStage')?.fields.filingStep;
      const proof = linked.find((x) => x.kind === 'Filing');
      const missing = [
        !template && 'Cover instructions',
        ack?.response !== 'Accepted' && 'Acknowledgement',
        !proof && 'Independent evidence',
        stage !== 'Closed' && 'Close',
      ].filter(Boolean);
      return {
        deadline: f.deadline,
        authority: f.authority,
        scheme: f.scheme,
        owner: f.owner,
        action: !missing.length
          ? 'Complete'
          : ack?.response === 'Rejected'
            ? 'Escalate rejection'
            : today > f.deadline
              ? 'Escalate overdue'
              : today === f.deadline
                ? 'Due today'
                : 'Prepare',
        missing: missing.join(' · ') || '—',
        heading: template?.heading || '—',
        instructions: template?.instructions || '—',
        receipt: ack?.reference || '—',
        verification: proof?.fields.reference || '—',
      };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}
import { outcomes } from './treasury-rehearsal.js';
import { journalControl } from './workforce-readiness.js';
export function assurance(rows: Row[], runs: Row[]): Data[] {
  return runs.map((run) => {
    const period = run.fields.period,
      lines = run.lines ?? [];
    const ledger = rows.find((x) => x.kind === 'LedgerCheck' && x.fields.period === period)?.fields;
    const linked = rows.filter((x) => x.fields.run === run.id);
    const missing = outcomes.filter(
      (o) => !linked.some((x) => x.kind === 'Rehearsal' && x.fields.scenario === o),
    );
    const difference = (key: string) =>
      ledger
        ? money(lines.reduce((s, l) => s + amount(l.details[key]), 0) - amount(ledger[key]))
        : 'No register';
    const batches = linked.filter((x) => x.kind === 'Disburse');
    return {
      period,
      expenseDifference: difference('employerCost'),
      netDifference: difference('net'),
      mapping: journalControl(rows, [run]).every((x) => x.check === 'Balanced')
        ? 'Balanced'
        : 'Review',
      duplicates: !lines.length
        ? 'Missing lines'
        : new Set(lines.map((l) => l.employee)).size !== lines.length || batches.length > 1
          ? 'Investigate repeated instruction'
          : 'No repeated staff or live batch',
      missingDrills: missing.join(' · ') || '—',
      independentClose: linked.find((x) => x.kind === 'PayrollClose')?.fields.reference || 'Open',
    };
  });
}
import { departmentMetrics, trials } from './workforce-launch.js';
export function certification(rows: Entry[], today: string): Data[] {
  return Object.keys(departmentMetrics).map((department) => {
    const tests = rows.filter(
      (x) => x.kind === 'DepartmentTrial' && x.fields.serviceTeam === department,
    );
    const required = [
      trials[0],
      trials[2],
      trials[3],
      ...(department === 'Accounts' ? [trials[1], ...trials.slice(6)] : []),
    ];
    const evidence: string[] = [];
    const missing = required.filter((area) => {
      const f = tests.find((x) => x.fields.trialArea === area)?.fields;
      if (!f || f.milestoneStatus !== 'Completed' || f.day > today || f.verifiedThrough < today)
        return true;
      evidence.push(
        area + ' · ' + f.owner + ' · ' + f.reference + ' · valid to ' + f.verifiedThrough,
      );
      return false;
    });
    return {
      department,
      reviewed: today,
      progress: evidence.length + '/' + required.length,
      status: missing.length ? 'Pending' : 'Department checks complete',
      outstanding: missing.join(' · ') || '—',
      signedEvidence: evidence.join(' | ') || '—',
    };
  });
}
