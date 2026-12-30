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
