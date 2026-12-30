import { expect, it } from 'vitest';
import { turnover, workOptions } from './turnover';
import { bookingFields } from './hotel-fields';
it('filters floors without leaking staff ids and preserves server priority and alerts', () => {
  const w = {
    room: 'one',
    worker: 'secret',
    state: 'Assigned',
    version: 3,
    floor: 'A',
    number: '102',
    age: 32,
  };
  const q = turnover(
    [
      w,
      { ...w, number: '104', failed: true, reassigned: true, overdue: true },
      { ...w, state: 'Released' },
      { ...w, occupied: true },
      { ...w, floor: 'B' },
    ],
    'A',
  );
  expect(q.summary).toBe('2 open of 3 overall · 1 with alerts');
  expect(q.rows.map((x) => x.number)).toEqual(['102', '104']);
  expect(q.rows[1].alerts).toBe('Overdue · Delivery failed · Reassigned');
  expect(JSON.stringify(q)).not.toContain('secret');
});
it('keeps the selected work version through a background refresh', () => {
  const w = { room: 'one', worker: null, state: 'Rework', version: 5 };
  const [choice] = workOptions([w], new Map([['one', 'Room 1']]));
  w.version++;
  expect(bookingFields({ room: choice.id, version: '' })).toEqual({ room: 'one', version: '5' });
});
