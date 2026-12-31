import { expect, it } from 'vitest';
import { project } from '../../../../packages/report-ui/src/scenario';
it('compares whole months and rejects impossible deductions', () => {
  const q = { base: 20000, next: 30000, addition: 7000, deduction: 2000, headcount: 4, months: 3 };
  expect(project(q)).toMatchObject({ monthly: 35000, adjustment: 45000, budget: 148000 });
  expect(() => project({ ...q, deduction: 50000 })).toThrow();
});
