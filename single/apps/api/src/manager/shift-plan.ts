import { BadRequestException, ConflictException } from '@nestjs/common';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    try {
      return Temporal.PlainDate.from(s).toString() === s;
    } catch {
      return false;
    }
  });
const id = z.string().uuid();
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
const reportPeriod = z
  .object({
    from: hm,
    to: hm,
    endDays: z.number().int().min(0).max(3),
  })
  .strict()
  .refine(({ from, to, endDays }) => {
    const duration = minutes(to) - minutes(from) + endDays * 1440;
    return duration >= 15 && duration <= 72 * 60;
  }, 'Reporting periods must be between 15 minutes and 72 hours.');
const reportingSchema = z
  .object({
    baseline: reportPeriod,
    staff: z.array(z.object({ user: id, period: reportPeriod }).strict()).max(500),
  })
  .strict();
type Reporting = z.infer<typeof reportingSchema>;

export function defaultDailyReporting(property: string): Reporting | undefined {
  return property === process.env.STAFF_DAILY_REPORT_PROPERTY
    ? { baseline: { from: '08:00', to: '11:00', endDays: 1 }, staff: [] }
    : undefined;
}

export async function dailyReporting(
  db: Pick<import('@prisma/client').Prisma.TransactionClient, '$queryRaw'>,
  property: string,
  user: string,
  day: string,
) {
  const [row] = await db.$queryRaw<{ reporting: Reporting | null }[]>`
    SELECT settings->'reporting' AS reporting FROM shift_plans
    WHERE property_id=${property} AND effective<=${day}::date ORDER BY revision DESC LIMIT 1`;
  const settings = row?.reporting ?? defaultDailyReporting(property);
  return settings?.staff.find((r) => r.user === user)?.period ?? settings?.baseline;
}

export const planSchema = z
  .object({
    enabled: z.boolean(),
    reporting: reportingSchema.optional(),
    templates: z
      .array(
        z.object({ id: key, name: z.string().trim().min(1).max(48), from: hm, to: hm }).strict(),
      )
      .min(1)
      .max(40),
    baseline: key,
    rules: z
      .array(
        z
          .object({
            person: id.nullable(),
            outlet: id.nullable(),
            role: z.string().min(1).max(48).nullable(),
            from: date.nullable(),
            until: date.nullable(),
            days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
            alternate: z.boolean(),
            slots: z.array(key).max(4),
          })
          .strict(),
      )
      .max(500),
  })
  .strict();
export const publication = z
  .object({
    revision: z.number().int().min(0),
    effective: date,
    reason: z.string().trim().min(3).max(300),
    settings: planSchema,
  })
  .strict();
