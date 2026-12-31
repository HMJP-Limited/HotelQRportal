import { amount, dayOffset, requireThat, type Data } from './model.js';
import { money, payslip, interval, type Entry } from './pay-engine.js';
export function renewals(rows: Entry[], today: string): Data[] {
  const report: Data[] = [];
  for (const e of rows.filter((x) => x.kind === 'Employee')) {
    const own = rows.filter((x) => x.fields.employee === e.id);
    if (own.some((x) => x.kind === 'Exit' && x.fields.day <= today)) continue;
    const seen = new Set<string>();
    for (const x of own) {
      if (!['Document', 'JoinCheck', 'FileReview', 'Contract'].includes(x.kind)) continue;
      const v = x.fields;
      const check = v.documentType || v.joinStep || x.kind;
      if (seen.has(x.kind + check)) continue;
      seen.add(x.kind + check);
      const incomplete = x.kind === 'JoinCheck' && v.milestoneStatus !== 'Completed';
      const due = (incomplete ? v.deadline : v.verifiedThrough) || v.end;
      if (!due || due > dayOffset(today, 30)) continue;
      report.push({
        employee: e.id,
        number: e.fields.number,
        department: e.fields.department,
        check,
        kind: x.kind,
        due,
        owner: v.owner || 'HR',
        priority:
          due < today ? 'Overdue' : due <= dayOffset(today, 7) ? 'This week' : 'Within 30 days',
        action: incomplete ? 'Complete onboarding' : 'Verify renewal',
      });
    }
  }
  return report.sort((a, b) => a.due.localeCompare(b.due));
}
export function correction(rows: Entry[], v: Data) {
  const before: Data = payslip(rows, v.employee, v.period);
  const after: Data = payslip(
    [{ kind: 'Correction', id: 'simulation', fields: v }, ...rows],
    v.employee,
    v.period,
  );
  return ['gross', 'paye', 'deductions', 'net', 'employerCost'].map((metric) => ({
    metric,
    before: before[metric],
    after: after[metric],
    change: money(amount(after[metric], true) - amount(before[metric], true)),
  }));
}
export function attendanceReview(rows: Entry[], now: string): Data[] {
  const out: Data[] = [];
  const work = rows.filter((x) => x.kind === 'Time' || x.kind === 'Duty');
  const refs = new Map<string, Set<string>>();
  for (const r of work.filter((x) => x.kind === 'Time')) {
    const key = r.fields.reference?.trim().toUpperCase();
    if (!key) continue;
    const set = refs.get(key) ?? new Set<string>();
    set.add(r.fields.employee);
    refs.set(key, set);
  }
  for (const e of rows.filter((x) => x.kind === 'Employee')) {
    const shifts = work.filter((x) => x.fields.employee === e.id);
    const actual = shifts.filter((x) => x.kind === 'Time'),
      planned = shifts.filter((x) => x.kind === 'Duty');
    const overlaps = (x: Entry, y: Entry) =>
      x.fields.arrival < y.fields.departure && x.fields.departure > y.fields.arrival;
    for (const x of shifts) {
      const v = x.fields;
      const flags: string[] = [];
      if (x.kind === 'Duty') {
        if (v.departure > now || actual.some((y) => overlaps(x, y))) continue;
        flags.push('Missing verified punches');
      } else {
        const matches = planned.filter((y) => overlaps(x, y));
        if (!matches.length) flags.push('No matching duty');
        if (matches.length && matches.every((y) => y.fields.outlet !== v.outlet))
          flags.push('Different outlet');
        if (actual.some((y) => y !== x && overlaps(x, y))) flags.push('Overlapping punches');
        if ((refs.get(v.reference?.trim().toUpperCase())?.size ?? 0) > 1)
          flags.push('Reference shared across staff');
        if (matches.length === 1) {
          const extra = interval(v).minutes - interval(matches[0].fields).minutes;
          const approved = rows
            .filter((r) => r.kind === 'Overtime' && r.fields.work === x.id)
            .reduce((n, r) => n + Number(r.fields.minutes), 0);
          if (extra > approved) flags.push(extra - approved + ' extra minutes to verify');
          if (approved > Math.max(0, extra)) flags.push('Check overtime against roster');
        }
      }
      if (flags.length)
        out.push({
          staff: e.fields.number,
          outlet: v.outlet,
          arrival: v.arrival,
          departure: v.departure,
          reference: v.reference,
          review: flags.join(' · '),
          followUp:
            rows.find((y) => y.kind === 'AttendanceCase' && y.fields.dutyRef === v.reference)
              ?.fields.disposition || 'Supervisor review',
        });
    }
  }
  return out.sort((a, b) => b.arrival.localeCompare(a.arrival));
}
