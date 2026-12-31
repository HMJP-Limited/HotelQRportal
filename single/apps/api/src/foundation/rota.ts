import { amount, dayOffset, requireThat, type Data } from './model.js';
import { interval, type Entry } from './pay-engine.js';
export const rosterKinds = [
  'Swap',
  'Duty',
  'Cover',
  'Staffing',
  'PunchFile',
  'DutyPay',
  'Premium',
  'Holiday',
];
export function duties(rows: Entry[]) {
  return rows
    .filter((x) => x.kind === 'Duty')
    .map(
      ({ fields: d }) =>
        ({
          ...d,
          employee:
            rows.find((r) => r.kind === 'Cover' && r.fields.dutyRef === d.reference)?.fields
              .employee ?? d.employee,
        }) as Data,
    );
}
const overlap = (a: Data, b: Data) => a.arrival < b.departure && a.departure > b.arrival;
export function rotaCheck(k: string, v: Data, rows: Entry[], now: string) {
  const plan = duties(rows);
  if (k === 'Cover' || k === 'Duty') {
    const job = k === 'Duty' ? v : plan.find((d) => d.reference === v.dutyRef);
    requireThat(
      job && job.arrival > now && Number.isInteger(+job.breakMinutes),
      'Choose a future duty',
    );
    interval(job);
    requireThat(
      k === 'Duty' ? !plan.some((d) => d.reference === v.reference) : job.employee !== v.employee,
      'Duplicate roster or replacement',
    );
    const own = rows.filter((x) => x.fields.employee === v.employee);
    requireThat(
      own.some(
        (x) =>
          x.kind === 'Contract' &&
          job.arrival >= x.fields.start &&
          job.departure <= dayOffset(x.fields.end, 1) + 'T00:00',
      ) && !own.some((x) => x.kind === 'Exit' && x.fields.day < job.departure.slice(0, 10)),
      'Check contract coverage',
    );
    requireThat(
      !plan.some((d) => d.employee === v.employee && overlap(job, d)) &&
        !own.some(
          (x) =>
            (x.kind === 'Leave' ||
              (x.kind === 'Availability' && x.fields.availability !== 'Available')) &&
            job.arrival < dayOffset(x.fields.end, 1) &&
            job.departure > x.fields.start + 'T00:00',
        ),
      'Duty or leave conflict',
    );
    const rest = (outlet: string) =>
      Number(
        rows.find((x) => x.kind === 'RestRule' && x.fields.outlet === outlet)?.fields.minutes ?? 0,
      );
    const at = (s: string) => Date.parse(s + 'Z') / 60000;
    requireThat(
      plan
        .filter((d) => d.employee === v.employee)
        .every(
          (d) =>
            Math.max(at(job.arrival) - at(d.departure), at(d.arrival) - at(job.departure)) >=
            Math.max(rest(job.outlet), rest(d.outlet)),
        ),
      'Minimum duty rest not met',
    );
  }
  if (k === 'Staffing')
    requireThat(Number.isInteger(+v.units) && +v.units > 0, 'Check planned headcount');
  if (k === 'Premium' || k === 'DutyPay')
    requireThat(
      +v.minutes > 0 && +v.minutes <= 1440 && Number.isInteger(+v.minutes),
      'Check regular minutes',
    );
}
export function exchangeDuties(v: Data, rows: Entry[], now: string) {
  const plan = duties(rows);
  const first = plan.find((d) => d.reference === v.dutyRef),
    second = plan.find((d) => d.reference === v.secondDuty);
  requireThat(
    first && second && first.employee !== second.employee,
    'Choose duties for two different employees',
  );
  return [
    [first, second],
    [second, first],
  ].map(([job, old]) => {
    const change = { dutyRef: job.reference, employee: old.employee, reference: v.reference };
    rotaCheck(
      'Cover',
      change,
      rows.filter((x) => x.kind !== 'Duty' || x.fields.reference !== old.reference),
      now,
    );
    return change;
  });
}
export function rosterReport(rows: Entry[], now: string) {
  const plans = duties(rows);
  return plans.map((d) => {
    const worked = rows
      .filter(
        (x) =>
          x.kind === 'Time' &&
          x.fields.employee === d.employee &&
          x.fields.outlet === d.outlet &&
          overlap(d, x.fields),
      )
      .map((x) => x.fields)
      .sort((a, b) => a.arrival.localeCompare(b.arrival));
    const first = worked[0];
    const late = first
      ? Math.max(0, (Date.parse(first.arrival + 'Z') - Date.parse(d.arrival + 'Z')) / 60000)
      : 0;
    const day = d.arrival.slice(0, 10);
    const need = rows.find(
      (r) => r.kind === 'Staffing' && r.fields.day === day && r.fields.outlet === d.outlet,
    )?.fields.units;
    return {
      employee: d.employee,
      duty: d.reference,
      outlet: d.outlet,
      arrival: d.arrival,
      departure: d.departure,
      attendance: first
        ? late
          ? 'Late'
          : 'Present'
        : d.departure <= now
          ? 'Absent'
          : d.arrival <= now
            ? 'Due'
            : 'Planned',
      lateMinutes: String(late),
      earlyMinutes: String(
        first
          ? Math.max(
              0,
              (Date.parse(d.departure + 'Z') -
                Math.max(...worked.map((x) => Date.parse(x.departure + 'Z')))) /
                60000,
            )
          : 0,
      ),
      coverage:
        new Set(
          plans
            .filter((p) => p.outlet === d.outlet && p.arrival.startsWith(day))
            .map((p) => p.employee),
        ).size +
        ' / ' +
        (need ?? '—'),
    };
  });
}
export function premiums(rows: Entry[], employee: string, period: string) {
  const prior = new Map<string, number>(),
    paid = new Set<string>();
  let weekendPay = 0,
    splitPay = 0,
    overtime = 0,
    night = 0,
    holiday = 0;
  for (const x of rows
    .filter(
      (x) =>
        x.kind === 'Time' && x.fields.employee === employee && x.fields.arrival.startsWith(period),
    )
    .sort((a, b) => a.fields.arrival.localeCompare(b.fields.arrival))) {
    const d = x.fields;
    const supplement = rows
      .filter(
        (r) => r.kind === 'DutyPay' && r.fields.outlet === d.outlet && r.fields.start <= d.arrival,
      )
      .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
    if (supplement) {
      const { start, end, minutes } = interval(d);
      let weekendMinutes = 0;
      for (let i = start; i < end; i++)
        if ([0, 6].includes(new Date(i * 60000).getUTCDay())) weekendMinutes++;
      weekendPay += Math.round(
        (amount(supplement.weekendRate) * Math.round((weekendMinutes * minutes) / (end - start))) /
          60,
      );
      const key = d.outlet + '|' + d.arrival.slice(0, 10),
        last = prior.get(key);
      if (last !== undefined && !paid.has(key) && start - last >= Number(supplement.minutes)) {
        splitPay += amount(supplement.value);
        paid.add(key);
      }
      prior.set(key, Math.max(last ?? 0, end));
    }
    const rule = rows
      .filter(
        (r) => r.kind === 'Premium' && r.fields.start <= d.arrival && r.fields.outlet === d.outlet,
      )
      .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
    if (!rule) continue;
    const { start, end, minutes } = interval(d);
    const holidays = new Set(rows.filter((r) => r.kind === 'Holiday').map((r) => r.fields.day));
    let n = 0,
      h = 0;
    for (let i = start; i < end; i++) {
      const t = new Date(i * 60000);
      if (t.getUTCHours() >= 22 || t.getUTCHours() < 6) n++;
      if (holidays.has(t.toISOString().slice(0, 10))) h++;
    }
    const pay = (rate: string, m: number) => Math.round((amount(rate) * m) / 60);
    night += pay(rule.nightRate, Math.round((n * minutes) / (end - start)));
    holiday += pay(rule.holidayRate, Math.round((h * minutes) / (end - start)));
    if (!rows.some((r) => r.kind === 'Overtime' && r.fields.work === x.id))
      overtime += pay(rule.extraRate, Math.max(0, minutes - Number(rule.minutes)));
  }
  return { night, holiday, overtime, weekendPay, splitPay };
}

