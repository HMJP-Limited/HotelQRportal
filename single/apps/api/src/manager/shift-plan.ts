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
    template: key.optional(),
    staff: z
      .array(z.object({ user: id, period: reportPeriod, template: key.optional() }).strict())
      .max(500),
  })
  .strict();
type Reporting = z.infer<typeof reportingSchema>;

export const defaultShiftStart = '2026-12-23';

export function defaultDailyReporting(property: string): Reporting | undefined {
  return property === process.env.STAFF_DAILY_REPORT_PROPERTY
    ? {
        baseline: periodFor(systemTemplates.find((s) => s.id === 'extended-27')!),
        template: 'extended-27',
        staff: [],
      }
    : undefined;
}

export async function dailyReporting(
  db: Pick<import('@prisma/client').Prisma.TransactionClient, '$queryRaw'>,
  property: string,
  user: string,
  day: string,
) {
  const [row] = await db.$queryRaw<{ settings: Plan; effective: string }[]>`
    SELECT settings,effective::text FROM shift_plans
    WHERE property_id=${property} AND effective<=${day}::date ORDER BY revision DESC LIMIT 1`;
  const settings = row?.settings.reporting ?? defaultDailyReporting(property);
  if (!settings) return undefined;
  const staff = settings.staff.find((r) => r.user === user);
  const chosen = staff ? staff.template : settings.template;
  const template =
    chosen &&
    (row?.settings.templates.find((t) => t.id === chosen) ??
      systemTemplates.find((t) => t.id === chosen));
  const period = template ? periodFor(template) : (staff?.period ?? settings.baseline);
  return {
    ...period,
    anchor: settings.template
      ? row?.settings.reporting
        ? row.effective
        : defaultShiftStart
      : undefined,
  };
}

export function repeatDays(period: { from: string; to: string; endDays: number }) {
  return Math.ceil((minutes(period.to) - minutes(period.from) + period.endDays * 1440) / 1440);
}

export function startsOn(day: string, anchor: string, period: ReturnType<typeof periodFor>) {
  return (dayNo(day) - dayNo(anchor)) % repeatDays(period) === 0;
}

