import { duties, rosterReport } from './rota.js';
import { type Data, amount, dayOffset } from './model.js';
import { type Entry, money } from './pay-engine.js';
import type { Sheet } from './workforce-board.js';
export type Run = Entry & { lines?: { number: string; employee: string; details: Data }[] };
export function centre(
  rows: Entry[],
  runs: Run[],
  today: string,
  scope: {
    admin: boolean;
    hr: boolean;
    pay: boolean;
    review: boolean;
    treasury: boolean;
    team: string[];
    me?: string;
    now: string;
    lead: boolean;
  },
) {
  const { admin, hr, pay, review, treasury, team, me } = scope;
  const sheets: Sheet[] = [];
  const add = (area: string, title: string, data: Data[]) => {
    if (data.length) sheets.push({ area, title, rows: data });
  };
  const of = (kind: string) => rows.filter((x) => x.kind === kind);
  const people = of('Employee').filter(
    (e) => !of('Exit').some((x) => x.fields.employee === e.id && x.fields.day < today),
  );
  const own = (id: string, kind: string) => of(kind).filter((x) => x.fields.employee === id);
  const number = (id: string) =>
    people.find((e) => e.id === id)?.fields.number ?? 'Former employee';
  if (admin || hr || pay || review || treasury) {
    const ready = people.filter((e) =>
      own(e.id, 'Contract').some((x) => x.fields.start <= today && x.fields.end >= today),
    );
    const controls = [
      [
        'Employer policy',
        of('Policy').some((x) => x.fields.start <= today),
        'Approve effective employer settings',
      ],
      ['Grade structure', of('Grade').some((x) => x.fields.start <= today), 'Add approved grades'],
      ['Employee register', people.length > 0, 'Import staff in People'],
      [
        'Contract coverage',
        people.length > 0 && ready.length === people.length,
        'Check active dates and outlet assignments',
      ],
      [
        'Payment beneficiaries',
        people.length > 0 &&
          people.every((e) => own(e.id, 'Bank')[0]?.fields.verifiedThrough >= today),
        'Treasury must verify bank evidence',
      ],
      [
        'Parallel payroll',
        of('ParallelCheck').length > 0,
        'Check the latest reconciled run against an independent register',
      ],
    ] as const;
    add(
      'Overview',
      'Implementation readiness · indicative checks only',
      controls.map(([step, ok, action]) => ({
        step,
        status: ok ? 'Recorded' : 'Needs review',
        action: ok ? 'Review evidence' : action,
      })),
    );
  }
  if (
    hr &&
    of('ModuleSwitch').find((r) => r.fields.featureName === 'Personnel files')?.fields
      .activation !== 'Paused'
  ) {
    add(
      'People',
      'Staff files · completion and annual review',
      people.map((e) => {
        const fields = [
          'Contract',
          'Induction',
          'Personnel',
          'QualificationRecord',
          'Document',
          'Revalidation',
        ];
        const missing = fields.filter((k) => !own(e.id, k).length);
        const next =
          own(e.id, 'Revalidation')[0]?.fields.verifiedThrough ?? e.fields.verifiedThrough;
        return {
          staff: e.fields.number,
          employee: e.fields.legalName,
          complete: Math.round((100 * (fields.length - missing.length)) / fields.length) + '%',
          missing: missing.join(', ') || 'None',
          nextReview: next,
          action:
            next < today ? 'Overdue' : next <= dayOffset(today, 30) ? 'Renew soon' : 'Current',
        };
      }),
    );
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    add(
      'People',
      'Possible duplicate files · verify before merging',
      people.flatMap((e) => {
        const other = people.filter(
          (t) =>
            t.id !== e.id &&
            ['legalName', 'contact'].some(
              (k) => norm(t.fields[k] || '') && norm(t.fields[k]) === norm(e.fields[k] || ''),
            ),
        );
        return other.length
          ? [{ staff: e.fields.number, check: other.map((t) => t.fields.number).join(', ') }]
          : [];
      }),
    );
  }

  if (hr || team.length || me) {
    const shifts = duties(rows);
    const permitted = shifts.filter((d) => hr || team.includes(d.employee) || d.employee === me);
    const roster = permitted
      .filter((d) => d.arrival >= dayOffset(today, -31) && d.arrival < dayOffset(today, 93))
      .sort((a, b) => a.arrival.localeCompare(b.arrival));
    add(
      'Roster',
      'Duty calendar',
      roster.map((d) => ({
        day: d.arrival.slice(0, 10),
        staff: number(d.employee),
        outlet: d.outlet,
        start: d.arrival.slice(11),
        end:
          d.departure.slice(11) +
          (d.arrival.slice(0, 10) !== d.departure.slice(0, 10) ? ' +1' : ''),
        publication:
          of('PublishDuty').find(
            (r) =>
              r.fields.outlet === d.outlet &&
              r.fields.start <= d.arrival.slice(0, 10) &&
              r.fields.end >= d.arrival.slice(0, 10),
          )?.fields.reference ?? 'Unpublished',
        reference: d.reference,
      })),
    );
    if (hr)
      add(
        'Roster',
        'Coverage including unfilled dates',
        of('Staffing').map(({ fields: f }) => {
          const planned = new Set(
            shifts
              .filter((d) => d.outlet === f.outlet && d.arrival.startsWith(f.day))
              .map((d) => d.employee),
          ).size;
          return {
            day: f.day,
            outlet: f.outlet,
            required: f.units,
            planned: String(planned),
            shortfall: String(Math.max(0, +f.units - planned)),
          };
        }),
      );
    if (hr || team.length)
      add(
        'Attendance',
        'Shift exceptions · verify before correction',
        rosterReport(rows, scope.now).flatMap((d) => {
          if (!hr && !team.includes(d.employee)) return [];
          const tolerance = Number(
            of('ClockRule').find((x) => x.fields.outlet === d.outlet)?.fields.minutes || 0,
          );
          return d.attendance === 'Absent' ||
            +d.lateMinutes > tolerance ||
            +d.earlyMinutes > tolerance
            ? [
                {
                  staff: number(d.employee),
                  duty: d.duty,
                  arrival: d.arrival,
                  status: d.attendance,
                  late: d.lateMinutes,
                  early: d.earlyMinutes,
                  tolerance: String(tolerance),
                },
              ]
            : [];
        }),
      );
  }

  if (hr || admin || pay || treasury || review)
    add(
      'Overview',
      'Payroll calendar by group',
      of('Cycle').map(({ fields: f }) => ({
        group: f.code,
        frequency: f.frequency,
        from: f.start,
        through: f.end,
        cutOff: f.deadline,
        payDay: f.day,
        status: today > f.day ? 'Past pay date' : today > f.deadline ? 'Past cut-off' : 'Open',
      })),
    );
  if (pay || review) {
    add(
      'Payroll',
      'Grade review · proposed monthly rates',
      of('PayReview').map(({ fields: f }) => {
        const grade = of('Grade')
          .filter((g) => g.fields.code === f.grade && g.fields.start <= f.start)
          .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
        const current = grade
          ? ['basic', 'transport', 'housing', 'other'].reduce((s, k) => s + amount(grade[k]), 0)
          : 0;
        return {
          grade: f.grade,
          start: f.start,
          percent: f.percent,
          current: money(current),
          proposed: money(Math.round(current * (1 + Number(f.percent) / 100))),
          reference: f.reference,
        };
      }),
    );
    add(
      'Payroll',
      'Recurring approvals',
      of('Recurring').map(({ fields: f }) => ({
        staff: number(f.employee),
        component: f.category,
        start: f.start,
        end: f.end,
        monthly: f.value,
        stopFrom:
          of('StopRecurring').find((x) => x.fields.originalRef === f.reference)?.fields.period ??
          '—',
        reference: f.reference,
      })),
    );
  }

  if (
    hr &&
    of('ModuleSwitch').find((r) => r.fields.featureName === 'Hospitality')?.fields.activation !==
      'Paused'
  )
    add(
      'Hospitality',
      'Performance proposals · independent payroll review required',
      of('HotelKPI').map(({ fields: f }) => ({
        employee: number(f.employee),
        outlet: f.outlet,
        period: f.period,
        metric: f.metric,
        actual: f.units,
        target: f.goalUnits,
        attainment: ((100 * +f.units) / +f.goalUnits).toFixed(1) + '%',
        proposal: money(Math.round(amount(f.value) * Math.min(1, +f.units / +f.goalUnits))),
        reference: f.reference,
      })),
    );
  if (
    me &&
    of('ModuleSwitch').find((r) => r.fields.featureName === 'Hospitality')?.fields.activation !==
      'Paused'
  )
    add(
      'Self service',
      'My recognition',
      own(me, 'TeamAward').map(({ fields: f }) => ({ day: f.day, award: f.award })),
    );

  if (pay || review)
    add(
      'Compliance',
      'Filing workflow',
      of('Calendar').map((c) => {
        const step = of('FilingStage').find((x) => x.fields.calendar === c.id)?.fields;
        return {
          scheme: c.fields.scheme,
          authority: c.fields.authority,
          deadline: c.fields.deadline,
          owner: c.fields.owner,
          stage: step?.filingStep ?? 'Not started',
          reference: step?.reference ?? '—',
          action:
            step?.filingStep === 'Closed'
              ? 'Complete'
              : c.fields.deadline < today
                ? 'Overdue'
                : 'Follow up',
        };
      }),
    );

  return sheets;
}
export function workforceTrends(rows: Entry[], runs: Run[], today: string) {
  const jobs = rows.filter((r) => r.kind === 'Contract');
  const departures = rows.filter((r) => r.kind === 'Exit');
  const roster = rosterReport(rows, today + 'T00:00');
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7),
  );
  const periods = months.map((period) => {
    const first = period + '-01';
    const end =
      period === months[0]
        ? today
        : new Date(Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0))
            .toISOString()
            .slice(0, 10);
    const active = (day: string) =>
      new Set(
        jobs
          .filter(
            (j) =>
              j.fields.start <= day &&
              day <= j.fields.end &&
              !departures.some(
                (d) => d.fields.employee === j.fields.employee && d.fields.day < day,
              ),
          )
          .map((j) => j.fields.employee),
      );
    const opening = active(first),
      closing = active(end);
    const stays = [...opening].filter((id) => closing.has(id)).length;
    const completed = roster.filter((d) => d.arrival.startsWith(period) && d.departure < today);
    const revenue = rows.find((x) => x.kind === 'CostBase' && x.fields.period === period)?.fields
      .value;
    const payees = runs.filter((r) => r.fields.period === period).flatMap((r) => r.lines ?? []);
    const eligible = new Set(payees.map((p) => p.employee)).size >= 5;
    const percent = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—');
    const total = (k: string) =>
      eligible ? money(payees.reduce((s, l) => s + amount(l.details[k] ?? '0'), 0)) : '—';
    return {
      period,
      opening: String(opening.size),
      closing: String(closing.size),
      retention: percent(stays, opening.size),
      departures: String(
        departures.filter((d) => d.fields.day.startsWith(period) && d.fields.day <= end).length,
      ),
      absence: percent(completed.filter((d) => d.attendance === 'Absent').length, completed.length),
      late: percent(completed.filter((d) => d.attendance === 'Late').length, completed.length),
      revenuePerHead:
        revenue && closing.size ? money(Math.round(amount(revenue) / closing.size)) : '—',
      overtime: total('overtime'),
      gross: total('gross'),
    };
  });
  return [
    {
      area: 'Insights',
      title: 'Monthly workforce trends · attendance through yesterday, current month provisional',
      rows: periods,
    },
  ];
}

