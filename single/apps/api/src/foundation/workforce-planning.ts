import { duties } from './rota.js';
import { interval, type Entry } from './pay-engine.js';
import { requireThat, type Data } from './model.js';

export function exceptions(rows: Entry[], today: string): Data[] {
  const report: Data[] = [];
  const times = rows.filter((x) => x.kind === 'Time').map((x) => x.fields);
  for (const duty of duties(rows)) {
    if (duty.departure.slice(0, 10) >= today) continue;
    const actual = times.filter(
      (t) =>
        t.employee === duty.employee &&
        t.outlet === duty.outlet &&
        t.arrival < duty.departure &&
        t.departure > duty.arrival,
    );
    const late =
      actual.length === 1
        ? Math.max(
            0,
            (Date.parse(actual[0].arrival + 'Z') - Date.parse(duty.arrival + 'Z')) / 60000,
          )
        : 0;
    const variance = actual.length === 1 ? interval(actual[0]).minutes - interval(duty).minutes : 0;
    if (actual.length !== 1 || late || variance)
      report.push({
        reference: duty.reference,
        scheduled: duty.arrival,
        outlet: duty.outlet,
        issue: !actual.length
          ? 'No approved time'
          : actual.length > 1
            ? 'Multiple intervals'
            : 'Time variance',
        lateMinutes: actual.length === 1 ? String(late) : '—',
        varianceMinutes: actual.length === 1 ? String(variance) : '—',
      });
  }
  return report;
}
export function staffingPlan(rows: Entry[], today: string): Data[] {
  const plan = duties(rows),
    seen = new Set<string>();
  return rows
    .filter((x) => x.kind === 'Staffing' && x.fields.day >= today)
    .flatMap(({ fields: v }) => {
      const { day, outlet } = v,
        key = day + '|' + outlet;
      if (seen.has(key)) return [];
      seen.add(key);
      const shifts = plan.filter((d) => d.arrival.startsWith(day) && d.outlet === outlet);
      const booked = new Set(shifts.map((s) => s.employee)).size;
      const gap = Math.max(0, Number(v.units) - booked);
      const history = rows.filter(
        (x) =>
          x.kind === 'Time' &&
          x.fields.outlet === outlet &&
          x.fields.arrival.slice(0, 10) < today &&
          new Date(x.fields.arrival + 'Z').getUTCDay() === new Date(day).getUTCDay(),
      );
      const byDay = new Map<string, Set<string>>();
      for (const { fields: t } of history) {
        const k = t.arrival.slice(0, 10);
        if (!byDay.has(k)) byDay.set(k, new Set());
        byDay.get(k)!.add(t.employee);
      }
      const eligible = rows
        .filter((x) => x.kind === 'Employee')
        .map((x) => {
          const own = rows.filter((r) => r.fields.employee === x.id);
          const unavailable = own.some(
            ({ kind, fields: f }) =>
              (kind === 'Exit' && f.day <= day) ||
              ((kind === 'Leave' ||
                (kind === 'Availability' && f.availability === 'Unavailable')) &&
                f.start <= day &&
                f.end >= day),
          );
          const active = own.some(
            ({ kind, fields: f }) =>
              kind === 'Contract' && f.outlet === outlet && f.start <= day && f.end >= day,
          );
          const assigned = plan.filter((d) => d.employee === x.id);
          if (
            unavailable ||
            !active ||
            assigned.some((d) => d.arrival.slice(0, 10) <= day && d.departure.slice(0, 10) >= day)
          )
            return null;
          return {
            staff: x.fields.number,
            minutes: assigned
              .filter((d) => d.arrival.startsWith(day.slice(0, 7)))
              .reduce((sum, d) => sum + interval(d).minutes, 0),
          };
        })
        .filter((x) => x !== null)
        .sort((a, b) => a.minutes - b.minutes);
      return [
        {
          day,
          outlet,
          target: v.units,
          booked: String(booked),
          gap: String(gap),
          historicWeekday: byDay.size
            ? String(Math.ceil([...byDay.values()].reduce((n, s) => n + s.size, 0) / byDay.size))
            : '—',
          suggested:
            eligible
              .slice(0, gap)
              .map((x) => x.staff)
              .join(', ') || '—',
        },
      ];
    });
}

