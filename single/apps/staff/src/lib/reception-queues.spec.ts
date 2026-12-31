import { it, expect } from 'vitest';
import {
  deskOperation,
  deskPath,
  queueLine,
  visibleQueues,
  type DeskBooking,
} from '@hotelqr/contracts';
import { bookingFields } from './hotel-fields';
it('keeps selection, page and literal filter values in both clients', () => {
  const path = deskPath('hotel', 'Today', 'a', {
    queue: 'Pending transfers',
    floor: 'North & West',
    category: 'A + B',
    source: 'Phone',
    date: '2026-12-30',
    clerk: 'user',
    page: 2,
  });
  expect(Object.fromEntries(new URL(path, 'https://example.invalid').searchParams)).toEqual({
    propertyId: 'hotel',
    tab: 'Today',
    booking: 'a',
    queue: 'Pending transfers',
    floor: 'North & West',
    category: 'A + B',
    source: 'Phone',
    date: '2026-12-30',
    clerk: 'user',
    page: '2',
  });
  expect(deskPath('hotel', 'Shift', 'a')).not.toContain('queue=');
});
it('pins the revision from the drawer and cannot infer an operation from translated text', () => {
  const b: DeskBooking = {
    id: 'a',
    reference: 'A',
    number: '001',
    arrival: '2026-12-30',
    departure: '2027-01-01',
    guest: null,
    state: 'Held',
    detail: {
      action: 'Confirm hold',
      explanation: '',
      readiness: 'Released',
      owner: null,
      revision: 4,
      source: 'Phone',
      transfer: false,
      balance: null,
      currency: 'NGN',
      expires: null,
    },
  };
  expect(deskOperation(b)).toBeUndefined();
  b.detail!.operation = 'Confirm';
  const draft = deskOperation(b)!;
  b.detail!.revision++;
  expect(bookingFields({ booking: draft.booking })).toEqual({ booking: 'a', bookingRevision: '4' });
  expect(deskOperation(b)?.booking).toBe('a@5');
});
it('keeps financial work and handovers out of delegated diary access and flags unassigned work', () => {
  expect(visibleQueues(true)).toHaveLength(9);
  expect(visibleQueues(false)).toEqual([
    'Arrivals',
    'Departures',
    'In-house',
    'Expiring holds',
    'Cleaning',
    'Repairs',
  ]);
  expect(
    queueLine({
      id: 'a',
      title: '101',
      due: null,
      detail: 'Maintenance',
      overdue: false,
      owner: null,
    }),
  ).toContain('Unassigned');
});
