import { requireThat, type Data, amount } from './model.js';
import { duties } from './rota.js';
import { interval, type Entry } from './pay-engine.js';
export function caseCheck(rows: Entry[], v: Data) {
  const prev = rows.find(
    (x) => x.kind === 'PersonnelCase' && x.fields.reference === v.reference,
  )?.fields;
  requireThat(
    v.day <= v.deadline && v.owner.trim() && v.outcomeNote.trim(),
    'Specify the owner, outcome and a valid follow-up date',
  );
  requireThat(
    !prev ||
      (prev.employee === v.employee &&
        (prev.personnelStage || prev.caseType) === (v.personnelStage || v.caseType) &&
        prev.day <= v.day &&
        !['Completed', 'Waived'].includes(prev.milestoneStatus)),
    'Use a new case reference or review the latest decision',
  );
  if ((v.personnelStage || v.caseType) === 'Final clearance' && v.milestoneStatus === 'Completed') {
    const steps = rows.filter((x) => x.kind === 'ExitStep' && x.fields.employee === v.employee);
    requireThat(
      [
        'Notice',
        'Handover',
        'Property returned',
        'Access review',
        'Exit interview',
        'Final settlement review',
      ].every(
        (s) =>
          steps.find((x) => x.fields.handoverStep === s)?.fields.milestoneStatus === 'Completed',
      ),
      'Resolve all separation steps first',
    );
  }
}
export function cases(rows: Entry[], today: string): Data[] {
  const seen = new Set<string>();
  return rows
    .filter((x) =>
      [
        'PersonnelCase',
        'CandidateStage',
        'ProbationReview',
        'JoinCheck',
        'ExitStep',
        'StaffAppraisal',
      ].includes(x.kind),
    )
    .flatMap(({ kind, fields: f }) => {
      const key =
        kind +
        '|' +
        (f.candidateCode || f.employee) +
        '|' +
        (f.joinStep || f.handoverStep || (kind === 'PersonnelCase' ? f.reference : ''));
      if (seen.has(key)) return [];
      seen.add(key);
      const status = f.hiringStage || f.milestoneStatus || 'Review';
      return [
        {
          person:
            f.candidateCode || rows.find((x) => x.id === f.employee)?.fields.number || 'Unknown',
          stage: f.personnelStage || f.caseType || f.joinStep || f.handoverStep || kind,
          status,
          owner: f.owner || 'HR',
          due: f.deadline || '—',
          followUp: ['Completed', 'Rejected', 'Withdrawn', 'Waived'].includes(status)
            ? 'Closed'
            : f.deadline < today
              ? 'Overdue'
              : status === 'Hired' &&
                  !rows.some(
                    (x) => x.kind === 'HireLink' && x.fields.candidateCode === f.candidateCode,
                  )
                ? 'Link employee file'
                : 'Review evidence',
          reference: f.reference,
        },
      ];
    });
}
const cost = (k: number) => (k / 100).toFixed(2);
const minutes = (a: string, b: string) => (Date.parse(a + 'Z') - Date.parse(b + 'Z')) / 60000;
export function planCheck(v: Data) {
  for (const key of [
    'occupiedRooms',
    'roomsPerWorker',
    'minimumStaff',
    'standardHours',
    'restHours',
  ])
    requireThat(
      /^\d{1,4}$/.test(v[key]) && (+v[key] > 0 || key === 'occupiedRooms'),
      'Check ' + key,
    );
  requireThat(
    +v.standardHours <= 24 &&
      +v.restHours <= 72 &&
      minutes(v.departure, v.arrival) > 0 &&
      minutes(v.departure, v.arrival) <= 1440,
    'Use a valid daily coverage window and rest period',
  );
}
export function coverage(rows: Entry[]): Data[] {
  const shifts = duties(rows);
  const plans = rows.filter((r) => r.kind === 'CoveragePlan');
  return plans
    .filter(
      (p, i) =>
        plans.findIndex(
          (q) =>
            q.fields.arrival === p.fields.arrival &&
            q.fields.department === p.fields.department &&
            q.fields.outlet === p.fields.outlet,
        ) === i,
    )
    .map(({ fields: f }) => {
      const required = Math.max(+f.minimumStaff, Math.ceil(+f.occupiedRooms / +f.roomsPerWorker));
      const assigned = new Set<string>(),
        leave = new Set<string>(),
        fatigue = new Set<string>();
      let regular = 0,
        extra = 0;
      for (const d of shifts) {
        if (d.outlet !== f.outlet || d.arrival > f.arrival || d.departure < f.departure) continue;
        const emp = rows.find((x) => x.id === d.employee);
        const dept =
          rows.find((x) => x.kind === 'Profile' && x.fields.employee === d.employee)?.fields
            .department || emp?.fields.department;
        if (dept !== f.department || !emp) continue;
        const number = emp.fields.number;
        if (
          rows.some(
            (x) =>
              x.kind === 'Leave' &&
              x.fields.employee === d.employee &&
              x.fields.start + 'T00:00' < f.departure &&
              x.fields.end >= f.arrival.slice(0, 10),
          )
        ) {
          leave.add(number);
          continue;
        }
        if (
          shifts.some(
            (x) =>
              x.employee === d.employee &&
              x !== d &&
              x.arrival <= d.arrival &&
              minutes(d.arrival, x.departure) < +f.restHours * 60,
          )
        )
          fatigue.add(number);
        if (assigned.has(number)) continue;
        assigned.add(number);
        const worked = interval(d).minutes;
        regular += Math.min(worked, +f.standardHours * 60);
        extra += Math.max(0, worked - +f.standardHours * 60);
      }
      return {
        start: f.arrival,
        end: f.departure,
        outlet: f.outlet,
        department: f.department,
        required: String(required),
        cover: String(assigned.size),
        relief: String(Math.max(0, required - assigned.size)),
        leave: [...leave].join(', ') || '—',
        restReview: [...fatigue].join(', ') || '—',
        overtimeHours: (extra / 60).toFixed(2),
        wholeShiftEstimate: cost(Math.round(((regular + extra * 1.5) * amount(f.hourlyRate)) / 60)),
      };
    });
}
type Register = Entry & { lines?: { employee: string; details: Data; number: string }[] };
export function variance(rows: Register[], run: Register): Data[] {
  const rule = rows.find((r) => r.kind === 'ReleaseRule')?.fields;
  const limit = +(rule?.percent || 25);
  const prev = rows
    .filter((r) => r.kind === 'Run' && r.fields.period < run.fields.period)
    .sort((a, b) => b.fields.period.localeCompare(a.fields.period))[0];
  const lines = run.lines ?? [];
  const total = lines.reduce((n, l) => n + amount(l.details.net), 0);
  return lines.map((l) => {
    const d = l.details,
      old = prev?.lines?.find((t) => t.employee === l.employee)?.details;
    const net = amount(d.net),
      base = amount(old?.net || '0'),
      gross = amount(d.gross);
    const flags = [
      rule && total > amount(rule.budget) && 'Batch limit',
      !old && 'First register',
      Math.abs(net - base) * 100 > limit * base && 'Net change',
      (gross - net) * 100 > limit * gross && 'High deductions',
      old && amount(d.gross) > amount(old.gross) && 'Review allowances or arrears',
    ].filter(Boolean);
    return {
      period: run.fields.period,
      number: l.number,
      priorPeriod: prev?.fields.period || '—',
      previous: cost(base),
      net: cost(net),
      change: cost(net - base),
      grossChange: cost(gross - amount(old?.gross || '0')),
      deductionChange: cost(gross - net - amount(old?.gross || '0') + base),
      review: flags.join(', ') || 'Within limits',
    };
  });
}
export function settlementCutoff(
  queue: {
    gateway: string;
    batch: string;
    day: string;
    status: string;
    monitor: string;
    minor: number;
    checks: string;
  }[],
): Data[] {
  const groups = new Map<string, typeof queue>();
  for (const line of queue) {
    const key = line.gateway + '/' + line.batch;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(line);
  }
  return [...groups.values()].map((lines) => {
    const cleared = lines.filter((x) => x.status === 'cleared' && x.monitor === 'normal');
    const total = lines.reduce((n, x) => n + x.minor, 0);
    const settled = cleared.reduce((n, x) => n + x.minor, 0);
    const rejected = lines.filter((x) => x.status === 'rejected').length;
    const blocked = lines.some(
      (x) =>
        x.monitor !== 'normal' ||
        x.status === 'attention' ||
        (x.status === 'checking' && +x.checks >= 3),
    );
    return {
      batch: lines[0].batch,
      gateway: lines[0].gateway,
      lastActivity: lines[0].day,
      count: String(lines.length),
      confirmed: String(cleared.length),
      rejected: String(rejected),
      submitted: cost(total),
      settled: cost(settled),
      exceptionValue: cost(total - settled),
      action: blocked
        ? 'Escalate · query provider before retry'
        : rejected
          ? 'Review final rejection and successor'
          : cleared.length === lines.length
            ? 'Match statement'
            : 'Hold close · awaiting confirmation',
    };
  });
}
export function specialist(rows: Entry[], assignments: string[], duty: string, today: string) {
  return assignments.some((id) => {
    const f = rows.find(
      (x) => x.kind === 'Grant' && x.fields.assignment === id && x.fields.duty === duty,
    )?.fields;
    return f?.action === 'Grant' && (!f.accessUntil || f.accessUntil >= today);
  });
}
export function accessReview(
  rows: Entry[],
  staff: { name: string; assignment: string }[],
  today: string,
): Data[] {
  const seen = new Set<string>();
  return rows
    .filter((x) => ['Grant', 'SecurityCase'].includes(x.kind))
    .flatMap((x) => {
      const f = x.fields,
        key = x.kind === 'Grant' ? f.assignment + '|' + f.duty : f.reference;
      if (seen.has(key)) return [];
      seen.add(key);
      if (x.kind === 'SecurityCase')
        return [
          {
            owner: f.owner,
            scope: f.securitySeverity + ' · ' + f.reference,
            due: f.deadline,
            status:
              f.milestoneStatus === 'Completed'
                ? 'Closed'
                : f.deadline < today
                  ? 'Escalate'
                  : f.milestoneStatus,
          },
        ];
      if (f.action !== 'Grant') return [];
      return [
        {
          owner:
            staff.find((s) => s.assignment === f.assignment)?.name || 'Review missing assignment',
          scope: f.duty,
          due: f.accessUntil || 'Unbounded',
          status: !f.accessUntil
            ? 'Recertify'
            : f.accessUntil < today
              ? 'Expired'
              : Date.parse(f.accessUntil) - Date.parse(today) <= 30 * 86400000
                ? 'Renew or revoke'
                : 'Current',
        },
      ];
    });
}
