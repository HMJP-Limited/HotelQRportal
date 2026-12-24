import { describe, it, expect } from 'vitest';
import { permits } from './oversight.controller.js';
import { batch } from './oversight-tax.js';
const defaults = { profile: 'default', grants: [], revision: 0 } as const;
const role = (profile: 'default' | 'director' | 'supervisor' | 'custom') => ({
  ...defaults,
  profile,
  grants: [],
});
describe('Reporting rights', () => {
  it('distinguishes the supervisor reporting profile from a manager', () => {
    expect(permits('manager', role('supervisor'), 'transactions')).toBe(true);
    expect(permits('manager', role('supervisor'), 'god')).toBe(false);
    expect(permits('manager', role('default'), 'god')).toBe(true);
    expect(permits('property_admin', role('default'), 'god')).toBe(false);
    expect(permits('supervisor', role('default'), 'god')).toBe(false);
    expect(permits('supervisor', { ...role('default'), grants: ['god'] }, 'god')).toBe(true);
  });
  it('keeps directors read only and preserves super admin access', () => {
    for (const key of ['nrs', 'file', 'prepare'] as const)
      expect(permits('cashier', role('director'), key)).toBe(false);
    expect(permits('cashier', role('director'), 'god')).toBe(true);
    expect(permits('group_admin', role('custom'), 'god')).toBe(true);
  });
  it('separates accountant preparation from filing', () => {
    expect(permits('accountant', role('default'), 'prepare')).toBe(true);
    expect(permits('accountant', role('default'), 'file')).toBe(false);
    expect(permits('cashier', { ...role('custom'), grants: ['transactions'] }, 'tax')).toBe(false);
  });
  it('rejects invalid imports as a unit', () => {
    const r = {
      period: '2026-12-24',
      category: 'VAT',
      kind: 'Input VAT',
      amount: 200,
      reference: 'AB',
      evidence: 'Invoice',
    };
    expect(batch.safeParse({ rows: [r] }).success).toBe(true);
    for (const bad of [
      { amount: -1 },
      { amount: 0.01 },
      { period: '2026-13-10' },
      { category: 'CIT' },
      { reference: '=D2' },
    ])
      expect(batch.safeParse({ rows: [r, { ...r, ...bad }] }).success).toBe(false);
  });
});
