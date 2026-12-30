import type { Entry } from './pay-engine.js';
import type { Data } from './model.js';
import { checkpoints } from './workforce-operations.js';
type Row = Entry & {
  decision?: string | null;
  lines?: { employee: string; number: string; details: Data }[];
};
export function commissioning(
  all: Row[],
  staff: { id: string; name: string }[],
  today: string,
): Data[] {
  const roster = new Map(staff.map((x) => [x.id, x.name]));
  const files = all.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  const names = Array.from(roster.values()).map((n) => n.trim().toLowerCase());
  const result: Data[] = [];
  for (const [id, name] of roster) {
    const matches = files.filter((x) => x.fields.login === id);
    const gaps: string[] = [];
    if (names.filter((n) => n === name.trim().toLowerCase()).length > 1 || matches.length > 1)
      gaps.push('Check duplicate identity');
    const e = matches[0];
    if (e?.decision === 'Approved') {
      const refs = all.filter((x) => x.decision === 'Approved' && x.fields.employee === e.id);
      const f = refs.find((x) => x.kind === 'Profile')?.fields ?? e.fields;
      for (const k of ['department', 'emergency', 'contact']) if (!f[k]?.trim()) gaps.push(k);
      if (!roster.has(f.supervisor)) gaps.push('Supervisor');
      if (!f.verifiedThrough || f.verifiedThrough < today) gaps.push('Renew file');
      if (
        !refs.some(
          (x) =>
            x.kind === 'Contract' &&
            x.fields.grade &&
            x.fields.start <= today &&
            (!x.fields.end || x.fields.end >= today),
        )
      )
        gaps.push('Active graded contract');
      if (
        !refs.some(
          (x) => ['Bank', 'Destination'].includes(x.kind) && x.fields.verifiedThrough >= today,
        )
      )
        gaps.push('Bank verification');
      const d = refs.find(
        (x) => x.kind === 'Declaration' && x.fields.year === today.slice(0, 4),
      )?.fields;
      if (!d?.taxId) gaps.push('Tax ID');
      if (!d?.rsa || !d.pfa) gaps.push('Pension details');
      if (refs.some((x) => x.kind === 'Exit' && x.fields.day <= today)) gaps.push('Exit recorded');
    }
    result.push({
      name,
      account: id.slice(-6),
      number: e?.fields.number || '—',
      stage: !e ? 'Draft required' : e.decision === 'Approved' ? 'Approved' : 'Pending approval',
      review:
        gaps.join(' · ') ||
        (!e
          ? 'Link after identity check'
          : e.decision === 'Approved'
            ? 'Run payroll eligibility checks'
            : 'Await reviewer'),
    });
  }
  return result;
}
