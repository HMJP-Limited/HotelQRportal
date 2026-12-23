type Value = Date | string | number;
export type ReportShift = { from: Value; to: Value };

export function reportDay(at: Value, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(at));
  return ['year', 'month', 'day']
    .map((part) => parts.find(({ type }) => type === part)?.value)
    .join('-');
}

export function reportTime(at: Value, zone: string) {
  const value = new Date(at);
  return (
    value.toLocaleDateString('en-GB', {
      timeZone: zone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }) +
    ' ' +
    value.toLocaleTimeString('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
  );
}

export function reportPrintDates({
  zone,
  day,
  through = day,
  printedAt = new Date(),
  shifts = [],
}: {
  zone: string;
  day: string;
  through?: string;
  printedAt?: Value;
  shifts?: ReportShift[];
}): [string, string][] {
  const calendarDate = (day: string) =>
    new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  return [
    ['Date Printed', reportTime(printedAt, zone)],
    ['Report Date', calendarDate(day) + (through === day ? '' : ' – ' + calendarDate(through))],
    [
      'Shift',
      shifts.length
        ? shifts
            .map(({ from, to }) => reportTime(from, zone) + ' – ' + reportTime(to, zone))
            .join('; ')
        : 'All shifts',
    ],
  ];
}
