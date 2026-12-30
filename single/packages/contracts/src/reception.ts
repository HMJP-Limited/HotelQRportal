export type DeskBooking = {
  id: string;
  reference: string;
  number: string;
  arrival: string;
  departure: string;
  state: string;
  guest: string | null;
};
export type ReceptionDesk = {
  properties: { id: string; name: string }[];
  property: string;
  operator: string;
  operatorId: string;
  layout: '08' | '12' | null;
  today: string;
  now: string;
  shift: { startsAt: string; endsAt: string; role: string } | null;
  guestAccess: boolean;
  manage: boolean;
  bookings: DeskBooking[];
  selected: DeskBooking | null;
  more: boolean;
};
export const deskSections = ['Today', 'Rooms', 'Calendar', 'Guests', 'Shift'] as const;
export type DeskSection = (typeof deskSections)[number];
export function deskPath(property: string, tab: DeskSection, selected: string) {
  const parts = ['tab=' + tab];
  if (property) parts.push('propertyId=' + encodeURIComponent(property));
  if (selected) parts.push('booking=' + encodeURIComponent(selected));

  return '/staff/reception/workspace?' + parts.join('&');
}
export function deskDate(value: string | number, clock = false) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    ...(clock
      ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
      : { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
  }).format(new Date(value));
}
