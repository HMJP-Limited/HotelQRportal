import { it, expect } from 'vitest';
import { comparison, providerFile, columns, providers } from './compliance.js';
const period = '2026-06';
const row = {
  employee: 'Doe, Ann',
  staff: '001',
  period,
  rsa: 'PEN123456789012',
  pfa: 'Sample',
  employeePension: '10',
  employerPension: '12',
};
const instructions = columns.map((x) => x + '=' + x).join('\n');
it.each(providers)('generates a mapped mandatory schedule for %s', (provider) => {
  const profile = { activation: 'Live', employerCode: 'QA', provider, instructions };
  const text = Buffer.from(
    providerFile([row, { ...row, period: '2026-05' }], period, profile),
    'base64',
  ).toString();
  expect(text).toContain('22.00');
  expect(text).not.toContain('2026-05');
  expect(() => providerFile([row, row], period, profile)).toThrow();
  expect(() =>
    providerFile([row], period, {
      ...profile,
      instructions: instructions.replace('rsa=rsa', 'rsa=pfa'),
    }),
  ).toThrow();
  expect(() => providerFile([row], period, { ...profile, activation: 'Paused' })).toThrow();
});
it('flags a one kobo difference and rejects missing staff', () => {
  const lines = [
    { number: '001', details: { gross: '100', paye: '10', employeePension: '10', net: '80' } },
  ];
  expect(comparison(lines, '001,100,10,10,80.01')[0]).toMatchObject({
    netVariance: '-0.01',
    result: 'Review',
  });
  expect(() => comparison(lines, '002,100,10,10,80')).toThrow();
});
import { filingReconciliation } from './compliance.js';
it('keeps pension monetary balances separate from filing evidence', () => {
  const runs = [
    {
      period: '2026-01',
      id: 'r',
      liabilities: [{ creditor: 'Pension', due: '50.00', applied: '50.00', remaining: '0.00' }],
    },
  ];
  expect(filingReconciliation([], runs, '2026-03-01')[0].action).toBe('Assign deadline');
  const rows = ['Employee pension', 'Employer pension'].map((scheme, i) => ({
    id: String(i),
    kind: 'Calendar',
    fields: { scheme, payPeriod: '2026-01', deadline: '2026-02-01' },
  }));
  const result = filingReconciliation(rows, runs, '2026-03-01');
  expect(result).toHaveLength(1);
  expect(result[0].action).toBe('Escalate overdue filing');
});
