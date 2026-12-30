import { it, expect } from 'vitest';
import { bookingOptions, bookingFields } from './hotel-fields';

const confirmed = {
  id: 'a',
  revision: 2,
  room: '1',
  arrival: '2026-12-29',
  departure: '2026-12-31',
  reference: 'A',
  nightly: 10000,
  state: 'Confirmed',
  expires: '',
  deposit: '0',
};
const diary = {
  today: '2026-12-30',
  rooms: [{ id: '1', number: '101', occupied: false }],
  bookings: [
    confirmed,
    { ...confirmed, id: 'b', arrival: '2026-12-30' },
    { ...confirmed, id: 'c', state: 'Enquiry' },
    { ...confirmed, id: 'd', state: 'No-show' },
    { ...confirmed, id: 'e', state: 'In house' },
    { ...confirmed, id: 'f', state: 'Held' },
  ],
};
const ids = (action: string) => bookingOptions(diary, action).map((o) => o.id);
it('offers no-shows only for missed arrival days and check-in only on the arrival date', () => {
  expect(ids('NoShow')).toEqual(['a@2']);
  expect(ids('Arrival')).toEqual(['b@2']);
});
it('keeps enquiries, holds and checked-in stays distinct', () => {
  expect(ids('Convert')).toEqual(['c@2']);
  expect(ids('Confirm')).toEqual(['f@2']);
  expect(ids('Amend')).toEqual(['a@2', 'b@2', 'c@2', 'f@2']);
  expect(ids('Cancel')).toEqual(ids('Amend'));
  expect(ids('Departure')).toEqual(['e']);
  expect(ids('Deposit')).toEqual(['a', 'b', 'e']);
});
it('retains the selected version and supports old contracts without revisions', () => {
  expect(bookingFields({ booking: 'a@2', minutes: '10' })).toEqual({
    booking: 'a',
    bookingRevision: '2',
    minutes: '10',
  });
  expect(bookingFields({ booking: 'a' })).toEqual({ booking: 'a' });
  expect(bookingFields({ reference: 'R1' })).toEqual({ reference: 'R1' });
});
