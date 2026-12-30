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
