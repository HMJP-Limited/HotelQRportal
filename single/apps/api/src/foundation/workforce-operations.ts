import { amount, dayOffset, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';
import { duties } from './rota.js';
type Run = Entry & { lines?: { employee: string; number: string; details: Data }[] };
const of = (rows: Entry[], kind: string) =>
  rows.filter((r) => r.kind === kind).map((r) => r.fields);
export const checkpoints = [
  'Identity and photo',
  'Employment history',
  'Qualifications',
  'Guarantor',
  'Next of kin',
  'Orientation',
  'Probation review',
];
export function induction(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((e) => {
      const checks = of(rows, 'JoinCheck').filter((f) => f.employee === e.id);
      const pending = checkpoints.filter((step) => {
        const c = checks.find((f) => f.joinStep === step);
        return !c || c.milestoneStatus !== 'Completed' || c.verifiedThrough < today;
      });
      const due = checks.find(
        (c) =>
          pending.includes(c.joinStep) &&
          c === checks.find((d) => d.joinStep === c.joinStep) &&
          c.deadline <= today,
      );
      return {
        staff: e.fields.number,
        progress: Math.round(100 * (1 - pending.length / checkpoints.length)) + '%',
        next: pending.join(', ') || 'Complete',
        due: due?.deadline ?? '—',
        owner: due?.owner ?? '—',
      };
    });
}
