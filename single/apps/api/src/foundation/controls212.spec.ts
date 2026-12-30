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
import { coverage } from './workforce-controls.js';

it('counts distinct starts for targets and carries overnight coverage forward', () => {
  const result = coverage(
    [
      r('Staffing', { day: today, outlet: 'a', units: '1' }),
      r('Duty', {
        arrival: '2026-12-29T23:00',
        departure: today + 'T02:00',
        employee: '1',
        outlet: 'a',
        reference: 'd',
      }),
    ],
    today,
    today,
  );
  expect(result[0]).toMatchObject({
    shortfall: '1',
    hourlyFromMidnight: expect.stringMatching(/^1 1 0/),
  });
});