export type Plan = z.infer<typeof planSchema>;
export type Edition = { revision: number; effective: string; settings: Plan };
export type Target = { user: string; outlet: string; roles: string[]; name: string };
export const initial: Plan = {
  enabled: false,
  baseline: 'day',
  rules: [],
  templates: [
    { id: 'morning', name: 'Morning', from: '06:00', to: '14:00' },
    { id: 'afternoon', name: 'Afternoon', from: '14:00', to: '22:00' },
    { id: 'night', name: 'Night', from: '22:00', to: '06:00' },
    { id: 'day', name: 'Day', from: '07:00', to: '19:00' },
    { id: 'overnight', name: 'Overnight', from: '19:00', to: '07:00' },
  ],
};
export function offset(day: string, n: number) {
  return Temporal.PlainDate.from(day).add({ days: n }).toString();
}
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
function reject(message: string): never {
  throw new BadRequestException(message);
}
function applies(r: Plan['rules'][number], t: Target) {
  return (
    (!r.person || r.person === t.user) &&
    (!r.outlet || r.outlet === t.outlet) &&
    (!r.role || t.roles.includes(r.role))
  );
}
function rank(r: Plan['rules'][number]) {
  return (
    (r.from && r.from === r.until ? 32 : 0) +
    (r.person ? 16 : 0) +
    (r.outlet ? 4 : 0) +
    (r.role ? 2 : 0) +
    (r.from || r.until ? 1 : 0)
  );
}
const dayNo = (date: string) => Date.parse(date) / 86400000;
function select(p: Plan, t: Target, day: string) {
  const num = dayNo(day);
  const weekday = ((((num + 3) % 7) + 7) % 7) + 1;
  let best: Plan['rules'][number] | undefined,
    conflict = false;
  for (const r of p.rules) {
    if (
      !applies(r, t) ||
      (r.from && day < r.from) ||
      (r.until && day > r.until) ||
      !r.days.includes(weekday)
    )
      continue;
    if (r.alternate && r.from && Math.floor((num - dayNo(r.from)) / 7) % 2) continue;
    if (!best || rank(r) > rank(best)) {
      best = r;
      conflict = false;
    } else if (rank(r) === rank(best)) conflict = true;
  }
  if (conflict)
    throw new ConflictException(
      'Competing schedules for ' + t.name + ' on ' + day + '. Adjust the dates or weekdays.',
    );
  const source = best
    ? best.person
      ? 'Staff override'
      : best.role
        ? 'Role schedule'
        : best.outlet
          ? 'Outlet schedule'
          : 'Hotel calendar'
    : 'Hotel default';
  return {
    source,
    slots: (best ? best.slots : [p.baseline])
      .map((k) => p.templates.find((s) => s.id === k)!)
      .sort((a, b) => a.from.localeCompare(b.from)),
  };
}
export function validatePlan(
  p: Plan,
  targets: Target[],
  effective: string,
  prior?: Plan,
  preview = false,
) {
  if (p.reporting) {
    const ids = new Set(p.reporting.staff.map(({ user }) => user));
    if (ids.size !== p.reporting.staff.length)
      reject('Use one Daily Summary override per employee.');
  }
  const ids = new Set(p.templates.map((x) => x.id));
  if (
    ids.size !== p.templates.length ||
    new Set(p.templates.map((x) => x.name.toLowerCase())).size !== ids.size ||
    !ids.has(p.baseline)
  )
    reject('Use unique template names and select a hotel default.');
  for (const s of p.templates)
    if ((minutes(s.to) - minutes(s.from) + 1440) % 1440 < 15)
      reject('Each shift must be at least 15 minutes with different start and end times.');
  for (const r of p.rules) {
    if ((r.from && r.until && r.from > r.until) || (r.alternate && !r.from))
      reject('Check start and end dates. A fortnightly rule needs a start date.');
    if (
      !r.slots.every((k) => ids.has(k)) ||
      new Set(r.slots).size !== r.slots.length ||
      new Set(r.days).size !== r.days.length
    )
      reject('Check the selected templates and weekdays.');
    if (!preview && !targets.some((t) => applies(r, t)))
      reject('Choose an active staff member, role and outlet within their assigned scope.');
  }
  if (!p.enabled) return;
  // A fortnight spans both phases. Check every change of eligibility and overnight boundary.
  const yesterday = offset(effective, -1);
  const days = new Map<string, string[]>();
  for (const t of targets) {
    const relevant = { ...p, rules: p.rules.filter((r) => applies(r, t)) };
    const starts = new Set<string>([effective]);
    for (const r of relevant.rules) {
      if (r.from && r.from >= effective) starts.add(r.from);
      if (r.until && r.until >= effective) starts.add(offset(r.until, 1));
    }
    for (const d of starts) {
      if (!days.has(d))
        days.set(
          d,
          Array.from({ length: 16 }, (_, i) => offset(d, i - 1)),
        );
      let end = '';
      for (const day of days.get(d)!) {
        const cfg = day === yesterday ? prior : relevant;
        if (!cfg?.enabled) continue;
        for (const slot of select(cfg, t, day).slots) {
          if (day + slot.from < end)
            throw new ConflictException(
              'Overlapping shifts for ' +
                t.name +
                ' on ' +
                day +
                '. Check the previous night and split periods.',
            );
          end = (slot.to < slot.from ? offset(day, 1) : day) + slot.to;
        }
      }
    }
  }
}
type Manual = { startsAt: Date; endsAt: Date; role: string; outletId: string | null };
export function schedule(
  editions: Edition[],
  t: Target,
  today: string,
  zone: string,
  manual: Manual[],
  now: Date,
) {
  const local = (d: Date) => Temporal.Instant.fromEpochMilliseconds(+d).toZonedDateTimeISO(zone);
  const stamp = (d: Date) => local(d).toPlainTime().toString({ smallestUnit: 'minute' });
  const iso = (d: Date) => local(d).toPlainDate().toString();
  const windows = manual.map((m) => ({
    day: iso(m.startsAt),
    from: stamp(m.startsAt),
    to: stamp(m.endsAt),
    name: m.role.replaceAll('_', ' '),
    source: 'Manager roster',
    start: +m.startsAt,
    end: +m.endsAt,
    revision: 0,
  }));
  const periods = windows.filter(
    (_, i) => !manual[i]!.outletId || manual[i]!.outletId === t.outlet,
  );
  const off: string[] = [];
  const ambiguous: string[] = [];
  for (let i = -2; i <= 7; i++) {
    const day = offset(today, i),
      v = editions.find((x) => x.effective <= day);
    if (!v?.settings.enabled) continue;
    try {
      const { source, slots } = select(v.settings, t, day);
      if (!slots.length && !windows.some((w) => w.day === day)) off.push(day);
      for (const s of slots) {
        const time = (date: string, hm: string) =>
          Temporal.PlainDateTime.from(date + 'T' + hm).toZonedDateTime(zone, {
            disambiguation: 'reject',
          }).epochMilliseconds;
        const start = time(day, s.from),
          end = time(s.to < s.from ? offset(day, 1) : day, s.to);
        if (windows.some((w) => w.day === day || (w.start < end && w.end > start))) continue;
        periods.push({
          name: s.name,
          day,
          from: s.from,
          to: s.to,
          source,
          start,
          end,
          revision: v.revision,
        });
      }
    } catch (e) {
      if (!(e instanceof RangeError || e instanceof ConflictException)) throw e;
      ambiguous.push(day);
    }
  }
  periods.sort((a, b) => a.start - b.start);
  const current = periods.filter((w) => w.start <= +now && +now < w.end);
  if (current.length > 1) ambiguous.push(today);
  return {
    periods,
    off,
    ambiguous,
    current: current.length === 1 ? current[0] : null,
    previous: periods.filter((w) => w.end <= +now).at(-1) ?? null,
  };
}
