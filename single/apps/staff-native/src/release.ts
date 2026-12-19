import { StaffAuthThemeSchema } from '../../../packages/contracts/src/schemas/staff-auth-theme';
export function verifiedStatus(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.enabled === 'boolean' &&
    typeof r.badgeEnabled === 'boolean' &&
    typeof r.passkeyEnabled === 'boolean' &&
    typeof r.hotelName === 'string' &&
    r.hotelName.trim().length > 0 &&
    r.hotelName.length <= 120 &&
    (r.issuer === null || typeof r.issuer === 'string') &&
    StaffAuthThemeSchema.safeParse(r.theme).success
  );
}

export function scanProduct<T extends { sku?: string | null }>(
  query: string,
  products: T[],
  visible: T[],
) {
  const code = query.trim().toLowerCase();
  if (!code) return;
  const matches = products.filter((p) => p.sku?.trim().toLowerCase() === code);
  if (matches.length > 0) return matches.length === 1 ? matches[0] : undefined;
  return visible.length === 1 ? visible[0] : undefined;
}
export function volumePercent(input: string | null) {
  const num = Number(input);
  return Number.isInteger(num) && num >= 5 && num <= 100 ? num : 100;
}
export function cashButtons(value: string) {
  const values = value.split(',').map((v) => Number(v.trim()));
  if (
    values.length < 1 ||
    values.length > 6 ||
    new Set(values).size !== values.length ||
    values.some((n) => !Number.isInteger(n) || n < 1 || n > 1000000)
  )
    throw Error('Enter one to six different whole amounts, separated by commas.');
  return values;
}
export function queueAge(created: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - created) / 60000));
  return minutes >= 60
    ? Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min'
    : minutes + ' min';
}

export function reminderPriority(
  entry: { time: number; type: string },
  now: number,
  interval: number,
) {
  // Bound the boost so old orders cannot be starved by newer payment alerts.
  return (
    now -
    entry.time +
    (entry.type === 'payment' ? interval : entry.type === 'ready' ? interval / 2 : 0)
  );
}

export function recoveryHint(problem: string) {
  if (/shift|business day|till/i.test(problem))
    return 'Check the original shift with a supervisor before retrying.';
  if (/stock|quantity|sold out|availability/i.test(problem))
    return 'Check stock and confirm substitutions with the guest.';
  if (/price|amount|total|rate/i.test(problem))
    return 'Review current prices and confirm the revised total with the guest.';
  return 'Look up the original reference before retrying. Do not collect another payment.';
}
