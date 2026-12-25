import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,60}$/)
  .refine((k) => !(k in Object.prototype));
const money = z.int().min(0).max(2147483647);
const label = z.string().trim().min(1).max(90);
const codes = z.array(id).max(300).default([]);
const rate = z.int().min(0).max(10000);
const condition = z
  .object({
    field: z.enum([
      'channel',
      'surface',
      'outlet',
      'method',
      'category',
      'item',
      'weekday',
      'customer',
      'discount',
      'type',
      'hour',
    ]),
    values: z.array(label).min(1).max(300),
  })
  .strict();
const window = { from: z.iso.datetime().optional(), until: z.iso.datetime().optional() };
const limit = { cap: money.default(0), period: z.enum(['day', 'week', 'month']).default('month') };
const member = z
  .object({
    id,
    name: label,
    kind: z.enum(['department', 'reserve', 'partner', 'service']),
    bank: z
      .string()
      .regex(/^ACCT_[a-zA-Z0-9]+$/)
      .optional(),
    status: z.enum(['active', 'suspended', 'archived']).default('active'),
    outlets: codes,
    ...window,
    ...limit,
  })
  .strict();
const step = z
  .object({
    id,
    name: label,
    to: id,
    enabled: z.boolean().default(true),
    kind: z.enum(['fixed', 'percentage', 'remaining', 'excess', 'tiers', 'graduated', 'remainder']),
    value: money.default(0),
    above: money.default(0),
    through: money.default(0),
    min: money.default(0),
    max: money.default(0),
    tiers: z
      .array(z.object({ above: money, value: money }))
      .max(30)
      .default([]),
    conditions: z.array(condition).max(20).default([]),
    match: z.enum(['all', 'any']).default('all'),
    stop: z.boolean().default(false),
    ...window,
    ...limit,
  })
  .strict();
const profile = z
  .object({
    id,
    name: label,
    route: z.enum(['hybrid', 'central', 'native', 'ledger']),
    remainder: id.default('hotel'),
    pool: z.enum(['central', 'dedicated']).default('central'),
    fee: z.enum(['hotel', 'proportional', 'shared', 'recipient']).default('hotel'),
    bearer: id.optional(),
    exclude: z.array(z.enum(['tax', 'tip', 'service', 'delivery', 'fee'])).default(['tax', 'tip']),
    beforeDiscount: z.boolean().default(false),
    rules: z.array(step).max(100),
  })
  .strict();
export const schema = z
  .object({
    enabled: z.boolean().default(false),
    members: z.array(member).max(300).default([]),
    profiles: z.array(profile).max(100).default([]),
    mappings: z
      .array(z.object({ outlet: z.string().uuid().or(z.literal('*')), profile: id }))
      .max(300)
      .default([]),
    pools: z
      .array(
        z.object({ account: z.uuid(), profile: id, code: z.string().regex(/^SPL_[A-Za-z0-9]+$/) }),
      )
      .max(500)
      .default([]),
    approvers: codes,
    operators: codes,
  })
  .strict();
export type Policy = z.infer<typeof schema>;
export type Profile = Policy['profiles'][number];
export const sample = z
  .object({
    amount: money.min(1),
    outlet: z.uuid(),
    channel: z.enum(['pool', 'instant', 'ussd', 'terminal', 'hosted', 'manual']),
    surface: z.enum(['guest', 'desktop', 'mobile', 'staff']).default('guest'),
    method: label.default('transfer'),
    type: label.default('pickup'),
    customer: label.default('unknown'),
    category: codes,
    item: codes,
    tax: money.default(0),
    service: money.default(0),
    delivery: money.default(0),
    tip: money.default(0),
    discount: money.default(0),
    fee: money.default(0),
    date: z.iso.datetime().optional(),
  })
  .strict();
