import { amount, days, requireThat, type Data } from './model.js';
import { type Entry, interval, money } from './pay-engine.js';
export function calculateCycle(rows: Entry[], v: Data) {
  const employee = rows.find((x) => x.kind === 'Employee' && x.id === v.employee);
  const period = rows.find((x) => x.kind === 'Cycle' && x.id === v.cycleId)?.fields;
  requireThat(employee && period, 'Choose an approved calendar and employee');
  const { start, end, frequency } = period;
  const length = days(start, end) + 1;
  requireThat(
    length > 0 &&
      length <= 31 &&
      (frequency === 'Monthly' ||
        length === ({ Daily: 1, Weekly: 7, Fortnightly: 14 } as Record<string, number>)[frequency]),
    'Check cycle length',
  );
  const own = rows.filter((r) => r.fields.employee === v.employee);
  const overlapping = own
    .filter((r) => r.kind === 'CyclePay')
    .some((r) => {
      const old = rows.find((t) => t.kind === 'Cycle' && t.id === r.fields.cycleId)?.fields;
      return old && old.start <= end && old.end >= start;
    });
  requireThat(!overlapping, 'Overlapping employee pay cycles');
  const shifts = own.filter(
    (x) =>
      x.kind === 'Time' &&
      x.fields.arrival.slice(0, 10) >= start &&
      x.fields.arrival.slice(0, 10) <= end,
  );
  const minutes = shifts.reduce((n, x) => n + interval(x.fields).minutes, 0);
  const attended = new Set(shifts.map((x) => x.fields.arrival.slice(0, 10))).size;
  const rate = amount(v.hourlyRate);
  const earnings =
    v.payBasis === 'Fixed period'
      ? rate
      : v.payBasis === 'Worked days'
        ? attended * rate
        : Math.round((minutes * rate) / 60);
  const gross = earnings + amount(v.amount),
    deductions = amount(v.otherDeductions);
  requireThat(
    Number.isSafeInteger(gross) && gross > 0 && deductions <= gross,
    'Check rate, hours and deductions',
  );
  return {
    employee: employee.id,
    number: employee.fields.number,
    details: {
      start,
      end,
      frequency,
      period: period.period,
      minutes: String(minutes),
      attended: String(attended),
      earnings: money(earnings),
      adjustments: v.amount,
      gross: money(gross),
      deductions: money(deductions),
      net: money(gross - deductions),
    },
  };
}

type RegisterRow = Entry & { lines?: { employee: string; number: string; details: Data }[] };
export function cycleRegister(rows: RegisterRow[]): Data[] {
  const groups = new Map<
    string,
    {
      employee: string;
      period: string;
      staff: string;
      cycles: number;
      net: number;
      paid: number;
      due: number;
    }
  >();
  for (const r of rows) {
    if (r.kind !== 'CyclePay' || !r.lines?.length) continue;
    const { employee, number, details: d } = r.lines[0],
      key = employee + '|' + d.period;
    const group = groups.get(key) ?? {
      employee,
      period: d.period,
      staff: number,
      cycles: 0,
      net: 0,
      paid: 0,
      due: 0,
    };
    const receipt = rows.find(
      (x) =>
        x.kind === 'CycleReceipt' &&
        x.fields.employee === employee &&
        x.fields.period === d.period &&
        x.fields.cycleReference === r.fields.reference,
    );
    group.cycles++;
    group.net += amount(d.net);
    if (receipt) group.paid += amount(receipt.fields.value);
    else group.due += amount(d.net);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => {
    const run = rows.find(
      (x) =>
        x.kind === 'Run' &&
        x.fields.period === g.period &&
        rows.some((t) => t.kind === 'Reconcile' && t.fields.run === x.id),
    );
    const line = run?.lines?.find((l) => l.employee === g.employee)?.details;
    return {
      period: g.period,
      staff: g.staff,
      cycles: String(g.cycles),
      calculated: money(g.net),
      credited: money(g.paid),
      unconfirmed: money(g.due),
      monthlyNet: line?.net ?? 'Awaiting reconciliation',
      status: run ? 'Locked' : g.due ? 'Verify bank evidence' : 'Ready for monthly review',
    };
  });
}