export const planSchema = z
  .object({
    enabled: z.boolean(),
    reporting: reportingSchema.optional(),
    templates: z
      .array(
        z
          .object({
            id: key,
            name: z.string().trim().min(1).max(48),
            from: hm,
            to: hm,
            endDays: z.int().min(0).max(3).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(60),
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
type Template = Plan['templates'][number];
export const systemTemplates: readonly Template[] = [
  { id: 'morning', name: 'Morning', from: '06:00', to: '14:00', endDays: 0 },
  { id: 'day-8', name: 'Standard day', from: '08:00', to: '16:00', endDays: 0 },
  { id: 'afternoon', name: 'Afternoon', from: '14:00', to: '22:00', endDays: 0 },
  { id: 'night', name: 'Night', from: '22:00', to: '06:00', endDays: 1 },
  { id: 'day', name: 'Day', from: '07:00', to: '19:00', endDays: 0 },
  { id: 'overnight', name: 'Overnight', from: '19:00', to: '07:00', endDays: 1 },
  { id: 'full-24', name: '24-hour duty', from: '08:00', to: '08:00', endDays: 1 },
  { id: 'extended-27', name: '27-hour extended duty', from: '08:00', to: '11:00', endDays: 1 },
  { id: 'full-48', name: '48-hour duty', from: '08:00', to: '08:00', endDays: 2 },
  { id: 'extended-51', name: '51-hour extended duty', from: '08:00', to: '11:00', endDays: 2 },
  { id: 'full-72', name: '72-hour duty', from: '08:00', to: '08:00', endDays: 3 },
];
export function periodFor(t: Pick<Template, 'from' | 'to' | 'endDays'>) {
  return { from: t.from, to: t.to, endDays: t.endDays ?? Number(t.to < t.from) };
}
const samePeriod = (a: ReturnType<typeof periodFor>, b: ReturnType<typeof periodFor>) =>
  a.from === b.from && a.to === b.to && a.endDays === b.endDays;

export const initial: Plan = {
  enabled: false,
  baseline: 'day',
  rules: [],
  templates: [...systemTemplates],
};

export function editablePlan(plan: Plan) {
  const replacements = new Map<string, string>();
  const custom = plan.templates.flatMap((template) => {
    const builtIn = systemTemplates.find((s) => s.id === template.id);
    if (!builtIn) return [template];
    if (builtIn.name === template.name && samePeriod(periodFor(builtIn), periodFor(template)))
      return [];
    const id = 'custom-' + template.id;
    replacements.set(template.id, id);
    const name = builtIn.name === template.name ? template.name + ' (custom)' : template.name;
    return [{ ...template, id, name }];
  });
  const resolve = (value: string) => replacements.get(value) ?? value;
  return {
    ...plan,
    baseline: resolve(plan.baseline),
    rules: plan.rules.map((rule) => ({ ...rule, slots: rule.slots.map(resolve) })),
    templates: [...systemTemplates, ...custom],
  };
}

export function protectTemplates(plan: Plan) {
  for (const system of systemTemplates) {
    const template = plan.templates.find((s) => s.id === system.id);
    if (
      !template ||
      template.name !== system.name ||
      !samePeriod(periodFor(template), periodFor(system))
    )
      reject('System shift templates cannot be edited or removed.');
  }
}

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
function select(p: Plan, t: Target, day: string, anchor: string, explicit = false) {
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
  const reporting = p.reporting?.template && p.reporting.staff.find((row) => row.user === t.user);
  if (reporting && !best?.person) {
    const template = p.templates.find((entry) => entry.id === reporting.template);
    const slot = {
      id: 'individual-reporting',
      name: template?.name ?? 'Individual shift',
      ...(template ? periodFor(template) : reporting.period),
    };
    return {
      source: 'Staff override',
      slots: explicit || startsOn(day, anchor, slot) ? [slot] : [],
    };
  }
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
      .filter((slot) => explicit || startsOn(day, best?.from ?? anchor, periodFor(slot)))
      .sort((a, b) => a.from.localeCompare(b.from)),
  };
}
export function dutyWindows(edition: Edition, target: Target, day: string, zone: string) {
  return select(edition.settings, target, day, edition.effective, true).slots.map((slot) => ({
    name: slot.name,
    ...dutyWindow(day, periodFor(slot), zone),
  }));
}

export function localShiftTime(dateTime: string, zone: string) {
  try {
    return new Date(
      Temporal.PlainDateTime.from(dateTime).toZonedDateTime(zone, {
        disambiguation: 'reject',
      }).epochMilliseconds,
    );
  } catch {
    throw new BadRequestException('Choose a valid time in the hotel time zone.');
  }
}

export function dutyWindow(day: string, period: ReturnType<typeof periodFor>, zone: string) {
  return {
    startsAt: localShiftTime(day + 'T' + period.from, zone),
    endsAt: localShiftTime(offset(day, period.endDays) + 'T' + period.to, zone),
  };
}

export function validatePlan(
  p: Plan,
  targets: Target[],
  effective: string,
  prior?: Plan,
  preview = false,
  priorAnchor = offset(effective, -1),
) {
  if (p.reporting) {
    const ids = new Set(p.reporting.staff.map(({ user }) => user));
    if (ids.size !== p.reporting.staff.length)
      reject('Use one Daily Summary override per employee.');
    for (const row of [
      { template: p.reporting.template, period: p.reporting.baseline },
      ...p.reporting.staff,
    ]) {
      if (!row.template) continue;
      const template = p.templates.find((t) => t.id === row.template);
      if (!template || !samePeriod(periodFor(template), row.period))
        reject('Choose an available reporting template with matching times.');
    }
  }
  const ids = new Set(p.templates.map((x) => x.id));
  if (
    ids.size !== p.templates.length ||
    new Set(p.templates.map((x) => x.name.toLowerCase())).size !== ids.size ||
    !ids.has(p.baseline)
  )
    reject('Use unique template names and select a hotel default.');
  for (const s of p.templates)
    if (!reportPeriod.safeParse(periodFor(s)).success)
      reject('Each shift must be between 15 minutes and 72 hours.');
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
          Array.from({ length: 18 }, (_, i) => offset(d, i - 3)),
        );
      let end = '';
      for (const day of days.get(d)!) {
        const cfg = day < effective ? prior : relevant;
        if (!cfg?.enabled) continue;
        for (const slot of select(cfg, t, day, cfg === prior ? priorAnchor : effective).slots) {
          if (day + slot.from < end)
            throw new ConflictException(
              'Overlapping shifts for ' +
                t.name +
                ' on ' +
                day +
                '. Check the previous night and split periods.',
            );
          end = offset(day, periodFor(slot).endDays) + slot.to;
        }
      }
    }
  }
}
type Manual = {
  id?: string;
  startsAt: Date;
  endsAt: Date;
  role: string;
  outletId: string | null;
  origin?: string;
};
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
    ...(m.id && { shiftId: m.id }),
    day: iso(m.startsAt),
    from: stamp(m.startsAt),
    to: stamp(m.endsAt),
    endDays: dayNo(iso(m.endsAt)) - dayNo(iso(m.startsAt)),
    name: m.role.replaceAll('_', ' '),
    source:
      m.origin === 'correction'
        ? 'Recorded by manager'
        : m.origin === 'staff_login'
          ? 'Staff check-in'
          : 'Manager roster',
    start: +m.startsAt,
    end: +m.endsAt,
    revision: 0,
  }));
  const periods = windows.filter(
    (_, i) => !manual[i]!.outletId || manual[i]!.outletId === t.outlet,
  );
  const off: string[] = [];
  const ambiguous: string[] = [];
  for (let i = -3; i <= 7; i++) {
    const day = offset(today, i),
      v = editions.find((x) => x.effective <= day);
    if (!v?.settings.enabled) continue;
    try {
      const { source, slots } = select(v.settings, t, day, v.effective);
      if (!slots.length && !windows.some((w) => w.day === day)) off.push(day);
      for (const s of slots) {
        const time = (date: string, hm: string) =>
          Temporal.PlainDateTime.from(date + 'T' + hm).toZonedDateTime(zone, {
            disambiguation: 'reject',
          }).epochMilliseconds;
        const endDays = periodFor(s).endDays;
        const start = time(day, s.from),
          end = time(offset(day, endDays), s.to);
        if (windows.some((w) => w.day === day || (w.start < end && w.end > start))) continue;
        periods.push({
          name: s.name,
          day,
          from: s.from,
          to: s.to,
          endDays,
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
    off: off.filter(
      (day) => !periods.some((period) => period.day < day && iso(new Date(period.end - 1)) >= day),
    ),
    ambiguous,
    current: current.length === 1 ? current[0] : null,
    previous: periods.filter((w) => w.end <= +now).at(-1) ?? null,
  };
}
