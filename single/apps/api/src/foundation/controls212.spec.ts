import { expect, it } from 'vitest';
import { fileReview } from './workforce-controls.js';
const r = (kind: string, fields: Record<string, string>, id = kind) => ({ id, kind, fields });
const today = '2026-12-30';
it('matches Nigerian contact formats privately and uses the latest correction', () => {
  const files = [
    r('Employee', { number: '1', contact: '08012345678' }, 'a'),
    r('Employee', { number: '2', contact: '+234 8012345678' }, 'b'),
  ];
  expect(fileReview(files, today)[0].possibleDuplicates).toBe('2');
  expect(
    fileReview([r('Profile', { employee: 'b', contact: '08012345677' }), ...files], today)[0]
      .possibleDuplicates,
  ).toBe('None');
});
