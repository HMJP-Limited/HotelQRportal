import { expect, it } from 'vitest';
import { matchingReasons, auditReason, decodeReason, other, maxDetail } from './change-reasons.js';

it('finds reasons by label or related terms in the right workflow', () => {
  expect(matchingReasons('order', '  WRONG   count ')).toEqual(['Incorrect quantity entered']);
  expect(matchingReasons('unpaid', 'machine')).toEqual(['Payment terminal unavailable']);
  expect(matchingReasons('recorded', 'machine')).toEqual([]);
  expect(matchingReasons('recorded', 'bank mismatch')).toEqual([
    'Verified bank credit differs from entry',
  ]);
});

it('keeps review text stable and within the existing audit limits', () => {
  for (const kind of ['order', 'unpaid', 'recorded'] as const) {
    const labels = matchingReasons(kind, '');
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.at(-1)).toBe(other);
    for (const label of labels) {
      const reason = auditReason(label, '  Explained in person  ');
      expect(reason.length).toBeGreaterThanOrEqual(5);
      expect(reason.length).toBeLessThanOrEqual(200);
      const { choice, detail } = decodeReason(reason);
      expect(choice).toBe(label);
      expect(auditReason(choice, detail)).toBe(reason);
    }
  }
});
it('rejects empty, short or overlong explanations and ignores a stale note', () => {
  expect(auditReason(other, '  four  ')).toBe('');
  expect(auditReason(other, 'a'.repeat(maxDetail + 1))).toBe('');
  expect(auditReason(other, 'a'.repeat(maxDetail))).toHaveLength(200);
  expect(auditReason('', 'discarded')).toBe('');
});
