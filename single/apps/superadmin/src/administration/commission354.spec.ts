import { expect, it } from 'vitest';
import { groupTerms } from './stay-scenario';
import { controlTotals } from '../../../../packages/report-ui/src/commission354';
it('keeps deposits separate from gross sales', () => {
  expect(groupTerms(10000, 5, 5, 10, 20)).toEqual({ advance: 9000, price: 9000, remaining: 36000 });
  expect(() => groupTerms(10000, 4, 5, 0, 20)).toThrow();
  expect(() => groupTerms(10000, 4, 1, 101, 20)).toThrow();
});
it('does not offset employee discrepancies or certify missing trials', () => {
  const entries = [1, -1].map((x) => ({
    period: '2026-12',
    status: 'Review variance',
    net: String(x),
    gross: '0',
    employeePension: '0',
    paye: '0',
    employerCost: '0',
  }));
  expect(controlTotals(entries, 'period', 'Agrees')[0]).toMatchObject({
    exceptions: '2',
    net: '0.00',
  });
  expect(
    controlTotals([{ serviceTeam: 'Kitchen', status: 'Missing' }], 'serviceTeam', 'Verified')[0],
  ).toMatchObject({ exceptions: '1' });
});
