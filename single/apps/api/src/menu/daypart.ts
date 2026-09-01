import { DaypartSchema, DaypartWindowSchema } from '@hotelqr/contracts';
import type { Daypart, DaypartWindow } from '@hotelqr/contracts';

const weekdayIndex: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseDaypartConfig(value: unknown): DaypartWindow[] {
  const parsed = DaypartWindowSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function parseItemDayparts(value: unknown): Daypart[] {
  const parsed = DaypartSchema.array().safeParse(value);
  return parsed.success && parsed.data.length > 0 ? [...new Set(parsed.data)] : ['all_day'];
}

export function resolveActiveDaypart(config: unknown, timeZone: string, now = new Date()): Daypart {
  return resolveActiveDaypartWindow(config, timeZone, now)?.daypart ?? 'all_day';
}

export function resolveOutletDaypart(
  outlet: {
    daypartConfig: unknown;
    daypartOverride?: string | null;
    daypartOverrideUntil?: Date | null;
  },
  timeZone: string,
  now = new Date(),
): Daypart {
  return resolveOutletDaypartWindow(outlet, timeZone, now)?.daypart ?? 'all_day';
}

export function resolveOutletDaypartWindow(
  outlet: {
    daypartConfig: unknown;
    daypartOverride?: string | null;
    daypartOverrideUntil?: Date | null;
  },
  timeZone: string,
  now = new Date(),
): DaypartWindow | null {
  const override = DaypartSchema.safeParse(outlet.daypartOverride);
  if (override.success && outlet.daypartOverrideUntil && outlet.daypartOverrideUntil > now) {
    const configured = parseDaypartConfig(outlet.daypartConfig).find(
      (window) => window.daypart === override.data,
    );
    return configured ?? { daypart: override.data, start: '00:00', end: '00:00' };
  }
  return resolveActiveDaypartWindow(outlet.daypartConfig, timeZone, now);
}

export function resolveActiveDaypartWindow(
  config: unknown,
  timeZone: string,
  now = new Date(),
): DaypartWindow | null {
  const windows = parseDaypartConfig(config);
  if (windows.length === 0) return null;

  const local = localClock(now, timeZone);
  return windows.find((window) => containsLocalTime(window, local.day, local.minutes)) ?? null;
}

export function availableDayparts(config: unknown): Daypart[] {
  const configured = parseDaypartConfig(config).map((window) => window.daypart);
  return configured.length > 0 ? [...new Set(configured)] : ['all_day'];
}

function containsLocalTime(window: DaypartWindow, currentDay: number, currentMinutes: number) {
  const start = minutes(window.start);
  const end = minutes(window.end);
  const wrapsMidnight = start >= end;

  let scheduleDay = currentDay;
  let withinTime: boolean;
  if (!wrapsMidnight) {
    withinTime = currentMinutes >= start && currentMinutes < end;
  } else {
    withinTime = currentMinutes >= start || currentMinutes < end;
    if (currentMinutes < end) scheduleDay = (currentDay + 6) % 7;
  }

  return withinTime && (!window.days || window.days.includes(scheduleDay));
}

function localClock(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value;
  const day = weekdayIndex[part('weekday') ?? ''] ?? 0;
  const hour = Number(part('hour') ?? 0);
  const minute = Number(part('minute') ?? 0);
  return { day, minutes: hour * 60 + minute };
}

function minutes(value: string) {
  const [hours = '0', mins = '0'] = value.split(':');
  return Number(hours) * 60 + Number(mins);
}
