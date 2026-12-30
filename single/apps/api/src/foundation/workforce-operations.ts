import { amount, dayOffset, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';
type Run = Entry & { lines?: { employee: string; number: string; details: Data }[] };
const of = (rows: Entry[], kind: string) =>
  rows.filter((r) => r.kind === kind).map((r) => r.fields);
export const checkpoints = [
  'Identity and photo',
  'Employment history',
  'Qualifications',
  'Guarantor',
  'Next of kin',
  'Orientation',
  'Probation review',
];
export function induction(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((e) => {
      const checks = of(rows, 'JoinCheck').filter((f) => f.employee === e.id);
      const pending = checkpoints.filter((step) => {
        const c = checks.find((f) => f.joinStep === step);
        return !c || c.milestoneStatus !== 'Completed' || c.verifiedThrough < today;
      });
      const due = checks.find(
        (c) =>
          pending.includes(c.joinStep) &&
          c === checks.find((d) => d.joinStep === c.joinStep) &&
          c.deadline <= today,
      );
      return {
        staff: e.fields.number,
        progress: Math.round(100 * (1 - pending.length / checkpoints.length)) + '%',
        next: pending.join(', ') || 'Complete',
        due: due?.deadline ?? '—',
        owner: due?.owner ?? '—',
      };
    });
}
export function forecastDemand(rows: Entry[], today: string): Data[] {
  const targets = of(rows, 'Staffing'),
    outlets = new Set(targets.map((x) => x.outlet));
  return [...outlets].flatMap((outlet) =>
    Array.from({ length: 7 }, (_, i) => {
      const day = dayOffset(today, i + 1),
        prior = [1, 2, 3, 4]
          .map((w) => targets.find((t) => t.outlet === outlet && t.day === dayOffset(day, -7 * w)))
          .filter((t): t is Data => !!t);
      const plan = targets.find((t) => t.day === day && t.outlet === outlet);
      return {
        day,
        outlet,
        samples: String(prior.length),
        forecast: prior.length
          ? String(Math.ceil(prior.reduce((a, t) => a + Number(t.units), 0) / prior.length))
          : '—',
        planned: plan?.units ?? '—',
        next: plan ? 'Complete' : 'Set target',
      };
    }),
  );
}
export function parallelLedger(rows: Run[]): Data[] {
  return of(rows, 'ParallelLedger').map((f) => {
    const line = rows
      .find((r) => r.kind === 'Run' && r.fields.period === f.period)
      ?.lines?.find((l) => l.employee === f.employee);
    const expected = (key: string) =>
      key === 'deductions' ? amount(f.gross) - amount(f.net) : amount(f[key]);
    const delta = (key: string) => (line ? money(amount(line.details[key]) - expected(key)) : '—');
    const diffs = ['gross', 'paye', 'employeePension', 'deductions', 'net', 'employerCost'].filter(
      (k) => line && amount(line.details[k]) !== expected(k),
    );
    return {
      period: f.period,
      staff:
        line?.number ??
        rows.find((r) => r.kind === 'Employee' && r.id === f.employee)?.fields.number ??
        '—',
      source: f.reference,
      grossVariance: delta('gross'),
      netVariance: delta('net'),
      check: !line ? 'Register only' : diffs.join(', ') || 'Balanced',
    };
  });
}
export function myChanges(lines: Data[]): Data[] {
  const sorted = [...lines].sort((a, b) => a.period.localeCompare(b.period));
  return sorted
    .map((line, i) => {
      const prev = sorted[i - 1];
      const change = (k: string) => (prev ? money(amount(line[k]) - amount(prev[k])) : '—');
      return {
        period: line.period,
        previous: prev?.period ?? '—',
        gross: line.gross,
        grossChange: change('gross'),
        deductions: line.deductions,
        deductionChange: change('deductions'),
        net: line.net,
        netChange: change('net'),
      };
    })
    .reverse();
}
export function teamProductivity(rows: Entry[]): Data[] {
  const outputs = of(rows, 'HotelOutput');
  return outputs
    .map((f) => {
      const peers = outputs.filter(
        (p) => p.period === f.period && p.measure === f.measure && p.outlet === f.outlet,
      );
      const total = peers.reduce((sum, p) => sum + Number(p.units), 0);
      return {
        period: f.period,
        outlet: f.outlet,
        measure: f.measure,
        staff: rows.find((e) => e.id === f.employee)?.fields.number ?? '—',
        units: f.units,
        teamMean: (total / peers.length).toFixed(2),
        target: f.goalUnits,
        attainment: +f.goalUnits
          ? ((100 * Number(f.units)) / Number(f.goalUnits)).toFixed(1) + '%'
          : '—',
        revenue: f.value,
        rank: String(1 + peers.filter((p) => +p.units > +f.units).length),
      };
    })
    .sort(
      (a, b) =>
        b.period.localeCompare(a.period) ||
        a.outlet.localeCompare(b.outlet) ||
        a.measure.localeCompare(b.measure) ||
        +a.rank - +b.rank,
    );
}
export function departmentBudget(rows: Entry[], runs: Run[]): Data[] {
  return of(rows, 'CostCentre').map((f) => {
    const run = runs.find((r) => r.fields.period === f.period);
    const salary = run?.lines
      ?.filter((l) => rows.find((e) => e.id === l.employee)?.fields.department === f.department)
      .reduce((sum, l) => sum + amount(l.details.employerCost), 0);
    const actual = salary === undefined ? undefined : salary + amount(f.value);
    return {
      period: f.period,
      department: f.department,
      budget: f.budget,
      otherSpend: f.value,
      labour: salary === undefined ? '—' : money(salary),
      actual: actual === undefined ? '—' : money(actual),
      remaining: actual === undefined ? '—' : money(amount(f.budget) - actual),
      next:
        actual === undefined
          ? 'Reconcile payroll'
          : actual > amount(f.budget)
            ? 'Review excess'
            : 'Complete',
    };
  });
}
export function filingActions(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Calendar')
    .map(({ id, fields: f }) => {
      const stage = of(rows, 'FilingStage').find((s) => s.calendar === id)?.filingStep ?? 'Due';
      const receipt = of(rows, 'PortalReceipt').find((s) => s.calendar === id);
      const rejected = stage === 'Rejected' || receipt?.response === 'Rejected';
      return {
        scheme: f.scheme,
        authority: f.authority,
        owner: f.owner,
        deadline: f.deadline,
        stage,
        response: receipt?.response ?? '—',
        reference: receipt?.reference ?? '—',
        next: rejected
          ? 'Resolve rejection'
          : stage === 'Closed'
            ? 'Complete'
            : today > f.deadline
              ? 'Escalate overdue'
              : dayOffset(today, 7) >= f.deadline
                ? 'Due within seven days'
                : 'Scheduled',
      };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}
export function payAnomalies(rows: Run[]): Data[] {
  const runs = rows.filter((r) => r.kind === 'Run');
  return runs.flatMap((run) =>
    (run.lines ?? []).flatMap((l) => {
      const period = run.fields.period;
      const last = runs
        .filter((r) => r.fields.period < period)
        .sort((a, b) => b.fields.period.localeCompare(a.fields.period))
        .find((r) => r.lines?.some((t) => t.employee === l.employee))
        ?.lines?.find((t) => t.employee === l.employee);
      const issues = [
        !rows.some((r) => r.kind === 'Employee' && r.id === l.employee) && 'Missing employee',
        !of(rows, 'Contract').some(
          (c) =>
            c.employee === l.employee &&
            c.start.slice(0, 7) <= period &&
            c.end.slice(0, 7) >= period,
        ) && 'Check contract',
        runs
          .filter((r) => r.fields.period === period)
          .flatMap((r) => r.lines ?? [])
          .filter((t) => t.employee === l.employee || t.number === l.number).length > 1 &&
          'Duplicate',
        last &&
          amount(l.details.gross) * 4 > amount(last.details.gross) * 5 &&
          'Gross increase over 25%',
        of(rows, 'Exit').some((e) => e.employee === l.employee && e.day.slice(0, 7) < period) &&
          'After departure',
      ].filter(Boolean);
      const review = of(rows, 'PayInquiry').find(
        (r) => r.employee === l.employee && r.period === period,
      );
      return issues.length
        ? [
            {
              period,
              staff: l.number,
              flags: issues.join(', '),
              review: review?.finding ?? 'Unreviewed',
              owner: review?.owner ?? '—',
              deadline: review?.deadline ?? '—',
            },
          ]
        : [];
    }),
  );
}
export function monthlyReadiness(rows: Entry[], runs: Run[], period: string): Data[] {
  const contracts = of(rows, 'Contract'),
    exits = of(rows, 'Exit');
  const active = (month: string) =>
    new Set(
      contracts
        .filter(
          (c) =>
            c.start.slice(0, 7) <= month &&
            c.end.slice(0, 7) >= month &&
            !exits.some((e) => e.employee === c.employee && e.day.slice(0, 7) <= month),
        )
        .map((c) => c.employee),
    );
  const before = active(dayOffset(period + '-01', -1).slice(0, 7)),
    after = active(period);
  const left = [...before].filter((id) => !after.has(id)).length;
  const costs = runs
    .filter((r) => r.fields.period < period && r.lines?.length)
    .sort((a, b) => b.fields.period.localeCompare(a.fields.period))
    .slice(0, 3)
    .flatMap((r) => r.lines ?? []);
  const signoff = of(rows, 'CloseTrial').find((t) => t.period === period);
  return [
    {
      period,
      prior: String(before.size),
      active: String(after.size),
      joined: String(after.size - before.size + left),
      left: String(left),
      turnoverOnOpening: before.size ? ((100 * left) / before.size).toFixed(1) + '%' : '—',
      estimatedCost: costs.length
        ? money(
            Math.round(
              (costs.reduce((n, l) => n + amount(l.details.employerCost), 0) * after.size) /
                costs.length,
            ),
          )
        : '—',
      next: signoff?.milestoneStatus === 'Completed' ? 'Complete' : 'Rehearse month end',
      evidence: signoff?.reference ?? '—',
    },
  ];
}
