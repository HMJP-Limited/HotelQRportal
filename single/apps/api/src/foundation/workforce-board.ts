import type { Entry } from './pay-engine.js';
import type { Data } from './model.js';

export type Sheet = { area: string; title: string; rows: Data[] };
export function setup(rows: Entry[], today: string, rights: Record<string, boolean>) {
  const steps: { kind: string; task: string; status: string; employee?: string }[] = [];
  const done = (ok: boolean) => (ok ? 'Complete' : 'Needs review');
  if (rights.admin) {
    for (const [kind, task] of Object.entries({
      Policy: 'Employer and statutory choices',
      Grade: 'Salary grades',
      Calendar: 'Compliance calendar',
      Tools: 'Workforce tools',
      SettlementPolicy: 'Settlement controls',
    }))
      steps.push({
        kind,
        task,
        status: done(
          rows.some(
            (x) =>
              x.kind === kind &&
              (!x.fields.start || x.fields.start <= today) &&
              (kind !== 'Calendar' || x.fields.deadline >= today),
          ),
        ),
      });
    for (const duty of ['review', 'treasury']) {
      const grants = new Map<string, string>();
      for (const { kind, fields: f } of rows)
        if (kind === 'Grant' && f.duty === duty && !grants.has(f.assignment))
          grants.set(f.assignment, f.action);
      steps.push({
        kind: 'Grant',
        task: 'Independent ' + duty,
        status: done([...grants.values()].includes('Grant')),
      });
    }
  }
  const checks: Record<string, string> = {};
  if (rights.hr)
    Object.assign(checks, {
      Profile: 'Recertify profile',
      Contract: 'Employment terms',
      Induction: 'Onboarding checklist',
    });
  if (rights.pay) checks.Declaration = 'Annual tax and pension details';
  if (rights.treasury) checks.Bank = 'Verify bank details';
  const employees = rows.filter((e) => e.kind === 'Employee');
  if (rights.hr && !employees.length)
    steps.push({ kind: 'Employee', task: 'Create first employee file', status: 'Needs review' });
  for (const e of employees) {
    const related = rows.filter((x) => x.fields.employee === e.id);
    if (related.some((x) => x.kind === 'Separation' && x.fields.day <= today)) continue;
    for (const [kind, title] of Object.entries(checks)) {
      const f =
        related.find(
          (x) =>
            x.kind === kind &&
            (!x.fields.start || x.fields.start <= today) &&
            (!x.fields.year || x.fields.year === today.slice(0, 4)),
        )?.fields ?? (kind === 'Profile' ? e.fields : undefined);
      const ok =
        !!f && (!f.end || f.end >= today) && (!f.verifiedThrough || f.verifiedThrough >= today);
      steps.push({ kind, employee: e.id, task: e.fields.number + ' · ' + title, status: done(ok) });
    }
  }
  return steps.sort((a, b) => b.status.localeCompare(a.status));
}
