import { it, expect } from 'vitest';
import type { Data } from './model.js';
const row = (kind: string, fields: Data = {}, id = 'e') => ({ kind, id, fields });
import { induction } from './workforce-operations.js';
it('reopens expired onboarding evidence and respects the latest check', () => {
  const v = {
    employee: 'e',
    joinStep: 'Guarantor',
    verifiedThrough: '2026-01-01',
    milestoneStatus: 'Completed',
  };
  const a = [row('Employee'), row('JoinCheck', v)];
  expect(induction(a, v.verifiedThrough)[0].next).not.toContain('Guarantor');
  expect(induction(a, '2026-02-01')[0].next).toContain('Guarantor');
});
