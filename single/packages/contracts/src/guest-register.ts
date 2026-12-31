export const guestPages = {
  'external-bookings': 'External booking synchronisation',
  'direct-booking': 'Direct website bookings',
  'business-date': 'Lodging business date',
  'night-audit': 'Night audit controls',
  'night-audit-exceptions': 'Night audit exceptions',
  continuity: 'Pilot and continuity',
  reports: 'Management reports',
  'register-reports': 'Register reports',
  shifts: 'Reception shifts and floats',
  handover: 'Reception handover',
  supplies: 'Room supplies and minibar',
  maintenance: 'Maintenance and repair controls',
  inspection: 'Inspection and release',
  cleaning: 'Cleaning assignments',
  checkout: 'Departure and settlement',
  documents: 'Checkout documents',
  debtors: 'Company credit',
  fiscal: 'Company invoice rules',
  receipts: 'Reception payment controls',
  advances: 'Booking advances',
  folios: 'Folio and room posting',
  residence: 'Changes in residence',
  'stay-cards': 'Registration cards',
  'room-keys': 'Room keys and electronic access',
  arrival: 'Arrival and keys',
  registration: 'Guest registration',
  visitors: 'Occupants and visitors',
  privacy: 'Privacy and retention',
  'guest-forms': 'Handwritten guest forms',
  'authority-requests': 'Authority requests',
} as const;
export type GuestPage = keyof typeof guestPages;
export const guestRights = {
  view: 'View masked occupants',
  write: 'Record verified occupants',
  visitor: 'Register and check out visitors',
  overnight: 'Approve overnight conversion',
  search: 'Search protected guest matches',
  resolve: 'Review uncertain matches',
  inspect: 'Inspect register details',
  correct: 'Record supervised corrections',
  upload: 'Upload handwritten registration',
  read: 'Read restricted form versions',
  review: 'Review guest forms',
  release: 'Release reviewed form copies',
  export: 'Export approved register extracts',
  hold: 'Manage legal holds',
  erase: 'Dispose of expired records',
};
export type GuestRight = keyof typeof guestRights;
export const guestLabels = {
  name: 'Full name',
  address: 'Last address',
  occupation: 'Occupation or profession',
  idType: 'ID type checked',
  nationality: 'Nationality',
  passport: 'Passport number',
  destination: 'Destination',
  signature: 'Signed declaration reference',
  assistant: 'Responsible person and assistance reference',
  residence: 'Residential address',
  workplace: 'Workplace address',
  origin: 'Place of origin',
  phone: 'Phone',
  email: 'Email',
  company: 'Company',
  guardian: 'Guardian or additional verified particulars',
};
export type GuestField = keyof typeof guestLabels;
export const extras = [
  'destination',
  'signature',
  'residence',
  'workplace',
  'origin',
  'phone',
  'email',
  'company',
  'guardian',
] as const;
export type RegisterSummary = {
  active: boolean;
  rights: GuestRight[];
  uploads: boolean;
  required: string[];
  idTypes: string[];
  count: number;
  expected: number;
  rows: {
    id: string;
    guest: string;
    label: string;
    role: string;
    version: number;
    held: boolean;
    pending: boolean;
    arrived: string | null;
    departed: string | null;
    papers: { version: number; accepted: boolean | null; recorded: string }[];
  }[];
};