export function labourVariance(rows: Entry[], runs: Run[]): Sheet {
  const seen = new Set<string>();
  const budgets = rows.filter(
    (r) => r.kind === 'LabourPlan' && !seen.has(r.fields.period) && seen.add(r.fields.period),
  );
  return {
    area: 'Insights',
    title: 'Labour budget vs reconciled employer cost · NGN',
    rows: budgets.map(({ fields: v }) => {
      const paid = runs.find((r) => r.fields.period === v.period)?.lines;
      const cost = paid?.reduce((s, l) => s + Number(l.details.employerCost), 0);
      const show = cost !== undefined && paid && paid.length >= 5;
      return {
        period: v.period,
        budget: v.budget,
        revenue: v.value,
        roomNights: v.units,
        payees: String(paid?.length ?? 0),
        cost: show ? cost.toFixed(2) : '—',
        overBudget: show ? (cost - Number(v.budget)).toFixed(2) : '—',
        labourRatio: show && +v.value ? ((cost * 100) / +v.value).toFixed(2) + '%' : '—',
        costPerOccupiedRoom: show && +v.units ? (cost / +v.units).toFixed(2) : '—',
        revenuePerPayee: show ? (+v.value / paid.length).toFixed(2) : '—',
        status: !paid ? 'Pending reconciliation' : show ? 'Reconciled' : 'Small group suppressed',
      };
    }),
  };
}
