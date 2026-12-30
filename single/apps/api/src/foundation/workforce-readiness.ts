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

import { amount } from './model.js';
import { money } from './pay-engine.js';
import { creditors } from './payroll-settlement.js';
type Run = Entry & { lines?: { employee: string; details: Data }[] };
export function journalControl(rows: Entry[], runs: Run[]): Data[] {
  const mappings = rows
    .filter((r) => r.kind === 'PayMapping')
    .sort((a, b) => b.fields.start.localeCompare(a.fields.start));
  return runs.flatMap((run) => {
    const { period } = run.fields;
    const code = (name: string) =>
      mappings.find((m) => m.fields.payAccount === name && m.fields.start <= period + '-01')?.fields
        .code;
    const sum = (field: string) =>
      (run.lines ?? []).reduce((n, l) => n + amount(l.details[field] || '0'), 0);
    const cost = sum('employerCost'),
      deb = code('Payroll expense');
    const parts = Object.entries({ Salary: ['net'], ...creditors })
      .map(([name, fields]) => ({ name, value: fields.reduce((n, f) => n + sum(f), 0) }))
      .filter((x) => x.value > 0);
    const delta = cost - parts.reduce((n, x) => n + x.value, 0);
    return (parts.length ? parts : [{ name: 'Salary', value: 0 }]).map(({ name, value }) => ({
      period,
      liability: name,
      debit: deb || 'Unmapped',
      credit: code(name) || 'Unmapped',
      amount: money(value),
      variance: money(delta),
      check: delta
        ? 'Investigate imbalance'
        : !deb || !code(name) || deb === code(name)
          ? 'Review accounts'
          : 'Balanced',
    }));
  });
}
