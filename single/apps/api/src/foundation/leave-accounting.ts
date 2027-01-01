import { z } from 'zod';
import { amount, days, dayOffset, requireThat, type Data } from './model.js';
import type { Entry } from './pay-engine.js';

// Units are stored as hundredths of one working day, never as floating point totals.
export function leavePlan(v: Data) {
  const span = days(v.start, v.end) + 1;
  const units = v.units === undefined ? span * 100 : amount(v.units);
  requireThat(
    Number.isInteger(span) && span > 0 && units > 0 && units <= span * 100,
    'Check leave period and working days',
  );
  const dates = new Map<string, number>();
  if (v.leaveDates?.trim()) {
    requireThat(v.leaveType === 'Unpaid', 'Only unpaid leave needs a breakdown');
    let total = 0;
    for (const line of v.leaveDates.trim().split(/[\n,]/)) {
      const [date, value = '1', extra] = line
        .trim()
        .split('=')
        .map((s) => s.trim());
      const n = amount(value);
      requireThat(
        extra === undefined &&
          z.iso.date().safeParse(date).success &&
          date >= v.start &&
          date <= v.end &&
          !dates.has(date) &&
          n > 0 &&
          n <= 100,
        'Check each unpaid date and use at most one unit per date',
      );
      dates.set(date, n);
      total += n;
    }
    requireThat(total === units, 'Unpaid dates must add up to working days');
  }
  return { dates, span, units };
}

// Explicit dates are necessary when picking a different day could change the
// amount or pay period. For one constant rate only the total units matter.
export function unpaidPortions(person: Entry[], start: string, end: string) {
  return person
    .filter(
      (r) =>
        r.kind === 'Leave' &&
        r.fields.leaveType === 'Unpaid' &&
        r.fields.start <= end &&
        r.fields.end >= start,
    )
    .map((r) => {
      const v = r.fields;
      const { dates, span, units } = leavePlan(v);
      return {
        v,
        partial: !dates.size && units < span * 100,
        bases: new Set<string>(),
        prorated: false,
        unitsFor(day: string) {
          if (dates.size) return dates.get(day) ?? 0;
          const i = days(v.start, day);
          return Math.round((units * (i + 1)) / span) - Math.round((units * i) / span);
        },
      };
    });
}

export function leaveBalance(rows: Entry[], employee: string, leaveType: string) {
  return rows
    .filter(
      (x) =>
        x.fields.employee === employee &&
        x.fields.leaveType === leaveType &&
        ['Balance', 'Leave', 'Accrual'].includes(x.kind),
    )
    .reduce((sum, x) => sum + (x.kind === 'Leave' ? -1 : 1) * amount(x.fields.units), 0);
}
export function validateLeaveChange(
  k: string,
  v: Data,
  rows: Entry[],
  closed: string[],
  today: string,
) {
  if (k === 'Leave') {
    const plan = leavePlan(v);
    if (
      v.leaveType === 'Unpaid' &&
      plan.units < plan.span * 100 &&
      v.start.slice(0, 7) !== v.end.slice(0, 7)
    )
      requireThat(plan.dates.size, 'List unpaid working dates when leave spans payroll months');
    requireThat(
      !closed.some((period) => period >= v.start.slice(0, 7) && period <= v.end.slice(0, 7)),
      'Use a correction for reconciled leave',
    );
  }
  if (k === 'CancelLeave') {
    const original = rows.find(
      (x) => x.kind === 'Leave' && x.id === v.leaveId && x.fields.employee === v.employee,
    );
    requireThat(original, 'Select an active leave entry for that employee');
    requireThat(
      !closed.some(
        (period) =>
          period >= original.fields.start.slice(0, 7) && period <= original.fields.end.slice(0, 7),
      ),
      'Use a correction for reconciled leave',
    );
  }
  if (k === 'Accrual' || k === 'Balance') {
    requireThat(
      v.leaveType !== 'Unpaid' && amount(v.units) > 0,
      'Only credit positive paid leave units',
    );
    if (k === 'Accrual') {
      const start = v.period + '-01';
      const end = dayOffset(start, 32 - new Date(dayOffset(start, 32)).getUTCDate());
      requireThat(
        end < today &&
          rows.some(
            (x) =>
              x.kind === 'Contract' &&
              x.fields.employee === v.employee &&
              x.fields.start <= end &&
              x.fields.end >= start,
          ) &&
          !rows.some(
            (x) => x.kind === 'Exit' && x.fields.employee === v.employee && x.fields.day < start,
          ),
        'Accrue only for a completed month of employment',
      );
      requireThat(
        !rows.some(
          (x) =>
            x.kind === k &&
            x.fields.employee === v.employee &&
            x.fields.leaveType === v.leaveType &&
            x.fields.period === v.period,
        ),
        'Monthly leave already credited',
      );
    }
  }
}
