import type { Entry } from './pay-engine.js';
import type { Data } from './model.js';
const of = (rows: Entry[], kind: string) =>
  rows.filter((r) => r.kind === kind).map((r) => r.fields);
export const launchTasks = [
  'Legal employer',
  'Departments and employment types',
  'Staff import and login matching',
  'Grades and contracts',
  'Leave and attendance rules',
  'Opening balances',
  'Independent approval routing',
  'Parallel payroll sign-off',
];
export function launchSteps(rows: Entry[], today: string): Data[] {
  const active = rows.filter(
    (r) =>
      r.kind === 'Employee' &&
      !rows.some((x) => x.kind === 'Exit' && x.fields.employee === r.id && x.fields.day <= today),
  );
  const has = (kind: string) => of(rows, kind).some((f) => !f.start || f.start <= today);
  const logins = active.map((e) => e.fields.login).filter(Boolean);
  const valid = [
    has('Policy'),
    !!active.length && active.every((e) => e.fields.department && e.fields.employment),
    !!active.length && new Set(logins).size === logins.length,
    !!active.length &&
      active.every((e) =>
        of(rows, 'Contract').some(
          (c) =>
            c.employee === e.id &&
            c.start <= today &&
            c.end >= today &&
            of(rows, 'Grade').some((g) => g.code === c.grade && g.start <= today),
        ),
      ),
    has('Policy'),
    true,
    has('Grant'),
    has('ParallelLedger'),
  ];
  const steps = launchTasks.map((step, i) => {
    const f = of(rows, 'LaunchStep').find((v) => v.launchTask === step);
    return {
      step,
      owner: f?.owner ?? 'Unassigned',
      renew: f?.verifiedThrough ?? '—',
      next: !valid[i]
        ? 'Review source records'
        : !f || f.verifiedThrough < today || f.milestoneStatus !== 'Completed'
          ? 'Verify evidence'
          : 'Complete',
    };
  });
  const progress =
    Math.floor((100 * steps.filter((s) => s.next === 'Complete').length) / steps.length) + '%';
  return steps.map((s) => ({ ...s, progress }));
}
