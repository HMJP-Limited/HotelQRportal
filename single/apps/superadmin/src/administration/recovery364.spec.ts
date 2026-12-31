import { it, expect } from 'vitest';
import { incidents } from './recovery364';
it('escalates expired or future evidence, escrow drift and failed jobs', () => {
  const at = '2026-12-01T00:00:00Z',
    now = Date.parse(at);
  const db = {
    ready: true,
    plan: { frequency: 'daily', enabled: true },
    latest: { at },
    history: [{ ok: true }],
    retry: null,
    key: 'A',
    escrow: { key: 'A' },
    rehearsal: { at, passed: true },
  };
  expect(incidents(db, true, now)).toEqual([]);
  expect(incidents(db, true, now - 1)).toHaveLength(2);
  expect(
    incidents({ ...db, key: 'B', history: [{ ok: false }] }, false, now + 27 * 3600000),
  ).toHaveLength(4);
});