export const night = (at: string) => at.slice(11, 16) >= '18:00' || at.slice(11, 16) < '06:00';
export const weekend = (at: string) =>
  [0, 6].includes(new Date(at.slice(0, 10) + 'T12:00:00Z').getUTCDay());
export function propose(
  rows: Entry[],
  start: string,
  end: string,
  outlet: string,
  open: string,
  close: string,
  breakMinutes: string,
  now: string,
) {
  const simulated = [...rows],
    result: Data[] = [];
  requireThat(
    start <= end &&
      end <= dayOffset(start, 30) &&
      start > now.slice(0, 10) &&
      [open, close].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) &&
      open !== close,
    'Choose up to 31 future days and distinct local shift times',
  );
  for (let day = start; day <= end; day = dayOffset(day, 1)) {
    const need = rows.find(
      (x) => x.kind === 'Staffing' && x.fields.day === day && x.fields.outlet === outlet,
    );
    if (!need) continue;
    const plan = duties(simulated);
    const present = new Set(
      plan.filter((d) => d.outlet === outlet && d.arrival.startsWith(day)).map((d) => d.employee),
    );
    const count = (id: string) =>
      plan
        .filter((d) => d.employee === id && d.arrival >= start && d.arrival.slice(0, 10) <= end)
        .reduce((sum, d) => sum + interval(d).minutes, 0);
    const slot = day + 'T' + open;
    const preference = (id: string) =>
      rows.find(
        (x) =>
          x.kind === 'DutyPreference' &&
          x.fields.employee === id &&
          x.fields.start <= day &&
          x.fields.end >= day,
      )?.fields.dutyPreference;
    const burden = (id: string) =>
      plan.filter(
        (d) =>
          d.employee === id &&
          d.arrival >= dayOffset(day, -28) &&
          d.arrival < slot &&
          ((night(slot) && night(d.arrival)) || (weekend(slot) && weekend(d.arrival))),
      ).length;
    const fit = (id: string) =>
      Number(
        preference(id) === (night(slot) ? 'Night' : 'Day') ||
          (weekend(slot) && preference(id) === 'Weekend'),
      );
    const candidates = rows
      .filter(
        (x) => x.kind === 'Employee' && !present.has(x.id) && preference(x.id) !== 'Unavailable',
      )
      .sort(
        (a, b) =>
          burden(a.id) - burden(b.id) ||
          count(a.id) - count(b.id) ||
          fit(b.id) - fit(a.id) ||
          a.id.localeCompare(b.id),
      );
    for (const e of candidates) {
      if (present.size >= +need.fields.units) break;
      const job = rows
        .filter(
          (r) =>
            ['Assignment', 'Contract'].includes(r.kind) &&
            r.fields.employee === e.id &&
            r.fields.start <= day &&
            r.fields.end >= day,
        )
        .sort(
          (a, b) =>
            b.fields.start.localeCompare(a.fields.start) ||
            Number(b.kind === 'Assignment') - Number(a.kind === 'Assignment'),
        )[0];
      if (job?.fields.outlet !== outlet) continue;
      const fields = {
        employee: e.id,
        outlet,
        arrival: day + 'T' + open,
        departure: (close < open ? dayOffset(day, 1) : day) + 'T' + close,
        breakMinutes,
        reference: 'Rota-' + day + '-' + e.fields.number + '-' + open,
      };
      try {
        rotaCheck('Duty', fields, simulated, now);
      } catch {
        continue;
      }
      result.push(fields);
      simulated.push({ kind: 'Duty', fields, id: fields.reference });
      present.add(e.id);
    }
  }
  requireThat(
    result.length > 0 && result.length <= 310,
    'Check coverage targets, available contracts and breaks. Generate 1–310 duties at a time.',
  );
  return result;
}
