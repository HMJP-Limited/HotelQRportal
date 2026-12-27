import { Temporal } from '@js-temporal/polyfill';

type Day = { day: string; salesMinor: number; orders: number };
export function series(from: string, to: string, data: Day[]) {
  const map = new Map(data.map((day) => [day.day, day]));
  const out: Day[] = [];
  for (let d = Temporal.PlainDate.from(from); d.toString() <= to; d = d.add({ days: 1 })) {
    const day = d.toString();
    out.push(map.get(day) ?? { day, salesMinor: 0, orders: 0 });
  }
  return out;
}
export function project(history: Day[], to: string) {
  const start = Temporal.PlainDate.from(to);
  const map = new Map(history.map((d) => [d.day, d.salesMinor]));
  // Compare eight matching weekdays and the corresponding week last year.
  return Array.from({ length: 7 }, (_, i) => {
    const day = start.add({ days: i + 1 });
    const dates = [1, 2, 3, 4, 5, 6, 7, 8, 52].map((n) => day.subtract({ weeks: n }).toString());
    const samples = dates.flatMap((d, j) =>
      map.has(d) ? [{ value: map.get(d)!, weight: j === 8 ? 2 : 8 - j }] : [],
    );
    const support = samples.length;
    return {
      day: day.toString(),
      samples: support,
      observedLowMinor: support < 3 ? null : Math.min(...samples.map((s) => s.value)),
      observedHighMinor: support < 3 ? null : Math.max(...samples.map((s) => s.value)),
      historyCoverage: support < 3 ? 'Insufficient' : support < 6 ? 'Limited' : 'Established',
      estimateMinor:
        support < 3
          ? null
          : Math.round(
              samples.reduce((s, v) => s + v.weight * v.value, 0) /
                samples.reduce((s, v) => s + v.weight, 0),
            ),
    };
  });
}
export type AuditRow = {
  createdAt: Date;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  action: string;
};
export function safeChanges({ before, after, ...event }: AuditRow) {
  const fields = [
    'status',
    'quantity',
    'priceMinor',
    'amountMinor',
    'totalMinor',
    'serviceChargeMinor',
    'taxMinor',
    'paymentMethod',
    'revision',
    'role',
    'enabled',
    'units',
    'waived',
  ];
  const selected = (v: AuditRow['before']) =>
    Object.fromEntries(
      fields
        .filter((f) => ['string', 'boolean', 'number'].includes(typeof v?.[f]))
        .map((f) => [f, v?.[f]]),
    );
  return { ...event, before: selected(before), after: selected(after) };
}
