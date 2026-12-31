import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
export const fixed: Record<string, string> = {
  'New Year': '01-01',
  'Workers’ Day': '05-01',
  'Democracy Day': '06-12',
  'Independence Day': '10-01',
  Christmas: '12-25',
  'Boxing Day': '12-26',
  'Valentine’s Day': '02-14',
  'International Women’s Day': '03-08',
  'Children’s Day': '05-27',
  'Christmas Eve': '12-24',
  'New Year’s Eve': '12-31',
};
export const confirm = [
  'Ramadan',
  'Eid al-Fitr',
  'Eid al-Adha',
  'Eid-el-Maulud',
  'Islamic New Year',
  'Laylat al-Qadr',
];
export const personal = ['Birthday', 'Work anniversary'];
export const other = [
  'Mother’s Day',
  'Father’s Day',
  'Customer Service Week',
  'Staff recognition',
  'Hotel anniversary',
  'Custom',
];
export const recurring = (kind: string) => personal.includes(kind);
export function calendar(y: number) {
  // Gregorian computus, Meeus/Jones/Butcher
  const floor = Math.floor,
    a = y % 19,
    b = floor(y / 100),
    c = y % 100,
    d = floor(b / 4),
    e = b % 4,
    f = floor((b + 8) / 25),
    g = floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    l = (32 + 2 * e + 2 * floor(c / 4) - h - (c % 4)) % 7,
    m = floor((a + 11 * h + 22 * l) / 451),
    s = h + l - 7 * m + 114;
  const easter = Temporal.PlainDate.from({ year: y, month: floor(s / 31), day: (s % 31) + 1 });
  return Object.fromEntries([
    ...Object.entries(fixed).map(([k, v]) => [k, y + '-' + v]),
    ['Good Friday', easter.subtract({ days: 2 }).toString()],
    ['Easter', easter.toString()],
    ['Easter Monday', easter.add({ days: 1 }).toString()],
  ]) as Record<string, string>;
}
export const day = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/)
  .refine((x) => {
    try {
      return Temporal.PlainDate.from(x).toString() === x;
    } catch {
      return false;
    }
  });
const line = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\r\n]+$/);
const para = z.string().trim().max(1200);
export const draft = z
  .object({
    audienceType: z.enum(['staff', 'guests', 'loyalty']).default('staff'),
    occasion: line,
    localDate: day,
    localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    confirmed: z.boolean(),
    includeInvited: z.boolean(),
    design: z.number().int().min(0).max(5),
    subject: line,
    heading: line,
    p0: para.min(1),
    p1: para,
    p2: para,
    note: para,
    p3: para,
    exclude: z.array(z.string().uuid()).max(5000).default([]),
  })
  .strict();
export type Draft = z.infer<typeof draft>;
export function schedule(x: Draft, zone: string) {
  const dates = calendar(+x.localDate.slice(0, 4)),
    k = x.occasion;
  if (
    !(Object.hasOwn(dates, k)
      ? dates[k] === x.localDate
      : [...confirm, ...personal, ...other].includes(k)) ||
    (confirm.includes(k) && !x.confirmed) ||
    (x.audienceType !== 'staff' &&
      (x.includeInvited || recurring(k) || k === 'Staff recognition')) ||
    (recurring(k) && x.includeInvited) ||
    (x.design > 0 && k !== 'Christmas')
  )
    throw new BadRequestException('Check occasion, date confirmation, audience and design');
  return new Date(
    Temporal.PlainDate.from(x.localDate).toZonedDateTime({ timeZone: zone, plainTime: x.localTime })
      .epochMilliseconds,
  );
}
export const profile = z
  .object({
    preferred: z
      .string()
      .trim()
      .max(60)
      .regex(/^[^\r\n]*$/),
    birthday: z.string().refine((v) => !v || day.safeParse('2000-' + v).success),
    start: z.union([z.literal(''), day]),
    birthdayOptIn: z.boolean(),
    anniversaryOptIn: z.boolean(),
    optOut: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict()
  .refine((x) => (!x.birthdayOptIn || !!x.birthday) && (!x.anniversaryOptIn || !!x.start));
export type Details = z.infer<typeof profile>;
export const empty: Details = {
  preferred: '',
  birthday: '',
  start: '',
  birthdayOptIn: false,
  anniversaryOptIn: false,
  optOut: false,
  revision: 0,
};
export function occasionDay(kind: string, p: Details, year: number) {
  const birth = kind === 'Birthday',
    md = birth ? p.birthday : p.start.slice(5);
  if (
    !md ||
    p.optOut ||
    !(birth ? p.birthdayOptIn : p.anniversaryOptIn) ||
    (!birth && +p.start.slice(0, 4) >= year)
  )
    return '';
  return year + '-' + (md === '02-29' && !day.safeParse(year + '-02-29').success ? '02-28' : md);
}
