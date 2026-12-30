import { z } from 'zod';
import { amount, days, dayOffset, type Control } from './model.js';

const money = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,2})?$/)
  .refine((v) => amount(v) <= 2147483647);
const limit = z.number().int().min(0).max(10000);
const category = z.enum([
  'Standard',
  'Weekend',
  'Seasonal',
  'Promotional',
  'Corporate',
  'Negotiated',
]);
const band = z
  .strictObject({
    name: z.string().trim().min(1).max(60),
    category,
    start: z.iso.date(),
    end: z.iso.date(),
    priority: z.number().int().min(0).max(9999),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    nightly: money,
    minStay: z.number().int().min(1).max(365),
    included: z.number().int().min(1).max(100),
    extra: money,
    terms: z.string().trim().min(1).max(300),
  })
  .refine(
    (b) =>
      b.start <= b.end && b.start >= '1900-01-01' && b.end < '2200-01-01' && amount(b.nightly) > 0,
    'Check nightly price and date range',
  );
export const tariff = z
  .strictObject({
    floor: money,
    reasons: z
      .string()
      .trim()
      .max(300)
      .regex(/^(?:[A-Z0-9_-]{1,20}(?:,[A-Z0-9_-]{1,20})*)?$/)
      .default(''),
    maxDiscount: limit,
    tax: limit,
    inclusive: z.boolean(),
    fee: money,
    bands: z.array(band).min(1).max(60),
  })
  .refine(
    (t) =>
      new Set(t.bands.map((b) => b.priority)).size === t.bands.length &&
      t.bands.every((b) => amount(b.nightly) >= amount(t.floor)),
    'Use distinct priorities and respect the minimum price.',
  );
export type Tariff = z.infer<typeof tariff>;
export type Line = {
  date: string;
  name: string;
  category: string;
  terms: string;
  base: number;
  supplement: number;
  discount: number;
  fee: number;
  tax: number;
  total: number;
};
export type Price = {
  managed: boolean;
  revision: number;
  plan: string;
  total: number;
  inclusive: boolean;
  taxBps: number;
  lines: Line[];
  requiresApproval: boolean;
  approval?: string;
};
export function calculate(
  plan: Control,
  start: string,
  end: string,
  guests: number,
  discount = 0,
): Price | undefined {
  const n = days(start, end);
  if (
    n < 1 ||
    n > 365 ||
    !Number.isInteger(guests) ||
    guests < 1 ||
    guests > 100 ||
    !Number.isInteger(discount) ||
    discount < 0 ||
    discount > 10000
  )
    return;
  const t: Tariff | undefined = plan.data.tariff ? JSON.parse(plan.data.tariff) : undefined;
  const bands = t?.bands.slice().sort((a, b) => b.priority - a.priority);
  const taxBps = t?.tax ?? 0,
    inclusive = t?.inclusive ?? false,
    fee = t ? amount(t.fee) : 0;
  const lines: Line[] = [];
  let total = 0,
    requiresApproval = false;
  for (let i = 0; i < n; i++) {
    const date = dayOffset(start, i);
    const weekday = new Date(date).getUTCDay();
    const b = bands?.find(
      (x) => x.start <= date && x.end >= date && x.weekdays.includes(weekday) && n >= x.minStay,
    );
    if (t ? !b : date < plan.data.start || date > plan.data.end) return;
    if (b && ['Corporate', 'Negotiated'].includes(b.category)) requiresApproval = true;
    const base = amount(b?.nightly ?? plan.data.nightly);
    const supplement = b ? Math.max(0, guests - b.included) * amount(b.extra) : 0;
    const gross = base + supplement;
    if (gross > 2147483647) return;
    // Whole kobo, half up per service night. Fixed fees sit outside the tax base.
    const saving = Math.round((gross * discount) / 10000);
    const net = gross - saving;
    if (net <= 0 || net < (t ? amount(t.floor) : 0)) return;
    const tax = Math.round((net * taxBps) / (inclusive ? 10000 + taxBps : 10000));
    const due = net + fee + (inclusive ? 0 : tax);
    total += due;
    if (total > 2147483647) return;
    lines.push({
      date,
      name: b?.name ?? plan.code,
      category: b?.category ?? 'Standard',
      terms: b?.terms ?? '',
      base,
      supplement,
      discount: saving,
      fee,
      tax,
      total: due,
    });
  }
  return {
    managed: !!t,
    revision: plan.revision,
    plan: plan.code,
    total,
    inclusive,
    taxBps,
    lines,
    requiresApproval,
  };
}
