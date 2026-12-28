import { Temporal } from '@js-temporal/polyfill';
import { BadRequestException } from '@nestjs/common';
import type { ReportScheduleInput } from '@hotelqr/contracts';
export type CalendarInput = Pick<
  ReportScheduleInput,
  | 'frequency'
  | 'timeZone'
  | 'localTime'
  | 'weekStart'
  | 'fiscalStartMonth'
  | 'deliveryDay'
  | 'graceHours'
>;
export type ClockBounds = { fromTime?: string; untilTime?: string };
export function dateWindow(from: string, to: string, timeZone: string, times: ClockBounds = {}) {
  try {
    const first = Temporal.PlainDate.from(from),
      last = Temporal.PlainDate.from(to);
    const days = first.until(last).days;
    if (days < 0 || days > 369) throw Error('Range');
    const clock = (day: Temporal.PlainDate, time: string) =>
      day
        .toPlainDateTime(Temporal.PlainTime.from(time))
        .toZonedDateTime(timeZone, { disambiguation: 'reject' });
    const start = times.fromTime
      ? clock(first, times.fromTime)
      : first.toZonedDateTime({ timeZone, plainTime: '00:00' });
    const end = times.untilTime
      ? clock(last, times.untilTime)
      : last.add({ days: 1 }).toZonedDateTime({ timeZone, plainTime: '00:00' });
    if (end.epochMilliseconds <= start.epochMilliseconds) throw Error('Range');
    return {
      start: new Date(start.epochMilliseconds),
      end: new Date(end.epochMilliseconds),
      from: first.toString(),
      to: last.toString(),
    };
  } catch {
    throw new BadRequestException(
      'Choose valid hotel times in ascending order within 370 calendar days',
    );
  }
}
export function localToday(timeZone: string, now = new Date()) {
  try {
    return Temporal.Instant.fromEpochMilliseconds(now.getTime())
      .toZonedDateTimeISO(timeZone)
      .toPlainDate()
      .toString();
  } catch {
    throw new BadRequestException('Invalid IANA timezone');
  }
}
function scheduledDate(day: Temporal.PlainDate, input: CalendarInput) {
  const { frequency, weekStart, fiscalStartMonth, deliveryDay } = input;
  if (frequency === 'daily') return true;
  if (frequency === 'weekly') return day.dayOfWeek === weekStart;
  if (day.day !== deliveryDay) return false;
  const distance = (day.month - fiscalStartMonth + 12) % 12;
  return (
    frequency === 'monthly' ||
    (frequency === 'quarterly' && distance % 3 === 0) ||
    (frequency === 'semiannual' && distance % 6 === 0) ||
    (frequency === 'annual' && distance === 0)
  );
}
export function occurrenceOn(day: Temporal.PlainDate, input: CalendarInput) {
  let boundary = day,
    previous: Temporal.PlainDate;
  if (input.frequency === 'daily') previous = boundary.subtract({ days: 1 });
  else if (input.frequency === 'weekly') previous = boundary.subtract({ days: 7 });
  else {
    boundary = day.with({ day: 1 });
    previous = boundary.subtract({
      months:
        input.frequency === 'monthly'
          ? 1
          : input.frequency === 'quarterly'
            ? 3
            : input.frequency === 'semiannual'
              ? 6
              : 12,
    });
  }
  const localTime = Temporal.PlainTime.from(input.localTime);
  const due = day
    .toZonedDateTime({ timeZone: input.timeZone, plainTime: localTime })
    .add({ hours: input.graceHours });
  const window = dateWindow(
    previous.toString(),
    boundary.subtract({ days: 1 }).toString(),
    input.timeZone,
  );
  return {
    runAt: new Date(due.epochMilliseconds).toISOString(),
    from: window.from,
    to: window.to,
    start: window.start.toISOString(),
    endExclusive: window.end.toISOString(),
  };
}
export function nextOccurrences(input: CalendarInput, after = new Date(), count = 3) {
  try {
    let day = Temporal.PlainDate.from(localToday(input.timeZone, after)).subtract({ days: 8 });
    const occurrences: ReturnType<typeof occurrenceOn>[] = [];
    for (let i = 0; i < 1200 && occurrences.length < count; i++, day = day.add({ days: 1 })) {
      if (!scheduledDate(day, input)) continue;
      const occurrence = occurrenceOn(day, input);
      if (Date.parse(occurrence.runAt) > after.getTime()) occurrences.push(occurrence);
    }
    if (occurrences.length !== count) throw Error('Schedule cannot be resolved');
    return occurrences;
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException('The report schedule is invalid');
  }
}
/** Bound downtime catch-up and preserve the most recent three completed periods. */
export function dueOccurrences(input: CalendarInput, due: Date, now: Date) {
  const retained: ReturnType<typeof occurrenceOn>[] = [];
  let next = nextOccurrences(input, new Date(due.getTime() - 1), 1)[0]!,
    omitted = 0;
  for (let i = 0; i < 4000 && Date.parse(next.runAt) <= now.getTime(); i++) {
    retained.push(next);
    if (retained.length > 3) {
      retained.shift();
      omitted++;
    }
    next = nextOccurrences(input, new Date(Date.parse(next.runAt) + 1), 1)[0]!;
  }
  if (Date.parse(next.runAt) <= now.getTime())
    throw new BadRequestException('Schedule backlog exceeds recovery limit');
  return { occurrences: retained, nextRunAt: new Date(next.runAt), omitted };
}