export function allocate(rows: Entry[], v: Data, kobo: number) {
  const candidates = rows
    .filter((x) => x.kind === 'Employee' && !['Agency', 'Contractor'].includes(x.fields.employment))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => {
      const work = rows.filter(
        (x) =>
          x.kind === 'Time' &&
          x.fields.employee === e.id &&
          x.fields.outlet === v.outlet &&
          x.fields.arrival.startsWith(v.period),
      );
      const weight = !work.length
        ? 0
        : v.distribution === 'Equal shares'
          ? 1
          : v.distribution === 'Distinct days'
            ? new Set(work.map((x) => x.fields.arrival.slice(0, 10))).size
            : work.reduce((n, x) => n + interval(x.fields).minutes, 0);
      return { employee: e.id, number: e.fields.number, weight };
    })
    .filter((e) => e.weight > 0);
  if (v.distribution === 'Equal by department') {
    const groups = new Map<string, typeof candidates>();
    for (const person of candidates) {
      const department = (
        rows.find((x) => x.kind === 'Profile' && x.fields.employee === person.employee) ??
        rows.find((x) => x.id === person.employee)
      )?.fields.department
        ?.trim()
        .toLowerCase();
      requireThat(department, 'Verify department before sharing');
      const members = groups.get(department) ?? [];
      members.push(person);
      groups.set(department, members);
    }
    return [...groups.keys()].sort().flatMap((department, i) => {
      const members = groups.get(department)!;
      const budget = Math.floor(kobo / groups.size) + Number(i < kobo % groups.size);
      return members.map(({ employee, number }, j) => ({
        employee,
        number,
        details: {
          department,
          weight: '1',
          share: (
            (Math.floor(budget / members.length) + Number(j < budget % members.length)) /
            100
          ).toFixed(2),
        },
      }));
    });
  }
  const total = candidates.reduce((n, x) => n + BigInt(x.weight), 0n);
  let running = 0n,
    prior = 0n;
  return candidates.map(({ employee, number, weight }) => {
    running += BigInt(weight);
    const cumulative = (running * BigInt(kobo) + total / 2n) / total;
    const share = Number(cumulative - prior);
    prior = cumulative;
    return {
      employee,
      number,
      details: { weight: String(weight), share: (share / 100).toFixed(2) },
    };
  });
}

export function attendanceReview(rows: Entry[], today: string): Data[] {
  const times = rows.filter((x) => x.kind === 'Time').map((x) => x.fields);
  return duties(rows)
    .filter((d) => d.departure.slice(0, 10) < today)
    .map((d) => {
      const actual = times.filter(
        (t) =>
          t.employee === d.employee &&
          t.outlet === d.outlet &&
          t.arrival < d.departure &&
          t.departure > d.arrival,
      );
      const person = rows.find((x) => x.kind === 'Employee' && x.id === d.employee);
      const skills = rows.filter(
        (x) =>
          x.kind === 'Development' &&
          x.fields.employee === d.employee &&
          x.fields.day <= d.arrival.slice(0, 10) &&
          x.fields.verifiedThrough >= d.departure.slice(0, 10),
      );
      const issue =
        actual.length === 0
          ? 'Missing approved hours'
          : actual.length > 1
            ? 'Multiple shifts'
            : actual[0].arrival !== d.arrival || actual[0].departure !== d.departure
              ? 'Review hours'
              : 'Matched';
      const signed = rows.find(
        (x) => x.kind === 'AttendanceCheck' && x.fields.dutyRef === d.reference,
      );
      return {
        staff: person?.fields.number || d.employee,
        outlet: d.outlet,
        duty: d.reference,
        scheduled: d.arrival,
        skills: skills.map((x) => x.fields.activity).join(', ') || 'Check credentials',
        issue,
        certification: signed?.fields.reference || 'Pending',
      };
    });
}

export function posAttendance(rows: Entry[], shifts: Data[], now: string): Data[] {
  const times = rows.filter((r) => r.kind === 'Time').map((r) => r.fields);
  const scheduled = duties(rows);
  const delta = (a: string, b: string) =>
    Math.round((Date.parse(a + 'Z') - Date.parse(b + 'Z')) / 60000);
  return shifts.map((s) => {
    const member = rows.find((r) => r.kind === 'Employee' && r.fields.login === s.login);
    const overlaps = (t: Data) =>
      !!member &&
      t.employee === member.id &&
      (!s.outlet || t.outlet === s.outlet) &&
      t.departure > s.arrival &&
      t.arrival < s.departure;
    const matches = times.filter(overlaps),
      plans = scheduled.filter(overlaps);
    const a = matches.length === 1 ? matches[0] : undefined,
      d = plans.length === 1 ? plans[0] : undefined;
    return {
      staff: member?.fields.number || 'Unlinked',
      outlet: s.outlet || 'All',
      shift: s.shift,
      starts: s.arrival,
      ends: s.departure,
      arrival: a?.arrival || '—',
      departure: a?.departure || '—',
      lateMinutes: a && d ? String(Math.max(0, delta(a.arrival, d.arrival))) : '—',
      excessMinutes: a && d ? String(Math.max(0, interval(a).minutes - interval(d).minutes)) : '—',
      review: !member
        ? 'Link staff file'
        : s.departure > now
          ? 'In progress'
          : !matches.length
            ? 'Missing attendance'
            : !a
              ? 'Check split intervals'
              : !d
                ? 'Check duty plan'
                : a.arrival !== s.arrival || a.departure !== s.departure
                  ? 'Verify POS window'
                  : 'Matched',
    };
  });
}
