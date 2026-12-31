import { dayOffset, type Data, requireThat, amount } from './model.js';
import type { Entry } from './pay-engine.js';
export function renewals(rows: Entry[], id: string, today: string): Data[] {
  const reminders: Data[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const f = r.fields;
    if (!(
      (r.id === id && r.kind === 'Employee') ||
      (f.employee === id && ['Profile', 'Document', 'Contract'].includes(r.kind))
    ))
      continue;
    const item =
      r.kind === 'Document'
        ? f.documentType
        : r.kind === 'Employee' || r.kind === 'Profile'
          ? 'Contact and identity review'
          : 'Contract';
    const due = f.verifiedThrough || f.end;
    if (!item || !due || seen.has(item)) continue;
    seen.add(item);
    if (due <= dayOffset(today, 30))
      reminders.push({ item, due, status: due < today ? 'Overdue' : 'Due within 30 days' });
  }
  return reminders.sort((a, b) => a.due.localeCompare(b.due));
}
import { duties } from './rota.js';
import { coverage } from './operations324.js';
import { interval, money } from './pay-engine.js';

export function attendanceAudit(
  rows: (Entry & { author?: string })[],
  now: string,
  zone: string,
): Data[] {
  const local = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
  const events = rows
    .filter((x) => x.kind === 'KioskEvent')
    .sort((a, b) => +a.fields.captured - +b.fields.captured);
  const output: Data[] = [];
  for (const staff of rows.filter((x) => x.kind === 'Employee')) {
    const number = staff.fields.number;
    const times = rows
      .filter((t) => t.kind === 'Time' && t.fields.employee === staff.id)
      .map((t) => t.fields);
    const plan = duties(rows).filter(
      (t) =>
        t.employee === staff.id &&
        t.departure <= now &&
        t.departure >= dayOffset(now.slice(0, 10), -31),
    );
    for (const d of plan) {
      const worked = times.filter((t) => t.arrival < d.departure && t.departure > d.arrival);
      const excused = rows.some(
        (x) =>
          x.kind === 'Leave' &&
          x.fields.employee === staff.id &&
          x.fields.start < d.departure &&
          dayOffset(x.fields.end, 1) > d.arrival,
      );
      const status = excused
        ? 'Check approved leave'
        : !worked.length
          ? 'Missing hours'
          : worked.length > 1
            ? 'Split hours'
            : worked[0].outlet !== d.outlet
              ? 'Outlet differs'
              : worked[0].arrival > d.arrival || worked[0].departure < d.departure
                ? 'Partial coverage'
                : 'Covered';
      output.push({
        number,
        source: 'Duty',
        start: d.arrival,
        end: d.departure,
        outlet: d.outlet,
        status,
        reference: d.reference,
      });
    }
    let prior: Data | undefined;
    for (const e of events.filter((x) => x.author && x.author === staff.fields.login)) {
      const f = e.fields,
        stamp = local.format(new Date(+f.captured)).replace(' ', 'T');
      if (f.direction === 'IN') {
        if (prior) output.push({ ...prior, status: 'Repeated arrival · review' });
        prior = {
          number,
          source: 'Station',
          start: stamp,
          end: '—',
          outlet: f.stationKey,
          status: 'Missing departure',
          reference: f.reference,
        };
      } else {
        const matching =
          prior && times.find((t) => t.arrival === prior?.start && t.departure === stamp);
        output.push({
          number,
          source: 'Station',
          start: prior?.start ?? '—',
          end: stamp,
          outlet: f.stationKey,
          status: !prior
            ? 'Missing arrival'
            : prior.outlet !== f.stationKey
              ? 'Changed station'
              : matching
                ? 'Verified hours'
                : 'Compare with worked shifts',
          reference: f.reference,
        });
        prior = undefined;
      }
    }
    if (prior) output.push(prior);
  }
  return output.sort((a, b) => b.start.localeCompare(a.start));
}
export function staffing(rows: Entry[]): Data[] {
  const plan = duties(rows);
  return coverage(rows).map((p) => {
    const w = rows.find(
      (x) =>
        x.kind === 'CoveragePlan' &&
        x.fields.arrival === p.start &&
        x.fields.outlet === p.outlet &&
        x.fields.department === p.department,
    )!.fields;
    const candidates = rows
      .filter((x) => x.kind === 'Employee' && x.fields.department === p.department)
      .filter((e) => {
        const assignment = rows.find(
          (x) =>
            ['Contract', 'Assignment'].includes(x.kind) &&
            x.fields.employee === e.id &&
            x.fields.start <= p.start.slice(0, 10) &&
            x.fields.end >= p.end.slice(0, 10),
        );
        if (
          !assignment ||
          assignment.fields.outlet !== p.outlet ||
          rows.some(
            (x) =>
              x.kind === 'Exit' && x.fields.employee === e.id && x.fields.day <= p.end.slice(0, 10),
          )
        )
          return false;
        const rest = Number(w.restHours) * 3600000;
        return (
          !plan.some(
            (t) =>
              t.employee === e.id &&
              Date.parse(t.arrival + 'Z') < Date.parse(p.end + 'Z') + rest &&
              Date.parse(t.departure + 'Z') > Date.parse(p.start + 'Z') - rest,
          ) &&
          !rows.some(
            (x) =>
              x.kind === 'Leave' &&
              x.fields.employee === e.id &&
              x.fields.start < p.end &&
              dayOffset(x.fields.end, 1) > p.start,
          )
        );
      })
      .map((e) => e.fields.number);
    const shift = interval({ arrival: p.start, departure: p.end, breakMinutes: '0' });
    const normal = Math.min(shift.minutes, +w.standardHours * 60);
    const extra = Math.round(
      ((normal + (shift.minutes - normal) * 1.5) * amount(w.hourlyRate) * Number(p.relief)) / 60,
    );
    let weekend = 0,
      night = 0,
      holiday = 0;
    const holidays = new Set(rows.filter((r) => r.kind === 'Holiday').map((r) => r.fields.day));
    for (let start = shift.start; start < shift.end;) {
      const d = new Date(start * 60000),
        span = Math.min(60 - d.getUTCMinutes(), shift.end - start);
      if ([0, 6].includes(d.getUTCDay())) weekend += span;
      if (d.getUTCHours() >= 22 || d.getUTCHours() < 6) night += span;
      if (holidays.has(d.toISOString().slice(0, 10))) holiday += span;
      start += span;
    }
    return {
      department: p.department,
      outlet: p.outlet,
      start: p.start,
      end: p.end,
      shortfall: p.relief,
      suggested: +p.relief ? candidates.join(', ') || 'Escalate' : '—',
      unfilled: String(Math.max(0, +p.relief - candidates.length)),
      nightMinutes: String(night),
      weekendMinutes: String(weekend),
      holidayMinutes: String(holiday),
      reliefCost: money(extra),
      estimatedCost: money(amount(p.wholeShiftEstimate) + extra),
    };
  });
}
export function openingTrial(v: Data) {
  const totals = [0, 0],
    seen = new Set<string>();
  const lines = v.providerLines.trim().split(/\r?\n/);
  requireThat(lines.length >= 2 && lines.length <= 300, 'Supply 2 to 300 rows');
  for (const [i, line] of lines.entries()) {
    const [code, dr, cr, ...rest] = line.split(/[,\t]/).map((x) => x.trim());
    requireThat(
      !rest.length &&
        /^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code) &&
        !seen.has(code) &&
        [dr, cr].every((x) => /^\d{1,11}(\.\d{1,2})?$/.test(x)),
      'Check account and values on line ' + (i + 1),
    );
    seen.add(code);
    const a = amount(dr),
      b = amount(cr);
    requireThat(a > 0 !== b > 0, 'Enter one positive side per account on line ' + (i + 1));
    totals[0] += a;
    totals[1] += b;
  }
  requireThat(
    totals[0] === totals[1] && Number.isSafeInteger(totals[0]),
    'Opening debits and credits must agree',
  );
  return {
    period: v.period,
    accounts: String(seen.size),
    debits: money(totals[0]),
    credits: money(totals[1]),
    reference: v.reference,
  };
}
type Register = Entry & { lines?: { employee: string; number: string; details: Data }[] };
export function migration(rows: Register[]): Data[] {
  const result: Data[] = [];
  for (const period of new Set(
    rows.filter((r) => ['Run', 'ParallelLedger'].includes(r.kind)).map((r) => r.fields.period),
  )) {
    const original = rows.filter((r) => r.kind === 'ParallelLedger' && r.fields.period === period);
    const lines = rows.find((r) => r.kind === 'Run' && r.fields.period === period)?.lines ?? [];
    for (const id of new Set([
      ...original.map((x) => x.fields.employee),
      ...lines.map((x) => x.employee),
    ])) {
      const before = original.find((x) => x.fields.employee === id)?.fields,
        after = lines.find((x) => x.employee === id);
      const fields = ['gross', 'paye', 'employeePension', 'net', 'employerCost'];
      const changes = Object.fromEntries(
        fields.map((k) => [
          k,
          money(amount(after?.details[k] || '0') - amount(before?.[k] || '0')),
        ]),
      );
      result.push({
        period,
        staff: after?.number || before?.reference || 'Missing',
        ...changes,
        status: !before
          ? 'Missing historical record'
          : !after
            ? 'Missing calculation'
            : Object.values(changes).some((x) => +x !== 0)
              ? 'Review variance'
              : 'Agrees',
      });
    }
  }
  return result;
}
export function followUp(rows: Entry[], today: string, signals: Data[]): Data[] {
  const latest = new Map<string, Data>();
  for (const r of rows.filter((x) => x.kind === 'ActionCase')) {
    const f = r.fields;
    if (!latest.has(f.issueCode) || latest.get(f.issueCode)!.day < f.day)
      latest.set(f.issueCode, f);
  }
  const active = new Map(signals.map((s) => [s.code, s.reason]));
  return [...new Set([...active.keys(), ...latest.keys()])]
    .map((code) => {
      const f = latest.get(code),
        closed = f?.milestoneStatus === 'Completed';
      return {
        code,
        reason: active.get(code) || 'Check evidence',
        owner: f?.owner || 'Unassigned',
        priority: f?.securitySeverity || 'Moderate',
        deadline: f?.deadline || '—',
        status: closed
          ? active.has(code)
            ? 'Reopened'
            : 'Completed'
          : f && f.deadline < today
            ? 'Overdue'
            : f?.milestoneStatus || 'New',
        reference: f?.reference || '—',
      };
    })
    .sort(
      (a, b) =>
        Number(b.status === 'Overdue') - Number(a.status === 'Overdue') ||
        a.deadline.localeCompare(b.deadline),
    );
}
import { departmentMetrics, trials } from './workforce-launch.js';
export function readiness(rows: Entry[], today: string): Data[] {
  return Object.keys(departmentMetrics).flatMap((serviceTeam) =>
    trials.map((trialArea) => {
      const f = rows
        .filter(
          (r) =>
            r.kind === 'DepartmentTrial' &&
            r.fields.serviceTeam === serviceTeam &&
            r.fields.trialArea === trialArea,
        )
        .map((r) => r.fields)
        .sort((a, b) => b.day.localeCompare(a.day))[0];
      return {
        serviceTeam,
        trialArea,
        owner: f?.owner || 'Unassigned',
        status: !f
          ? 'Missing'
          : f.day > today
            ? 'Future'
            : f.verifiedThrough < today
              ? 'Expired'
              : f.milestoneStatus === 'Completed'
                ? 'Verified'
                : 'Pending',
        through: f?.verifiedThrough || '—',
        reference: f?.reference || '—',
      };
    }),
  );
}
