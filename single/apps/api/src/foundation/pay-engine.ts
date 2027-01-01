import { unpaidPortions } from './leave-accounting.js';
import { premiums } from './rota.js';
import { amount, dayOffset, days, requireThat, type Data } from './model.js';

export type Entry = { id: string; kind: string; fields: Data; decided?: Date | null };
export const money = (n: number) => (n / 100).toFixed(2);
function ratio(n: number, numerator: number, denominator: number) {
  requireThat(
    [n, numerator, denominator].every(Number.isSafeInteger) && denominator > 0,
    'Invalid amount or divisor',
  );
  return Number(
    (BigInt(n) * BigInt(numerator) + BigInt(Math.floor(denominator / 2))) / BigInt(denominator),
  );
}
export function repayments(rows: Entry[]) {
  return rows
    .filter((x) => x.kind === 'Schedule')
    .flatMap(({ fields: v }) => {
      const loan = rows.find(
        (x) =>
          x.kind === 'Loan' && x.fields.employee === v.employee && x.fields.reference === v.loanRef,
      )!;
      const total = amount(loan.fields.value);
      const paid = (i: number) => ratio(total, i, +v.units);
      return Array.from({ length: +v.units }, (_, i) => {
        const date = new Date(v.period + '-01T00:00:00Z');
        date.setUTCMonth(date.getUTCMonth() + i);
        return {
          employee: v.employee,
          loan: v.loanRef,
          period: date.toISOString().slice(0, 7),
          instalment: money(paid(i + 1) - paid(i)),
          scheduledBalance: money(total - paid(i + 1)),
        };
      });
    });
}
export function parseTable(value: string) {
  const lines = value.trim().split(/\r?\n/);
  requireThat(lines.length >= 2 && lines.length <= 16, 'Enter 2 to 16 bands');
  let previous = -1;
  return lines.map((s, index) => {
    const parts = s.split(',').map((v) => v.trim());
    const [width, rate] = parts;
    requireThat(
      parts.length === 2 &&
        (index === lines.length - 1 ? width === 'unlimited' : /^[1-9]\d{0,10}$/.test(width)) &&
        /^\d{1,2}$/.test(rate) &&
        +rate > previous,
      'Check increasing rates and widths',
    );
    previous = +rate;
    return [width === 'unlimited' ? Infinity : +width, +rate];
  });
}
export function annualTax(income: number, bands?: number[][]) {
  let rest = Math.max(0, income),
    tax = 0;
  for (const [width, rate] of bands ?? [
    [800000, 0],
    [2200000, 15],
    [9000000, 18],
    [13000000, 21],
    [25000000, 23],
    [Infinity, 25],
  ]) {
    const part = Math.min(rest, width * 100);
    tax += ratio(part, rate, 100);
    rest -= part;
  }
  return tax;
}
export function interval(v: Data) {
  const stamp = (s: string) => Date.parse(s + ':00Z') / 60000;
  const start = stamp(v.arrival),
    end = stamp(v.departure);
  requireThat(
    end > start &&
      end - start <= 1440 &&
      /^\d+$/.test(v.breakMinutes) &&
      Number(v.breakMinutes) < end - start,
    'Check clock times and unpaid breaks',
  );
  return { start, end, minutes: end - start - Number(v.breakMinutes) };
}
export function enforceLimits(
  rows: Entry[],
  start: string,
  gross: number,
  charges: Record<string, number>,
) {
  for (const { fields: f } of rows.filter(
    (r) => r.kind === 'RecoveryLimit' && r.fields.start <= start && r.fields.end >= start,
  )) {
    const value = charges[f.recoveryClass];
    requireThat(
      Number.isSafeInteger(value) &&
        BigInt(value) * 10000n <= BigInt(gross) * BigInt(amount(f.percent)),
      'Review recovery limit for ' + f.recoveryClass,
    );
  }
}

