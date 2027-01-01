import { amount, requireThat, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';

type RecordLine = Entry & { lines?: { employee: string; number: string; details: Data }[] };
const keys = [
  'gross',
  'paye',
  'employeePension',
  'otherDeductions',
  'net',
  'employerCost',
] as const;
const sameYear = (a: string, b: string) => a.slice(0, 4) === b.slice(0, 4);
const samePerson = (row: RecordLine, employee: string) =>
  row.kind === 'Run'
    ? row.lines?.some((l) => l.employee === employee)
    : row.fields.employee === employee;
export function verifyProviderTotals(v: Data) {
  requireThat(
    amount(v.gross) > 0 &&
      amount(v.employerCost) >= amount(v.gross) &&
      amount(v.gross) ===
        amount(v.net) + amount(v.paye) + amount(v.employeePension) + amount(v.otherDeductions),
    'Check provider gross, deductions, net and employer cost',
  );
}
export function verifyOpening(k: string, v: Data, rows: RecordLine[], today: string) {
  if (k === 'YearOpening') {
    verifyProviderTotals(v);
    requireThat(v.period < today.slice(0, 7), 'Select a completed opening period');
    requireThat(
      !rows.some(
        (r) =>
          ['YearOpening', 'Run', 'Supplement'].includes(r.kind) &&
          samePerson(r, v.employee) &&
          sameYear(r.fields.period, v.period) &&
          (r.kind === 'YearOpening' || r.fields.period <= v.period),
      ),
      'Opening figures must precede internal pay and can only be entered once per employee and year',
    );
  } else {
    requireThat(
      !rows.some(
        (r) =>
          r.kind === 'YearOpening' &&
          r.fields.employee === v.employee &&
          sameYear(r.fields.period, v.period) &&
          v.period <= r.fields.period,
      ),
      'Period already covered by opening figures',
    );
  }
}

// Control totals only. Do not feed prior employer or off-cycle payments into the
// monthly cash run, statutory returns or an instruction to a bank.
export function yearControls(rows: RecordLine[], runs: RecordLine[]) {
  const sources: Data[] = [];
  function add(employee: string, period: string, source: string, f: Data, reference: string) {
    const number = rows.find((e) => e.kind === 'Employee' && e.id === employee)?.fields.number;
    requireThat(number, 'Unknown annual payee');
    const other =
      source === 'Monthly'
        ? amount(f.deductions) - amount(f.paye) - amount(f.employeePension)
        : amount(f.otherDeductions);
    sources.push({
      number,
      period,
      source,
      reference,
      gross: f.gross,
      paye: f.paye,
      employeePension: f.employeePension,
      otherDeductions: money(other),
      net: f.net,
      employerCost: f.employerCost,
    });
  }
  for (const r of runs)
    for (const l of r.lines ?? [])
      add(l.employee, r.fields.period, 'Monthly', l.details, r.fields.reference);
  for (const r of rows)
    if (['YearOpening', 'Supplement'].includes(r.kind)) {
      const f = r.fields;
      add(
        f.employee,
        f.period,
        r.kind === 'YearOpening' ? 'Opening through' : 'Off-cycle',
        f,
        f.reference,
      );
    }
  sources.sort((a, b) => a.period.localeCompare(b.period) || a.number.localeCompare(b.number));
  const grouped = new Map<string, Data[]>();
  for (const s of sources) {
    const key = s.number + '|' + s.period.slice(0, 4);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(s);
  }
  const totals: Data[] = [];
  for (const group of grouped.values()) {
    const last = group[group.length - 1],
      number = last.number,
      through = last.period;
    const proof = rows.find(
      (r) =>
        r.kind === 'YearCheck' &&
        r.fields.period === through &&
        rows.some(
          (e) => e.kind === 'Employee' && e.id === r.fields.employee && e.fields.number === number,
        ),
    )?.fields;
    const result: Data = {
      number,
      through,
      opening: group.find((s) => s.source === 'Opening through')?.period ?? 'None',
      months: String(group.filter((s) => s.source === 'Monthly').length),
      supplements: String(group.filter((s) => s.source === 'Off-cycle').length),
    };
    const differences: string[] = [];
    for (const key of keys) {
      const sum = group.reduce((n, s) => n + amount(s[key]), 0);
      requireThat(Number.isSafeInteger(sum), 'Year total exceeds supported range');
      result[key] = money(sum);
      if (proof && amount(proof[key]) !== sum)
        differences.push(key + ' ' + money(sum - amount(proof[key])));
    }
    result.reference = proof?.reference || '—';
    result.check = !proof
      ? 'Enter independent year totals'
      : differences.length
        ? 'System less independent · ' + differences.join(', ')
        : 'Matched';
    totals.push(result);
  }
  return { sources, totals };
}
export const recoveryClasses = [
  'Loans',
  'Advances',
  'Dues',
  'Welfare',
  'Staff purchases',
  'Corrections',
  'Total deductions',
];

// Keep the coverage sheet and the preview on the same employment rules.
// A missing contract is a blocker, not an implicit exclusion.
export function payEligibility(person: Entry[], file: Entry, period: string) {
  if (['Agency', 'Contractor'].includes(file.fields.employment)) return 'External invoice';
  const terms = person.filter((t) => t.kind === 'Contract');
  if (!terms.length) return 'Missing employment terms';
  if (person.some((t) => t.kind === 'Exit' && t.fields.day.slice(0, 7) < period))
    return 'Exited before month';
  if (
    !terms.some((t) => t.fields.start.slice(0, 7) <= period && t.fields.end.slice(0, 7) >= period)
  )
    return 'Outside contract';
  return 'Eligible';
}

export function payrollCoverage(rows: RecordLine[], period: string, run?: RecordLine) {
  const result: Data[] = [];
  const files = rows.filter((r) => r.kind === 'Employee');
  for (const file of files) {
    const person = rows.filter((r) => r.fields.employee === file.id);
    const eligible = payEligibility(person, file, period);
    const lines = run?.lines?.filter((l) => l.employee === file.id) ?? [];
    const checks: string[] = [];
    if (lines.length > 1) checks.push('Duplicate payee');
    if (lines.some((l) => l.number !== file.fields.number)) checks.push('Check number');
    if (eligible === 'Eligible') {
      if (run && !lines.length) checks.push('Missing from preview');
      if (!person.some((t) => t.kind === 'Declaration' && t.fields.year === period.slice(0, 4)))
        checks.push('Missing declaration');
      if (!person.some((t) => t.kind === 'Time' && t.fields.arrival.startsWith(period)))
        checks.push('Verify absence of approved hours');
      if (!file.fields.login) checks.push('Arrange private delivery');
    } else if (lines.length) checks.push('Review unexpected pay');
    else if (eligible === 'Missing employment terms') checks.push('Supply contract before preview');
    result.push({
      period,
      number: file.fields.number,
      eligibility: eligible,
      lines: run ? String(lines.length) : 'No run',
      next:
        checks.join(' · ') ||
        (eligible === 'Eligible' ? (run ? 'Included' : 'Check preview') : 'Excluded'),
    });
  }
  for (const l of run?.lines ?? [])
    if (!files.some((f) => f.id === l.employee))
      result.push({
        period,
        number: l.number,
        eligibility: 'Unknown employee',
        lines: '1',
        next: 'Verify identity',
      });
  return result;
}
