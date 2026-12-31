import { expect, it } from 'vitest';
import { complete, moduleFor, policyEdit } from './business-policy.js';
it('keeps payroll and purchasing separate from general writes', () => {
  expect(moduleFor('/api/v1/staff/hotel-controls/:propertyId/people', { kind: 'Salary' })).toBe(
    'Payroll',
  );
  expect(moduleFor('/api/v1/staff/sku/:propertyId/stores', { action: 'Purchase' })).toBe(
    'Purchasing',
  );
  expect(moduleFor('/api/v1/staff/business-approvals/:property')).toBeUndefined();
});
it('does not convert an expired executive authorization into a zero-step rule', () => {
  const { rules } = policyEdit.parse({
    revision: 0,
    reason: 'Testing',
    rules: [
      { module: 'Payroll', mode: 'Executive', steps: [] },
      { module: 'Orders', mode: 'Minimum', steps: ['a', 'b', 'c'], minimum: 2 },
    ],
  });
  expect(complete(rules[0], 1)).toBe(false);
  expect(complete(rules[1], 1)).toBe(false);
  expect(complete(rules[1], 2)).toBe(true);
});