export type Sample = z.infer<typeof sample>;
export function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new BadRequestException(message);
}
function unique(items: string[]) {
  requireValid(
    new Set(items).size === items.length,
    'Duplicate ID, bank, account or outlet mapping',
  );
}
function validWindow(v: Window) {
  requireValid(
    !v.from || !v.until || Date.parse(v.from) < Date.parse(v.until),
    'End must follow start',
  );
}
type Window = { from?: string; until?: string };
export function validate(c: Policy) {
  unique(['hotel', ...c.members.map((m) => m.id)]);
  unique(c.members.flatMap((m) => (m.bank ? [m.bank] : [])));
  unique(c.profiles.map((p) => p.id));
  unique(c.mappings.map((m) => m.outlet));
  unique(c.pools.map((a) => a.account));
  const exists = (x?: string) => x === 'hotel' || c.members.some((m) => m.id === x);
  c.members.forEach(validWindow);
  requireValid(!c.enabled || c.mappings.length, 'Choose at least one outlet');
  for (const m of c.mappings)
    requireValid(
      c.profiles.some((p) => p.id === m.profile),
      'Missing mapped profile',
    );
  for (const a of c.pools)
    requireValid(
      c.profiles.some((p) => p.id === a.profile && p.pool === 'dedicated'),
      'Choose a dedicated profile',
    );
  for (const p of c.profiles) {
    unique(p.rules.map((r) => r.id));
    requireValid(
      !c.pools.some((a) => a.profile === p.id) || p.pool === 'dedicated',
      'Unlink accounts before changing pool mode.',
    );
    const sum = p.rules
      .filter(
        (r) =>
          r.enabled &&
          r.kind === 'percentage' &&
          !r.above &&
          !r.through &&
          !r.conditions.length &&
          !r.from &&
          !r.until &&
          !r.stop &&
          !r.max &&
          !r.cap,
      )
      .reduce((n, r) => n + r.value, 0);
    requireValid(sum <= 10000, 'Unconditional percentages exceed 100%.');
    requireValid(
      exists(p.remainder) && (p.fee !== 'recipient' || exists(p.bearer)),
      'Unknown remainder or fee recipient',
    );
    for (const r of p.rules) {
      validWindow(r);
      requireValid(
        exists(r.to) && (!r.max || r.min <= r.max) && (!r.through || r.above < r.through),
        'Check beneficiary and thresholds',
      );
      if (['percentage', 'remaining', 'excess'].includes(r.kind))
        requireValid(rate.safeParse(r.value).success, 'Rate cannot exceed 100%');
      if (['tiers', 'graduated'].includes(r.kind))
        requireValid(
          r.tiers.length &&
            r.tiers.every(
              (t, i) =>
                (!i || t.above > r.tiers[i - 1]!.above) && (r.kind === 'tiers' || t.value <= 10000),
            ),
          'Use increasing tier boundaries and valid rates',
        );
    }
    if (p.pool === 'dedicated') staticShares(c, p);
  }
}
export function staticShares(c: Policy, p: Profile) {
  requireValid(
    ['hybrid', 'native'].includes(p.route) &&
      !p.exclude.length &&
      !p.beforeDiscount &&
      p.fee === 'hotel',
    'Dedicated accounts need gross percentage shares and hotel fees',
  );
  requireValid(
    !p.rules.some((r) => r.enabled && r.to === 'hotel'),
    'Use the hotel remainder for a dedicated pool',
  );
  const shares: Record<string, number> = {};
  for (const r of p.rules.filter((r) => r.enabled)) {
    const m = c.members.find((m) => m.id === r.to);
    requireValid(
      m?.bank &&
        m.status === 'active' &&
        !m.cap &&
        !m.from &&
        !m.until &&
        r.kind === 'percentage' &&
        r.value > 0 &&
        r.value % 100 === 0 &&
        !r.min &&
        !r.max &&
        !r.above &&
        !r.through &&
        !r.cap &&
        !r.stop &&
        !r.conditions.length &&
        !r.from &&
        !r.until,
      'Dedicated accounts require unconditional whole percentages to verified banks',
    );
    shares[m.bank] = (shares[m.bank] ?? 0) + r.value / 100;
  }
  requireValid(
    p.remainder === 'hotel' &&
      Object.keys(shares).length &&
      Object.values(shares).reduce((s, n) => s + n, 0) < 100,
    'Leave a hotel share for processing fees',
  );
  return Object.entries(shares)
    .sort()
    .map(([subaccount, share]) => ({ subaccount, share }));
}
export function selectProfile(c: Policy, outlet: string) {
  const id = (
    c.mappings.find((m) => m.outlet === outlet) ?? c.mappings.find((m) => m.outlet === '*')
  )?.profile;
  return c.profiles.find((p) => p.id === id);
}
export type Usage = Record<string, number>;
export function calendar(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(date);
  const val = (t: string) => f.find((v) => v.type === t)!.value;
  const day = val('year') + '-' + val('month') + '-' + val('day'),
    m = new Date(day + 'T00:00:00Z');
  m.setUTCDate(m.getUTCDate() - ((m.getUTCDay() + 6) % 7));
  return {
    day,
    week: m.toISOString().slice(0, 10),
    month: day.slice(0, 7),
    weekday: val('weekday'),
    hour: String(Number(val('hour'))),
  };
}
const pct = (n: number, r: number) => Math.floor((n * r + 5000) / 10000);
export function calculate(c: Policy, p: Profile, x: Sample, tz: string, usage: Usage = {}) {
  const at = x.date ? new Date(x.date) : new Date(),
    cal = calendar(at, tz);
  const current = (m: Window) =>
    (!m.from || +at >= Date.parse(m.from)) && (!m.until || +at < Date.parse(m.until));
  const attr = { ...x, ...cal, discount: x.discount ? 'yes' : 'no' };
  const base = Math.max(
    0,
    x.amount + (p.beforeDiscount ? x.discount : 0) - p.exclude.reduce((s, k) => s + x[k], 0),
  );
  const entries: {
    id: string;
    name: string;
    bank?: string;
    amount: number;
    rule: string;
    ruleName: string;
    ruleKey: string;
    memberKey: string;
  }[] = [];
  const remaining = new Map<string, number>();
  const skipped: string[] = [];
  let rest = x.amount;
  const key = (name: string, v: { period: 'day' | 'week' | 'month' }) => name + ':' + cal[v.period];
  function add(to: string, n: number, r?: Profile['rules'][number]) {
    const m = c.members.find((m) => m.id === to);
    requireValid(
      to === 'hotel' ||
        (m &&
          current(m) &&
          m.status === 'active' &&
          (!m.outlets.length || m.outlets.includes(x.outlet))),
      'Inactive or restricted beneficiary. Review this profile.',
    );
    const ruleKey = r ? key('rule:' + p.id + ':' + r.id, r) : '',
      memberKey = m ? key('member:' + to, m) : '';
    if (r?.cap) n = Math.min(n, Math.max(0, r.cap - (usage[ruleKey] ?? 0)));
    if (m?.cap) {
      const room = remaining.get(to) ?? Math.max(0, m.cap - (usage[memberKey] ?? 0));
      if (!r) requireValid(n <= room, 'Remainder exceeds cap');
      n = Math.min(room, n);
      remaining.set(to, room - n);
    }
    requireValid(n >= 0 && n <= rest, 'Distribution exceeds payment. Check rules and priority.');
    if (n)
      entries.push({
        id: to,
        name: m?.name ?? 'Hotel',
        bank: m?.bank,
        amount: n,
        rule: r?.id ?? '',
        ruleName: r?.name ?? 'Balance',
        ruleKey,
        memberKey,
      });
    rest -= n;
    return n;
  }
  for (const r of p.rules) {
    const test = (d: (typeof r.conditions)[number]) =>
      [attr[d.field]].flat().some((v) => d.values.includes(v));
    if (
      !r.enabled ||
      !current(r) ||
      x.amount <= r.above ||
      (r.through && x.amount > r.through) ||
      (r.conditions.length &&
        !(r.match === 'all' ? r.conditions.every(test) : r.conditions.some(test)))
    ) {
      skipped.push(r.name + ' · inactive or outside conditions');
      continue;
    }
    let n = r.value;
    switch (r.kind) {
      case 'percentage':
        n = pct(base, r.value);
        break;
      case 'remaining':
        n = pct(Math.min(rest, base), r.value);
        break;
      case 'excess':
        n = pct(Math.max(0, base - r.above), r.value);
        break;
      case 'remainder':
        n = rest;
        break;
      case 'tiers':
        n = r.tiers.filter((t) => base > t.above).at(-1)?.value ?? 0;
        break;
      case 'graduated':
        n = r.tiers.reduce(
          (s, t, i) =>
            s + pct(Math.max(0, Math.min(base, r.tiers[i + 1]?.above ?? base) - t.above), t.value),
          0,
        );
        break;
    }
    if (add(r.to, Math.max(r.min, Math.min(n, r.max || Infinity)), r)) {
      if (r.stop) break;
    } else skipped.push(r.name + ' · zero or capped');
  }
  if (rest) add(p.remainder, rest);
  const external = entries.some((e) => !!e.bank);
  const route =
    x.channel === 'manual' || p.route === 'ledger'
      ? 'ledger'
      : x.channel === 'pool'
        ? p.pool === 'dedicated'
          ? 'native'
          : 'central'
        : p.route === 'central' ||
            !external ||
            p.exclude.includes('fee') ||
            p.fee === 'shared' ||
            (p.fee === 'proportional' && entries.some((e) => e.id !== 'hotel' && !e.bank))
          ? 'central'
          : 'native';
  requireValid(
    x.channel === 'manual' || p.route !== 'native' || route === 'native',
    'This transaction needs a central route',
  );
  const amounts = Object.fromEntries(
    [...new Set(entries.map((e) => e.id))].map((id) => [
      id,
      entries.filter((e) => e.id === id).reduce((s, e) => s + e.amount, 0),
    ]),
  );
  const charges: Record<string, number> = {};
  const ids = Object.keys(amounts);
  let due = x.fee,
    weight = p.fee === 'shared' ? ids.length : x.amount;
  for (const id of ids) {
    const w = p.fee === 'shared' ? 1 : amounts[id]!;
    const fee =
      p.fee === 'hotel' || p.fee === 'recipient'
        ? id === (p.fee === 'hotel' ? 'hotel' : p.bearer)
          ? x.fee
          : 0
        : Math.round((due * w) / weight);
    requireValid(fee <= amounts[id]!, 'Fee exceeds beneficiary share');
    charges[id] = fee;
    due -= fee;
    weight -= w;
  }
  requireValid(!due, 'No available share for fees');
  const bank = (id?: string) => entries.find((e) => e.id === id)?.bank;
  const bearer = p.fee === 'recipient' ? bank(p.bearer) : undefined;
  if (route === 'native')
    requireValid(
      p.fee === 'proportional' ||
        (p.fee === 'hotel' || p.bearer === 'hotel' ? amounts.hotel : bearer),
      'Select a funded fee bearer',
    );
  const split = {
    type: 'flat',
    bearer_type: bearer ? 'subaccount' : p.fee === 'proportional' ? 'all-proportional' : 'account',
    bearer_subaccount: bearer,
    subaccounts: ids.flatMap((id) =>
      bank(id) ? [{ subaccount: bank(id)!, share: amounts[id]! }] : [],
    ),
  };
  return {
    profile: p.id,
    name: p.name,
    base,
    route,
    entries,
    skipped,
    amounts,
    charges,
    split,
    input: x,
    usage,
  };
}
export type Plan = ReturnType<typeof calculate>;