// Inputs are approved, latest approval first. All monetary arithmetic is in kobo.
export function payslip(rows: Entry[], employee: string, period: string) {
  const start = period + '-01';
  const end = dayOffset(start, 32 - new Date(dayOffset(start, 32)).getUTCDate());
  const count = days(start, end) + 1;
  const person = rows.filter((x) => x.fields.employee === employee);
  const latest = (source: Entry[], kind: string, day: string) =>
    source
      .filter(
        (r) => r.kind === kind && r.fields.start <= day && (!r.fields.end || r.fields.end >= day),
      )
      .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0];
  const config = latest(rows, 'Policy', end)?.fields;
  requireThat(
    config?.preview === 'Enabled',
    'Enable the monthly preview for this period in QR Admin',
  );
  const terms = person.filter((x) => x.kind === 'Contract');
  const exit = person.find((x) => x.kind === 'Exit')?.fields.day;
  const components = ['basic', 'housing', 'transport', 'other'];
  const sums = [0, 0, 0, 0];
  const leave = unpaidPortions(person, start, end);
  let paidUnits = 0,
    unpaidUnits = 0;
  const applied = new Set<string>();
  const rates = new Set<string>();
  for (let i = 0; i < count; i++) {
    const day = dayOffset(start, i);
    const job = (latest(person, 'Assignment', day) ?? latest(terms, 'Contract', day))?.fields;
    if (!job || (exit && day > exit)) {
      for (const item of leave)
        if (item.v.start <= day && item.v.end >= day) item.bases.add('inactive');
      continue;
    }
    const grade = latest(
      rows.filter((x) => x.fields.code === job.grade),
      'Grade',
      day,
    )?.fields;
    requireThat(grade, 'Missing approved grade for ' + day);
    const rule = latest(
      rows.filter((x) => x.fields.grade === job.grade),
      'StepPolicy',
      day,
    )?.fields;
    const baseDay = latest(terms, 'Contract', day)?.fields.start ?? job.start;
    const anniversary = Math.max(
      0,
      +day.slice(0, 4) - Number(baseDay.slice(0, 4)) - Number(day.slice(5) < baseDay.slice(5)),
    );
    const rate = latest(person, 'Salary', day)?.fields ?? grade;
    requireThat(
      components.reduce((sum, k) => sum + amount(rate[k]), 0) >= amount(config.minimum),
      'Monthly rate below configured floor',
    );
    rates.add(job.grade + (rate !== grade ? ' (override)' : ''));
    const values = components.map((k) => {
      const base = amount(rate[k]);
      return (
        base + (rule && rate === grade ? ratio(base, anniversary * amount(rule.percent), 10000) : 0)
      );
    });
    const current = leave.filter((item) => item.v.start <= day && day <= item.v.end);
    requireThat(current.length <= 1, 'Resolve overlapping approved unpaid leave');
    let deduction = 0;
    for (const item of current) {
      const basis = rule?.unpaidRule ?? 'Review only';
      applied.add(basis);
      item.bases.add(basis === 'Prorate' ? JSON.stringify([basis, values]) : basis);
      if (basis === 'Prorate') {
        item.prorated = true;
        requireThat(
          !item.partial || (start <= item.v.start && item.v.end <= end),
          'List unpaid dates across payroll months',
        );
        deduction = item.unitsFor(day);
      } else if (basis === 'Calendar dates') deduction = 100;
    }
    values.forEach((v, j) => {
      sums[j] += v * (100 - deduction);
    });
    paidUnits += 100 - deduction;
    unpaidUnits += deduction;
  }
  for (const item of leave)
    requireThat(
      !item.partial || item.bases.size <= 1 || !item.prorated,
      'List exact unpaid working dates across changes in salary, policy or employment',
    );
  requireThat(
    paidUnits > 0,
    unpaidUnits
      ? 'Entire period unpaid. Review separately before approving payroll.'
      : 'No active employment in this month',
  );
  const paidDays = paidUnits / 100,
    unpaidDays = unpaidUnits / 100;
  const [basic, housing, transport, other] = sums.map((x) => ratio(x, 1, count * 100));
  const lines = person.filter(
    (x) =>
      (x.kind === 'Adjustment' && x.fields.period === period) ||
      (x.kind === 'Recurring' &&
        x.fields.start <= start &&
        x.fields.end >= end &&
        !person.some(
          (stop) =>
            stop.kind === 'StopRecurring' &&
            stop.fields.originalRef === x.fields.reference &&
            stop.fields.period <= period,
        )),
  );
  const additional = person
    .filter((x) => x.kind === 'WorkRate' && x.fields.period === period)
    .reduce((sum, x) => sum + ratio(amount(x.fields.hourlyRate), amount(x.fields.units), 100), 0);

  const total = (category: string) =>
    lines
      .filter((x) => x.fields.category === category)
      .reduce((sum, x) => sum + amount(x.fields.value), 0);
  const extra = premiums(rows, employee, period);
  const overtime =
    extra.overtime +
    person
      .filter((x) => x.kind === 'Overtime' && x.fields.period === period)
      .reduce((n, x) => n + ratio(amount(x.fields.hourlyRate), Number(x.fields.minutes), 60), 0);
  // Cumulative rounding distributes every kobo once in stable employee order.
  let serviceShare = rows
    .filter((x) => x.kind === 'TeamPool' && x.fields.period === period)
    .reduce((n, x) => {
      const line = (x as Entry & { lines: { employee: string; details: Data }[] }).lines.find(
        (l) => l.employee === employee,
      );
      return n + (line ? amount(line.details.share) : 0);
    }, 0);
  for (const pool of rows.filter((x) => x.kind === 'Pool' && x.fields.period === period)) {
    const assigned = rows.filter((x) => x.kind === 'Points' && x.fields.poolId === pool.id);
    const points = assigned.find((x) => x.fields.employee === employee);
    if (!points) continue;
    const prior = assigned
      .filter((x) => x.fields.employee < employee)
      .reduce((n, x) => n + amount(x.fields.points), 0);
    const part = (n: number) => ratio(amount(pool.fields.amount), n, amount(pool.fields.points));
    serviceShare += part(prior + amount(points.fields.points)) - part(prior);
  }
  const corrections = person.filter((r) => r.kind === 'Correction' && r.fields.period === period);
  const correction = (mode: string) =>
    corrections
      .filter((r) => r.fields.treatment === mode)
      .reduce((n, r) => n + amount(r.fields.value), 0);
  const variable =
    extra.night +
    extra.weekendPay +
    extra.splitPay +
    extra.holiday +
    correction('Arrears') +
    overtime +
    serviceShare +
    additional +
    person
      .filter((x) => x.kind === 'SalesBonus' && x.fields.period === period)
      .reduce(
        (n, x) =>
          n + amount((x as Entry & { lines: { details: Data }[] }).lines[0].details.commission),
        0,
      ) +
    [
      'Transport allowance',
      'Performance bonus',
      'Thirteenth month',
      'Leave allowance',
      'Tips',
      'Holiday allowance',
      'Feeding allowance',
    ].reduce((s, k) => s + total(k), 0) +
    total('Bonus') +
    total('Arrears') +
    total('Meal allowance') +
    total('Accommodation allowance') +
    total('Notice pay') +
    total('Leave payout') +
    total('Severance') +
    total('Gratuity') +
    total('Commission') +
    total('Acting');
  const scheduled = repayments(person)
    .filter((x) => x.period === period)
    .reduce((n, x) => n + amount(x.instalment), 0);
  const paidPeriods = person
    .filter((x) => x.kind === 'CycleReceipt' && x.fields.period === period)
    .reduce((s, x) => s + amount(x.fields.value), 0);
  const staffPurchases = person
    .filter((x) => x.kind === 'StaffPurchase' && x.fields.period === period)
    .reduce((sum, x) => sum + amount(x.fields.value), 0);
  const recovery =
    staffPurchases +
    paidPeriods +
    scheduled +
    correction('Recovery') +
    total('Loan') +
    total('Welfare') +
    total('Dues') +
    total('Advance');
  const gross = basic + housing + transport + other + variable;
  const proof = person.find(
    (x) => x.kind === 'Declaration' && x.fields.year === period.slice(0, 4),
  )?.fields;
  requireThat(proof, 'Approve the tax year declaration first');
  const notes: string[] = [];
  if (paidDays !== count || variable) notes.push('Annualisation needs provider review');
  const scheme = (key: string, base: number, defaultRate: string) => {
    const option = latest(
      person.filter((x) => x.fields.scheme === key),
      'Exception',
      end,
    )?.fields;
    const mode = option?.mode ?? config[key];
    if (option?.mode === 'Enabled')
      requireThat(amount(option.percent) >= amount(defaultRate), 'Pension override below policy');
    if (key === 'PAYE') {
      const evidence = person.find((x) => x.kind === 'Cumulative' && x.fields.period === period);
      if (evidence) {
        requireThat(mode === 'External', 'Set PAYE to External for cumulative evidence');
        const due = amount(evidence.fields.liability) - amount(evidence.fields.withheld);
        requireThat(due >= 0, 'Resolve credits with your provider');
        notes.push('PAYE from verified cumulative figures');
        return due;
      }
    }
    if (mode === 'Exempt') return 0;
    if (mode === 'External') {
      const input = person.find(
        (x) => x.kind === 'External' && x.fields.scheme === key && x.fields.period === period,
      );
      requireThat(input, 'Missing external evidence for ' + key);
      return amount(input.fields.value);
    }
    requireThat(mode === 'Enabled', 'Resolve ' + key + ' applicability before calculation');
    return ratio(base, amount(option?.percent || defaultRate), 10000);
  };
  const base = config.pensionBase === 'Gross' ? gross : basic + housing + transport;
  const employeePension = scheme('Employee pension', base, config.employeeRate);
  const employerPension = scheme('Employer pension', base, config.employerRate);
  requireThat(
    (employeePension === 0 && employerPension === 0) ||
      (employeePension === 0
        ? employerPension >= ratio(base, 20, 100)
        : employeePension >= ratio(base, 8, 100) && employerPension >= ratio(base, 10, 100)),
    'Check pension minimums and employer-only coverage',
  );
  const nhf = proof.housingElection === 'Yes' ? scheme('NHF', gross, config.housingRate) : 0;
  const health = scheme('Employee health', gross, config.healthRate);
  const employerHealth = scheme('Employer health', gross, config.coverRate);
  const nsitf = scheme('NSITF', gross, config.compensationRate);
  const itf = scheme('ITF', gross, config.trainingRate);
  const taxMode =
    latest(
      person.filter((x) => x.fields.scheme === 'PAYE'),
      'Exception',
      end,
    )?.fields.mode ?? config.PAYE;
  const benefits = person.filter((r) => r.kind === 'BenefitValue' && r.fields.period === period);
  const nonCash = benefits.reduce((n, x) => n + amount(x.fields.value), 0);
  const taxableBenefit = benefits
    .filter((b) => b.fields.benefitBasis === 'Include in PAYE estimate')
    .reduce((n, x) => n + amount(x.fields.value), 0);
  requireThat(
    !taxableBenefit || taxMode === 'Enabled',
    'Use the approved provider treatment for non-cash benefits',
  );
  requireThat(
    taxMode === 'External' ||
      !benefits.some((b) => b.fields.benefitBasis === 'Included by provider'),
    'Confirm external PAYE treatment for benefits',
  );
  if (nonCash) notes.push('Non-cash benefit valuation excludes cash pay');
  const rentRelief = Math.min(50000000, ratio(amount(proof.rent), 20, 100));
  const chargeable = Math.max(
    0,
    (gross + taxableBenefit - employeePension - nhf - health) * 12 -
      rentRelief -
      amount(proof.otherRelief),
  );
  const table = rows
    .filter((x) => x.kind === 'TaxTable' && x.fields.start <= start)
    .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0];
  const annual = annualTax(chargeable, table ? parseTable(table.fields.instructions) : undefined);
  const paye = scheme('PAYE', ratio(annual, 1, 12), '100');
  const net = gross - employeePension - nhf - health - paye - recovery;
  if (staffPurchases)
    requireThat(
      (gross - net) * 3 <= gross,
      'Review deductions exceeding one third of gross pay before recovering staff purchases',
    );
  requireThat(net >= 0 && gross > 0, 'Check pay and deductions');
  const time = person
    .filter((x) => x.kind === 'Time' && x.fields.arrival.startsWith(period))
    .reduce((sum, x) => sum + interval(x.fields).minutes, 0);
  const deductions = gross - net,
    employerCost = gross + employerPension + employerHealth + nsitf + itf;
  enforceLimits(rows, start, gross, {
    Loans: scheduled + total('Loan'),
    Advances: total('Advance'),
    Dues: total('Dues'),
    Welfare: total('Welfare'),
    'Staff purchases': staffPurchases,
    Corrections: correction('Recovery'),
    'Total deductions': deductions,
  });
  const results = {
    ...(nonCash ? { nonCash, taxableBenefit } : {}),
    basic,
    housing,
    transport,
    other,
    variable,
    overtime,
    nightPremium: extra.night,
    ...(extra.weekendPay || extra.splitPay
      ? { weekendPay: extra.weekendPay, splitPay: extra.splitPay }
      : {}),
    holidayPremium: extra.holiday,
    serviceShare,
    gross,
    employeePension,
    employerPension,
    nhf,
    health,
    employerHealth,
    nsitf,
    itf,
    rentRelief,
    chargeable,
    annual,
    paye,
    ...(paidPeriods ? { paidPeriods } : {}),
    scheduled,
    ...(staffPurchases ? { staffPurchases } : {}),
    recovery,
    deductions,
    net,
    employerCost,
  };
  return {
    ruleVersion: table
      ? 'NG · ' + table.fields.start + ' / ' + table.id
      : 'NG · baseline 2026 / monthly estimate v1',
    taxYear: period.slice(0, 4),
    taxApprovedOn:
      table?.decided?.toISOString() ?? (table ? 'See approval record' : 'Built-in estimate'),
    taxSource: table?.id ?? 'baseline-2026-v1',
    taxEffective: table?.fields.start ?? '2026-01-01',
    taxMode,
    leaveBasis: [...applied].join(', ') || 'No unpaid leave',
    calendarDays: String(count),
    timeBasis: 'Arrival month',
    grades: [...rates].join(', '),
    paidDays: String(paidDays),
    unpaidDays: String(unpaidDays),
    approvedMinutes: String(time),
    checks: notes.join(', ') || 'Confirm year-to-date and eligibility',
    ...Object.fromEntries(Object.entries(results).map(([k, v]) => [k, money(v)])),
  };
}
