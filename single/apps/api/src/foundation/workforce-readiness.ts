import type { Entry } from './pay-engine.js';
import type { Data, Member } from './model.js';
export function readiness(rows: Entry[], staff: Member[], today: string): Data[] {
  const people = rows.filter((x) => x.kind === 'Employee');
  const name = (id: string) => staff.find((s) => s.id === id)?.name;
  return people.map((p) => {
    const latest = (kind: string) =>
      rows.find((x) => x.kind === kind && x.fields.employee === p.id)?.fields;
    const f = { ...p.fields, ...latest('Profile') };
    const gaps = Object.entries({
      'Linked account': !!name(p.fields.login),
      Manager: !!name(f.supervisor),
      'Current profile': f.verifiedThrough >= today,
      'Family history': !!latest('Personnel'),
      Qualifications: !!latest('QualificationRecord'),
      Contract: rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === p.id &&
          x.fields.start <= today &&
          x.fields.end >= today,
      ),
      Photo: rows.some(
        (x) =>
          x.kind === 'Document' &&
          x.fields.employee === p.id &&
          x.fields.documentType === 'Staff photograph' &&
          x.fields.verifiedThrough >= today,
      ),
    }).filter(([, ok]) => !ok);
    return {
      number: p.fields.number,
      name: f.legalName,
      department: f.department,
      position: f.position,
      supervisor: name(f.supervisor) || 'Review',
      coverage: Math.round(((7 - gaps.length) * 100) / 7) + '%',
      next: gaps.map(([k]) => k).join(', ') || 'Complete',
    };
  });
}
