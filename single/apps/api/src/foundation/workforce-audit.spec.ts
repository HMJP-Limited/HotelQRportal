import { it, expect } from 'vitest';
import * as audit from './workforce-audit.js';
const row = (kind: string, fields: Record<string, string>, id = '1') => ({ kind, fields, id });
it('flags both duplicate identities without exposing login ids', () => {
  const a = row('Employee', { number: ' x ', login: 'hidden' });
  const list = audit.linkExceptions(
    [a, row('Employee', { number: 'X', login: 'hidden' }), { ...a, decision: 'Declined' }],
    [{ id: 'hidden' }],
  );
  expect(list).toHaveLength(2);
  expect(JSON.stringify(list)).not.toContain('hidden');
});

it('uses current override and flags minimum', () => {
  const fields = { employee: '1', start: '2026-01-01', grade: 'A' };
  expect(
    audit.rates(
      [
        row('Employee', { number: 'x' }),
        row('Contract', fields),
        row('Grade', { ...fields, code: 'A', basic: '300' }),
        row('Salary', { ...fields, basic: '10' }),
      ],
      '2026-02-01',
      { minimum: '20' },
    )[0],
  ).toMatchObject({ monthly: '10.00', next: 'Below minimum' });
});
