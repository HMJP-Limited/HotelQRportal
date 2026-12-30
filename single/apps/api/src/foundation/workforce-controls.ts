import type { Data } from './model.js';
import type { Entry } from './pay-engine.js';
const normal = (s: string) => (s || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
export function fileReview(rows: Entry[], today: string): Data[] {
  const files = rows
    .filter((r) => r.kind === 'Employee')
    .map(({ id, fields }) => {
      const own = rows.filter((r) => r.fields.employee === id);
      const current = { ...fields, ...own.find((r) => r.kind === 'Profile')?.fields };
      const checks: Record<string, boolean> = {
        contact: !!current.contact,
        emergency: !!current.emergency,
        address: !!current.residence,
        supervisor: !!current.supervisor,
        verification: current.verifiedThrough >= today,
        contract: own.some(
          (r) => r.kind === 'Contract' && r.fields.start <= today && r.fields.end >= today,
        ),
        nextOfKin: own.some((r) => r.kind === 'ContactRecord' && r.fields.verifiedThrough >= today),
      };
      const phone = (current.contact || '').replace(/\D/g, '').replace(/^234(?=\d{10}$)/, '0');
      return {
        id,
        number: fields.number,
        name: normal(fields.legalName),
        phone: phone.length >= 10 ? phone : '',
        checks,
      };
    });
  return files.map((f) => {
    const matches = files.filter(
      (g) => g.id !== f.id && ((f.phone && f.phone === g.phone) || (f.name && f.name === g.name)),
    );
    const gaps = Object.keys(f.checks).filter((k) => !f.checks[k]);
    return {
      staff: f.number,
      complete: Math.round(100 * (1 - gaps.length / Object.keys(f.checks).length)) + '%',
      missing: gaps.join(', ') || 'None',
      possibleDuplicates: matches.map((g) => g.number).join(', ') || 'None',
      action: matches.length
        ? 'Compare evidence before linking'
        : gaps.length
          ? 'Update file'
          : 'Current',
    };
  });
}

import { duties } from './rota.js';
export function coverage(rows: Entry[], from: string, through: string, outlet?: string): Data[] {
  const plan = duties(rows),
    seen = new Set<string>(),
    result: Data[] = [];
  for (const { kind, fields: f } of rows) {
    if (kind !== 'Staffing' || f.day < from || f.day > through || (outlet && f.outlet !== outlet))
      continue;
    const key = f.day + '|' + f.outlet;
    if (seen.has(key)) continue;
    seen.add(key);
    const local = plan.filter((d) => d.outlet === f.outlet);
    const booked = new Set(local.filter((d) => d.arrival.startsWith(f.day)).map((d) => d.employee))
      .size;
    const hours = Array.from(
      { length: 24 },
      (_, i) => f.day + 'T' + String(i).padStart(2, '0') + ':00',
    );
    const levels = hours.map(
      (t) =>
        new Set(local.filter((d) => d.arrival <= t && d.departure > t).map((d) => d.employee)).size,
    );
    result.push({
      day: f.day,
      outlet: f.outlet,
      target: f.units,
      booked: String(booked),
      shortfall: String(Math.max(0, +f.units - booked)),
      peakOnHour: String(Math.max(...levels)),
      hourlyFromMidnight: levels.join(' '),
    });
  }
  return result.sort((a, b) => a.day.localeCompare(b.day));
}

import { interval } from './pay-engine.js';
export function timeQueue(rows: Entry[], now: string): Data[] {
  const plan = duties(rows),
    times = rows.filter((r) => r.kind === 'Time').map((r) => r.fields);
  const overlaps = (d: Data, t: Data) =>
    d.employee === t.employee &&
    d.outlet === t.outlet &&
    t.arrival < d.departure &&
    d.arrival < t.departure;
  return plan
    .filter((d) => d.departure <= now)
    .map((d) => {
      const matches = times.filter((t) => overlaps(d, t)),
        t = matches[0];
      const issue = !t
        ? 'Missing'
        : matches.length !== 1 || plan.filter((other) => overlaps(other, t)).length !== 1
          ? 'Ambiguous'
          : t.arrival !== d.arrival ||
              t.departure !== d.departure ||
              +t.breakMinutes !== +d.breakMinutes
            ? 'Variance'
            : 'Matched';
      const status =
        rows.find((r) => r.kind === 'AttendanceCase' && r.fields.dutyRef === d.reference)?.fields
          .disposition || '';
      const signed = rows.some(
        (r) => r.kind === 'AttendanceCheck' && r.fields.dutyRef === d.reference,
      );
      return {
        duty: d.reference,
        staff: rows.find((r) => r.id === d.employee)?.fields.number || '—',
        outlet: d.outlet,
        end: d.departure,
        issue,
        minutesDifference:
          !t || issue === 'Ambiguous' ? '—' : String(interval(t).minutes - interval(d).minutes),
        status: status || '—',
        next:
          issue === 'Ambiguous'
            ? 'Separate intervals'
            : issue === 'Missing'
              ? status === 'Excused'
                ? 'Excused'
                : 'Check absence'
              : ['Investigating', 'Correction required'].includes(status)
                ? 'Resolve case'
                : signed
                  ? 'Certified'
                  : issue === 'Variance'
                    ? 'Check hours'
                    : 'Certify',
      };
    })
    .sort((a, b) => a.end.localeCompare(b.end));
}

import { amount } from './model.js';
import { money } from './pay-engine.js';
type Ledger = Entry & { lines?: { employee: string; number: string; details: Data }[] };
export function payBridge(run: Ledger, history: Ledger[]): Data[] {
  const prior = history
    .filter((r) => r.kind === 'Run' && r.fields.period < run.fields.period)
    .sort((a, b) => b.fields.period.localeCompare(a.fields.period))[0];
  return (run.lines ?? []).map(({ employee, number, details: d }) => {
    const prev = prior?.lines?.find((l) => l.employee === employee)?.details;
    const sum = (keys: string) => keys.split(' ').reduce((n, k) => n + amount(d[k], true), 0);
    const gross = sum('basic housing transport other variable'),
      deductions = sum('employeePension nhf health paye recovery');
    const cost = gross + sum('employerPension employerHealth nsitf itf');
    const delta = (key: string) => (prev ? money(sum(key) - amount(prev[key], true)) : '—');
    return {
      period: run.fields.period,
      staff: number,
      prior: prev ? prior.fields.period : 'First comparison',
      gross: money(gross),
      deductions: money(deductions),
      net: money(gross - deductions),
      employerCost: money(cost),
      grossChange: delta('gross'),
      deductionChange: delta('deductions'),
      netChange: delta('net'),
      check:
        gross === sum('gross') &&
        deductions === sum('deductions') &&
        cost === sum('employerCost') &&
        gross - deductions === sum('net')
          ? 'Balanced'
          : 'Check calculations',
    };
  });
}

export function earnings(rows: Ledger[]): Data[] {
  return rows
    .filter((r) => r.kind === 'TeamPool')
    .flatMap(({ fields: f, lines = [] }) => {
      const run = rows.find((r) => r.kind === 'Run' && r.fields.period === f.period);
      const source = lines[0]?.details.posPool || f.amount;
      const difference = amount(source) - lines.reduce((n, l) => n + amount(l.details.share), 0);
      return lines.map((l) => {
        const pay = run?.lines?.find((a) => a.employee === l.employee);
        return {
          period: f.period,
          outlet: f.outlet,
          pool: f.reference,
          incentive: f.incentive,
          method: f.distribution,
          source,
          bills: l.details.bills || 'Manual',
          splitBills: l.details.splitBills || '—',
          staff: l.number,
          weight: l.details.weight,
          share: l.details.share,
          unallocated: money(difference),
          payrollServiceTotal: pay?.details.serviceShare || '—',
          status: difference
            ? 'Allocation mismatch'
            : !run
              ? 'Await payroll'
              : !pay
                ? 'Missing recipient'
                : amount(pay.details.serviceShare) < amount(l.details.share)
                  ? 'Check share'
                  : 'Included in service total',
        };
      });
    });
}

export function followUp(rows: Entry[], today: string, discipline: boolean): Data[] {
  return rows
    .filter((r) => r.kind === (discipline ? 'Incident' : 'StaffAppraisal'))
    .map(({ fields: f }) => {
      const history = rows.filter(
        (r) =>
          r.fields.employee === f.employee &&
          (discipline
            ? r.kind === 'CaseAction' && r.fields.caseRef === f.reference
            : r.kind === 'GoalCheck' && r.fields.period === f.period),
      );
      const latest = history[0]?.fields || f;
      const done = discipline ? latest.state === 'Closed' : +latest.percent === 100;
      return {
        staff: rows.find((r) => r.id === f.employee)?.fields.number || '—',
        reference: f.reference,
        subject: discipline ? f.caseType : f.goal,
        owner: latest.owner || 'HR',
        progress: discipline ? latest.state || 'Open' : (latest.percent || '0') + '%',
        updates: String(history.length),
        deadline: latest.deadline,
        next: done
          ? 'Complete'
          : latest.deadline < today
            ? 'Escalate overdue'
            : discipline
              ? latest.state === 'Appeal'
                ? 'Review appeal'
                : 'Review evidence'
              : 'Review goal',
      };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}

export function costBook(run: Ledger, rows: Entry[]): Data[] {
  const period = run.fields.period;
  return (run.lines || []).flatMap(({ employee, number, details }) => {
    const own = rows.filter((r) => r.fields.employee === employee);
    const minutes = new Map<string, number>();
    for (const { kind, fields: f } of own)
      if (kind === 'Time' && f.arrival.startsWith(period))
        minutes.set(f.outlet, (minutes.get(f.outlet) || 0) + interval(f).minutes);
    const worked = [...minutes.values()].reduce((n, m) => n + m, 0);
    if (!worked) {
      const contract = own
        .filter(
          (r) =>
            r.kind === 'Contract' &&
            r.fields.start.slice(0, 7) <= period &&
            r.fields.end.slice(0, 7) >= period,
        )
        .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0];
      minutes.set(contract?.fields.outlet || 'Unallocated', 1);
    }
    const divisor = BigInt(worked || 1);
    let used = 0;
    const split = (key: string, weight: number) => {
      const total = BigInt(amount(details[key]));
      const part = (n: number) => (BigInt(n) * total + divisor / 2n) / divisor;
      return money(Number(part(used + weight) - part(used)));
    };
    return [...minutes]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([outlet, w]) => {
        const result = {
          period,
          staff: number,
          outlet,
          basis: worked
            ? 'Approved minutes'
            : outlet === 'Unallocated'
              ? 'Review'
              : 'Latest contract',
          minutes: String(worked ? w : 0),
          gross: split('gross', w),
          employerCost: split('employerCost', w),
        };
        used += w;
        return result;
      });
  });
}

type Audit = Entry & { author?: string; reviewer?: string | null };
export function riskReview(rows: Audit[], today: string): Data[] {
  const active = rows.filter(
    (r, i) =>
      r.kind === 'Destination' &&
      rows.findIndex(
        (x) =>
          x.kind === r.kind &&
          x.fields.employee === r.fields.employee &&
          x.fields.gateway === r.fields.gateway,
      ) === i,
  );
  return active.flatMap((r) => {
    const f = r.fields;
    const bank = rows.find((b) => b.kind === 'Bank' && b.fields.employee === f.employee);
    const issues = [
      active.some(
        (x) =>
          x.fields.employee !== f.employee &&
          x.fields.bankCode === f.bankCode &&
          x.fields.accountNo === f.accountNo,
      ) && 'Shared account',
      (!bank || !f.accountNo.endsWith(bank.fields.lastFour)) && 'Check bank evidence',
      (f.verifiedThrough < today || (bank && bank.fields.verifiedThrough < today)) &&
        'Expired verification',
      r.author && r.author === r.reviewer && 'Review independence',
    ].filter(Boolean);
    return issues.length
      ? [
          {
            staff: rows.find((e) => e.id === f.employee)?.fields.number || '—',
            gateway: f.gateway,
            reference: f.reference,
            flags: issues.join(', '),
            action: 'Verify independently before settlement',
          },
        ]
      : [];
  });
}
