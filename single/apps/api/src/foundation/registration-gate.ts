import { z } from 'zod';
import { extras } from '@hotelqr/contracts';
import { lookup, requireThat, type Ctx } from './model.js';
const code = z.string().trim().min(1).max(60);
const profile = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9-]{2,20}$/),
  name: code,
  agreement: code,
  ceiling: z.number().int().positive().max(21474836),
  extraLimit: z.number().int().min(0).max(21474836),
  term: z.number().int().min(0).max(365),
  travellers: z.array(z.uuid()).min(1).max(500),
  approvers: z.array(z.uuid()).min(1).max(50),
  services: z.array(z.enum(['lodging', 'extras', 'outlets'])).min(1),
});
const checklist = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[^,\p{Cc}]+$/u),
  )
  .max(16)
  .refine((items) => new Set(items.map((item) => item.toLowerCase())).size === items.length)
  .default([]);
export function supplyRows(value: string) {
  return value
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((x) => x.split('|').map((y) => y.trim()));
}
export const drawerPairs = (s: string) =>
  s
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((x) => x.split('|').map((y) => y.trim()));
export const defaults = {
  'external-bookings': {
    enabled: false,
    partnerCode: '',
    partnerHotel: '',
    channelMap: '',
    reviewOwner: '',
    refreshMinutes: 5,
    feedDays: 14,
    maxAttempts: 3,
  },
  'direct-booking': {
    enabled: false,
    publicPlans: '',
    publicRooms: '',
    webMinutes: 15,
    webDeposit: 100,
    cancellationText: '',
    privacyText: '',
    emailNotices: false,
    poolLimit: 3,
  },
  continuity: { writer: 'existing', fallbackOwner: '', reconciliation: '' },
  reports: {
    enabled: false,
    approvedOnly: true,
    excludeBlocked: true,
    countFree: false,
    countDayUse: false,
    includeTax: false,
    includeFees: false,
    cancelByArrival: true,
    holdMinutes: 60,
    inspectionMinutes: 60,
    hotelView: false,
    downloads: false,
  },
  'register-reports': {
    enabled: false,
    template: 'Guest register',
    allowNotice: false,
    includeVisitors: false,
  },
  'night-audit-exceptions': { allowTransfer: false, transferLimit: 0, resolveHours: 12 },
  'business-date': { enabled: false, cutoff: '00:00' },
  'night-audit': { autoStart: false, separateGrants: true },
  shifts: {
    enabled: false,
    drawers: '',
    floatLimit: 0,
    dropLimit: 0,
    varianceLimit: 0,
    rosterRequired: true,
  },
  handover: { dueMinutes: 60 },
  supplies: { mappings: '' },
  maintenance: {
    urgentAll: false,
    requirePartsReference: false,
    requireVerificationReference: true,
  },
  inspection: { checklist: [] as string[], separateRelease: false },
  cleaning: {
    checklist: [] as string[],
    requireStart: false,
    priority: true,
    showPreparation: false,
    taskGrants: false,
    minutes: 0,
  },
  checkout: { prepaidOnly: false, restricted: false },
  documents: { enabled: false, invoice: false, copies: false },
  debtors: { enabled: false, profiles: [] as z.infer<typeof profile>[] },
  fiscal: { prefix: 'HQ', evidence: '', effective: '', track: true },
  receipts: {
    enabled: false,
    cash: false,
    pos: false,
    transfer: false,
    paystack: false,
    merchant: '',
    limit: 0,
    validMinutes: 15,
    remindMinutes: 5,
  },
  advances: { enabled: false, importMatch: false },
  folios: { enabled: false, nightRun: false, byAmount: false, byLine: false },
  residence: {
    enabled: false,
    dates: false,
    moves: false,
    occupants: false,
    requests: false,
    consent: true,
    threshold: 0,
    approveMoves: true,
  },
  'stay-cards': { enabled: false, reprints: 0 },
  'room-keys': { enabled: false, reprints: 0, requiresCard: true },
  arrival: {
    enabled: false,
    depositPercent: 100,
    creditLimit: 0,
    allowEarly: false,
    alternatives: false,
    validMinutes: 30,
    inspectionHours: 24,
  },
  registration: {
    active: false,
    effective: '',
    jurisdiction: '',
    form: '',
    idTypes: [] as string[],
    required: [] as string[],
  },
  visitors: { enabled: false, max: 2, overnight: false },
  privacy: { days: 0, purpose: '' },
  'guest-forms': { enabled: false, strict: false, independent: true, days: 0 },
  'authority-requests': { copies: false, recipients: [] as string[] },
};
const nairaLimit = z.number().int().min(0).max(21474836);
export const policies = {
  'external-bookings': z.strictObject({
    enabled: z.boolean(),
    partnerCode: z.string().max(40),
    partnerHotel: z.string().max(64),
    channelMap: z.string().max(6000),
    reviewOwner: z.string().max(80),
    refreshMinutes: z.number().int().min(1).max(60),
    feedDays: z.number().int().min(1).max(31),
    maxAttempts: z.number().int().min(1).max(8),
  }),
  'direct-booking': z
    .strictObject({
      enabled: z.boolean(),
      publicPlans: z.string().max(1000),
      publicRooms: z.string().max(4000),
      webMinutes: z.number().int().min(5).max(60),
      webDeposit: z.number().int().min(0).max(100),
      poolLimit: z.number().int().min(1).max(100),
      emailNotices: z.boolean(),
      cancellationText: z.string().trim().max(1200),
      privacyText: z.string().trim().max(1600),
    })
    .refine(
      (x) =>
        !x.enabled ||
        (x.publicPlans.trim() &&
          x.publicRooms.trim() &&
          x.cancellationText.length >= 10 &&
          x.privacyText.length >= 10),
    ),
  continuity: z.strictObject({
    writer: z.enum(['existing', 'paused', 'reception', 'fallback']),
    fallbackOwner: z.uuid(),
    reconciliation: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9._/-]{2,63}$/i),
  }),
  reports: z.strictObject({
    enabled: z.boolean(),
    approvedOnly: z.boolean(),
    excludeBlocked: z.boolean(),
    countFree: z.boolean(),
    countDayUse: z.boolean(),
    includeTax: z.boolean(),
    includeFees: z.boolean(),
    cancelByArrival: z.boolean(),
    holdMinutes: z.number().int().min(1).max(1440),
    inspectionMinutes: z.number().int().min(1).max(10080),
    hotelView: z.boolean(),
    downloads: z.boolean(),
  }),
  'register-reports': z.strictObject({
    enabled: z.boolean(),
    template: code,
    allowNotice: z.boolean(),
    includeVisitors: z.boolean(),
  }),
  'night-audit-exceptions': z
    .strictObject({
      allowTransfer: z.boolean(),
      transferLimit: z.number().int().min(0).max(21000000),
      resolveHours: z.number().int().min(1).max(72),
    })
    .refine((x) => !x.allowTransfer || x.transferLimit > 0, 'Set a positive transfer ceiling.'),
  'business-date': z.strictObject({
    enabled: z.boolean(),
    cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  }),
  'night-audit': z.strictObject({ autoStart: z.boolean(), separateGrants: z.boolean() }),
  shifts: z
    .strictObject({
      enabled: z.boolean(),
      drawers: z.string().trim().max(8000),
      floatLimit: nairaLimit,
      dropLimit: nairaLimit,
      varianceLimit: nairaLimit,
      rosterRequired: z.boolean(),
    })
    .refine((v) => {
      const rows = drawerPairs(v.drawers);
      return (
        (!v.enabled || rows.length > 0) &&
        rows.every(
          (r) => r.length === 2 && r.every((s) => /^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,39}$/.test(s)),
        ) &&
        new Set(rows.map((r) => r[1].toLowerCase())).size === rows.length
      );
    }),
  handover: z.strictObject({ dueMinutes: z.number().int().min(1).max(10080) }),
  supplies: z.strictObject({
    mappings: z
      .string()
      .trim()
      .max(30000)
      .refine((text) => {
        const rows = supplyRows(text);
        return (
          rows.every(
            (x) =>
              x.length === 4 &&
              x.every((y) => y.length > 0 && y.length <= 100) &&
              ['Linen', 'Amenity', 'Cleaning', 'Complimentary', 'Minibar'].includes(x[2]),
          ) && new Set(rows.map((x) => JSON.stringify(x.slice(0, 2)))).size === rows.length
        );
      }),
  }),
  maintenance: z.strictObject({
    urgentAll: z.boolean(),
    requirePartsReference: z.boolean(),
    requireVerificationReference: z.boolean(),
  }),
  inspection: z.strictObject({ checklist, separateRelease: z.boolean() }),
  cleaning: z.strictObject({
    checklist,
    requireStart: z.boolean().default(false),
    priority: z.boolean(),
    showPreparation: z.boolean(),
    taskGrants: z.boolean(),
    minutes: z.number().int().min(0).max(10080),
  }),
  checkout: z.strictObject({ prepaidOnly: z.boolean(), restricted: z.boolean() }),
  documents: z.strictObject({ enabled: z.boolean(), invoice: z.boolean(), copies: z.boolean() }),
  debtors: z
    .strictObject({ enabled: z.boolean(), profiles: z.array(profile).max(500) })
    .refine(
      (v) =>
        (!v.enabled || v.profiles.length > 0) &&
        new Set(v.profiles.map((p) => p.code)).size === v.profiles.length,
    ),
  fiscal: z.strictObject({
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Z]{2,8}$/),
    evidence: code,
    effective: z.iso.date(),
    track: z.boolean(),
  }),
  receipts: z
    .strictObject({
      enabled: z.boolean(),
      cash: z.boolean(),
      pos: z.boolean(),
      transfer: z.boolean(),
      paystack: z.boolean(),
      merchant: z.string().trim().max(60),
      limit: z.number().int().min(0).max(21474836),
      validMinutes: z.number().int().min(1).max(1440),
      remindMinutes: z.number().int().min(1).max(1440),
    })
    .refine(
      (x) =>
        !x.enabled ||
        (x.limit > 0 &&
          (x.cash || x.pos || x.transfer || x.paystack) &&
          (!(x.pos || x.transfer || x.paystack) || x.merchant.length >= 3)),
    ),
  advances: z.strictObject({ enabled: z.boolean(), importMatch: z.boolean() }),
  folios: z.strictObject({
    enabled: z.boolean(),
    nightRun: z.boolean(),
    byAmount: z.boolean(),
    byLine: z.boolean(),
  }),
  residence: z.strictObject({
    enabled: z.boolean(),
    dates: z.boolean(),
    moves: z.boolean(),
    occupants: z.boolean(),
    requests: z.boolean(),
    consent: z.boolean(),
    threshold: z.number().int().min(0).max(21474836),
    approveMoves: z.boolean(),
  }),
  'stay-cards': z.strictObject({ enabled: z.boolean(), reprints: z.number().int().min(0).max(20) }),
  'room-keys': z.strictObject({
    enabled: z.boolean(),
    reprints: z.number().int().min(0).max(20),
    requiresCard: z.boolean(),
  }),
  arrival: z.strictObject({
    enabled: z.boolean(),
    depositPercent: z.number().int().min(1).max(100),
    creditLimit: z.number().int().min(0).max(21474836),
    allowEarly: z.boolean(),
    alternatives: z.boolean(),
    validMinutes: z.number().int().min(1).max(1440),
    inspectionHours: z.number().int().min(1).max(168),
  }),
  registration: z.strictObject({
    active: z.boolean(),
    effective: z.iso.date(),
    jurisdiction: code,
    form: code,
    idTypes: z.array(code).min(1).max(30),
    required: z.array(z.enum(extras)).max(extras.length),
  }),
  visitors: z.strictObject({
    enabled: z.boolean(),
    max: z.number().int().min(1).max(50),
    overnight: z.boolean(),
  }),
  privacy: z.strictObject({ days: z.number().int().min(1).max(36500), purpose: code }),
  'guest-forms': z
    .strictObject({
      enabled: z.boolean(),
      strict: z.boolean(),
      independent: z.boolean(),
      days: z.number().int().min(1).max(36500),
    })
    .refine((x) => !x.strict || x.enabled),
  'authority-requests': z
    .strictObject({ copies: z.boolean(), recipients: z.array(code).max(50) })
    .refine((x) => !x.copies || x.recipients.length > 0),
};
export function rule<K extends keyof typeof defaults>(
  c: Pick<Ctx, 'controls'>,
  page: K,
): (typeof defaults)[K] {
  const row = lookup(c, 'GuestPolicy', page);
  return row
    ? (policies[page].parse(JSON.parse(row.data.json)) as (typeof defaults)[K])
    : defaults[page];
}
export function liveRegister(c: Ctx) {
  const r = rule(c, 'registration');
  return r.active && r.effective <= c.today;
}
export async function registerArrival(
  c: Ctx,
  booking: string,
  room: string,
  guests: number,
  digest: string,
) {
  const { tx, p } = c;
  const rows = await tx.$queryRaw<
    {
      role: string;
      charge_digest: string;
      registration_version: number;
      pending: boolean;
      accepted: boolean;
    }[]
  >`
 select g.role,g.charge_digest,g.registration_version,cardinality(g.candidates)>0 pending,
 (select accepted from guest_papers f where f.property_id=g.property_id and f.entry=g.id and f.entry_version>=(select max(v.version) from guest_revisions v where v.property_id=g.property_id and v.entry=g.id) order by f.version desc limit 1) accepted
 from guest_register g where g.property_id=${p} and g.booking=${booking} and role in ('Lead','Companion') for update`;
  if (!liveRegister(c) && !rows.length) return;
  requireThat(
    rows.length === guests && rows.some((x) => x.role === 'Lead' && x.charge_digest === digest),
    'Verify every occupant and match the registered lead guest before arrival.',
  );
  const strict = rule(c, 'guest-forms').strict;
  requireThat(
    rows.every(
      (x) =>
        !x.pending &&
        x.registration_version === lookup(c, 'GuestPolicy', 'registration')?.revision &&
        (!strict || x.accepted),
    ),
    'Review duplicate matches, required forms and the current registration rules.',
  );
  await tx.$executeRaw`update guest_register set arrived=now(),room=${room} where property_id=${p} and booking=${booking} and role in ('Lead','Companion')`;
}
