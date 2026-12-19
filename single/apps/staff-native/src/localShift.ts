export function localTime(instant: string | number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const [y, m, d, h, n] = ['year', 'month', 'day', 'hour', 'minute'].map(
    (k) => parts.find((p) => p.type === k)!.value,
  );
  return y + '-' + m + '-' + d + ' ' + h + ':' + n;
}
export function shiftTime(value: string, zone: string) {
  if (!zone || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value))
    throw Error('Use hotel time · YYYY-MM-DD HH:mm');
  const utc = Date.parse(value.replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(utc)) throw Error('Check date and time');
  // Try offsets on both sides of any daylight transition. Reject gaps and ambiguous times.
  const candidates = new Set<number>();
  for (const t of [utc - 86400000, utc + 86400000]) {
    const candidate = utc + t - Date.parse(localTime(t, zone).replace(' ', 'T') + ':00Z');
    if (localTime(candidate, zone) === value) candidates.add(candidate);
  }
  if (candidates.size !== 1) throw Error('Choose an unambiguous date and time in ' + zone);
  return new Date([...candidates][0]!).toISOString();
}
export const addDays = (local: string, n: number) =>
  new Date(Date.parse(local.slice(0, 10) + 'T00:00Z') + n * 86400000).toISOString().slice(0, 10) +
  local.slice(10);
