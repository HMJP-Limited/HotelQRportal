import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Temporal } from '@js-temporal/polyfill';
import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { summary, outletSelect } from '../finance/pos-summary.js';

export const targetInput = z.strictObject({
  outlet: z.uuid(),
  cadence: z.enum(['day', 'week', 'month']),
  metric: z.enum(['sales', 'net', 'orders', 'units', 'due', 'executive']),
  goal: z.number().int().positive().max(1000000000000),
  tolerance: z.number().int().min(0).max(100),
  grace: z.number().int().min(0).max(95),
  enabled: z.boolean(),
  revision: z.number().int().nonnegative(),
  reason: z.string().trim().min(3).max(300),
});
export const acknowledgeInput = z.strictObject({
  id: z.uuid(),
  note: z.string().trim().min(3).max(300),
});
type Input = z.infer<typeof targetInput>;
type Site = Parameters<typeof summary>[1][number];
type Tx = Prisma.TransactionClient;
type Target = Omit<Input, 'reason' | 'outlet' | 'goal'> & {
  id: string;
  property_id: string;
  outlet_id: string;
  currency: string;
  goal: bigint;
  result: Result | null;
};
type Result = ReturnType<typeof score>;
const conflict = () =>
  new ConflictException('This record changed. Refresh the page before continuing.');
const local = (at: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(+at).toZonedDateTimeISO(zone);
export function targetPeriod(at: Date, zone: string, cadence: Input['cadence']) {
  const day = local(at, zone).toPlainDate();
  const first =
    cadence === 'month'
      ? day.with({ day: 1 })
      : cadence === 'week'
        ? day.subtract({ days: day.dayOfWeek - 1 })
        : day;
  const until = first.add(
    cadence === 'month' ? { months: 1 } : cadence === 'week' ? { days: 7 } : { days: 1 },
  );
  return {
    start: new Date(first.toZonedDateTime(zone).epochMilliseconds),
    end: new Date(until.toZonedDateTime(zone).epochMilliseconds),
    cycle: first.toString(),
  };
}
export function score(
  plan: Pick<Target, 'metric' | 'tolerance' | 'grace'> & { goal: number | bigint },
  actual: number,
  period: ReturnType<typeof targetPeriod>,
  at: Date,
) {
  const { metric, tolerance, grace } = plan,
    goal = Number(plan.goal);
  const limit = metric === 'due' || metric === 'executive';
  const progress = Math.max(0, Math.min(1, (+at - +period.start) / (+period.end - +period.start)));
  const expected = limit ? goal : Math.max(1, Math.round(goal * progress));
  const variance = actual - expected;
  const outside = Math.abs(variance) * 100 >= expected * tolerance && variance !== 0;
  const status = limit
    ? variance > 0 && outside
      ? 'over'
      : 'within'
    : progress * 100 < grace
      ? 'early'
      : !outside
        ? 'on_track'
        : variance > 0
          ? 'ahead'
          : 'behind';
  return {
    cycle: period.cycle,
    until: period.end.toISOString(),
    goal,
    actual,
    expected,
    variance,
    status,
    progress,
    tolerance,
    grace,
    checked: at.toISOString(),
  };
}
async function amounts(tx: Tx, site: Site, start: Date, end: Date) {
  const report = await summary(tx, [site], { start, end, scope: 'outlet' });
  const t = report.totals;
  return {
    sales: t.sales,
    net: t.net,
    due: t.outstanding,
    orders: report.bills.filter(
      (b) =>
        b.method !== 'owner_internal' && !['voided', 'cancelled', 'expired'].includes(b.status),
    ).length,
    units: report.items.reduce((n, i) => n + (i.executive ? 0 : i.qty), 0),
    executive: report.bills.reduce(
      (n, b) =>
        n + (b.method === 'owner_internal' && !b.number.startsWith('Request ') ? b.amount : 0),
      0,
    ),
  };
}
async function record(tx: Tx, t: Target, r: Result, now: Date, closed: boolean) {
  const alert = ['behind', 'ahead', 'over'].includes(r.status);
  const details = JSON.stringify(r);
  // Preserve the prior alert when its direction changes. Acknowledgement
  // applies only to one continuous breach of this target in this period.
  await tx.$executeRaw`UPDATE outlet_variances SET cleared=${now},resolution=CASE WHEN cycle<>${r.cycle}::date THEN 'Period ended' WHEN ${alert} THEN 'Direction changed' ELSE 'Recovered' END
 WHERE target_id=${t.id} AND cleared IS NULL AND (cycle<>${r.cycle}::date OR status<>${r.status})`;
  if (alert) {
    await tx.$executeRaw`INSERT INTO outlet_variances(id,target_id,revision,cycle,status,opened,details)
  VALUES(${randomUUID()},${t.id},${t.revision},${r.cycle}::date,${r.status},${now},${details}::jsonb)
  ON CONFLICT (target_id) WHERE cleared IS NULL DO UPDATE SET details=EXCLUDED.details`;
  }
  if (closed) {
    await tx.$executeRaw`INSERT INTO outlet_target_periods(target_id,revision,cycle,details,recorded) VALUES
  (${t.id},${t.revision},${r.cycle}::date,${details}::jsonb,${now}) ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`UPDATE outlet_variances SET cleared=${now},resolution='Period ended' WHERE target_id=${t.id} AND cleared IS NULL`;
  }
}
async function evaluate(tx: Tx, site: Site, targets: Target[], now: Date, closeOnly = false) {
  const cache = new Map<string, Awaited<ReturnType<typeof amounts>>>();
  for (const t of targets) {
    if (t.currency !== site.property.baseCurrency) continue;
    const zone = site.property.timeZone;
    const current = targetPeriod(now, zone, t.cadence);
    const measure = async (period: typeof current, at: Date) => {
      const key = period.start.toISOString() + '/' + at.toISOString();
      if (!cache.has(key)) cache.set(key, await amounts(tx, site, period.start, at));
      return score(t, cache.get(key)![t.metric], period, at);
    };
    if (t.result && t.result.cycle !== current.cycle) {
      const previous = targetPeriod(new Date(t.result.checked), zone, t.cadence);
      const final = await measure(previous, previous.end);
      await record(tx, t, final, now, true);
    }
    if (closeOnly) continue;
    const r = await measure(current, now);
    await record(tx, t, r, now, false);
    await tx.$executeRaw`UPDATE outlet_targets SET last_check=${now},next_check=${new Date(+now + 5 * 60000)},result=${JSON.stringify(r)}::jsonb WHERE id=${t.id}`;
  }
}
export async function saveTarget(tx: Tx, site: Site, user: string, input: Input, now = new Date()) {
  const {
    id: outlet,
    propertyId: p,
    property: { baseCurrency },
  } = site;
  const { cadence, metric, goal, tolerance, grace, enabled, revision, reason } = input;
  if (input.outlet !== outlet) throw new ForbiddenException();
  const [old] = await tx.$queryRaw<
    Target[]
  >`SELECT * FROM outlet_targets WHERE property_id=${p} AND outlet_id=${outlet} AND cadence=${cadence} AND metric=${metric} FOR UPDATE`;
  if ((old?.revision ?? 0) !== revision) throw conflict();
  // An edit just after midnight can arrive before the first scheduled check.
  if (old?.enabled && old.result) await evaluate(tx, site, [old], now, true);
  const id = old?.id ?? randomUUID();
  const [saved] = await tx.$queryRaw<
    Target[]
  >`INSERT INTO outlet_targets(id,property_id,outlet_id,cadence,metric,currency,goal,tolerance,grace,enabled,changed_by,changed_at)
 VALUES(${id},${p},${outlet},${cadence},${metric},${baseCurrency},${goal},${tolerance},${grace},${enabled},${user},${now})
 ON CONFLICT(property_id,outlet_id,cadence,metric) DO UPDATE SET
 goal=EXCLUDED.goal,tolerance=EXCLUDED.tolerance,grace=EXCLUDED.grace,enabled=EXCLUDED.enabled,changed_by=EXCLUDED.changed_by,changed_at=EXCLUDED.changed_at,revision=outlet_targets.revision+1,result=NULL,last_check=NULL,currency=EXCLUDED.currency
 WHERE outlet_targets.revision=${revision} RETURNING *`;
  if (!saved) throw conflict();
  await tx.$executeRaw`UPDATE outlet_variances SET cleared=${now},resolution=${enabled ? 'Target changed' : 'Paused'} WHERE target_id=${id} AND cleared IS NULL`;
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: user,
      actorType: 'staff',
      action: 'outlet.target.changed',
      targetType: 'outlet_target',
      targetId: id,
      reason,
      before: old
        ? {
            goal: Number(old.goal),
            tolerance: old.tolerance,
            grace: old.grace,
            enabled: old.enabled,
            revision: old.revision,
          }
        : Prisma.JsonNull,
      after: { ...input, revision: saved.revision, currency: baseCurrency },
    },
  });
  if (enabled) await evaluate(tx, site, [saved], now);
  return { id, revision: saved.revision };
}
export async function acknowledgeTarget(
  tx: Tx,
  p: string,
  ids: string[],
  user: string,
  input: z.infer<typeof acknowledgeInput>,
) {
  const count =
    await tx.$executeRaw`UPDATE outlet_variances v SET reviewer=${user},acknowledged=now(),note=${input.note}
 FROM outlet_targets t WHERE t.id=v.target_id AND v.id=${input.id} AND t.property_id=${p} AND t.outlet_id=ANY(${ids}::text[]) AND v.cleared IS NULL AND v.acknowledged IS NULL`;
  if (!count) throw conflict();
  await tx.auditLog.create({
    data: {
      actorId: user,
      actorType: 'staff',
      propertyId: p,
      targetId: input.id,
      targetType: 'outlet_variance',
      action: 'outlet.variance.acknowledged',
      reason: input.note,
    },
  });
  return { ok: true };
}
export async function targetView(tx: Tx, sites: Site[], editable: string[]) {
  const { propertyId: p, property } = sites[0]!;
  const ids = sites.map((s) => s.id);
  const targets =
    await tx.$queryRaw`SELECT t.id,t.outlet_id AS outlet,t.cadence,t.metric,t.currency,t.goal::float8 AS goal,t.tolerance,t.grace,t.enabled,t.revision,t.changed_at AS changed,u.name AS author,t.result
 FROM outlet_targets t LEFT JOIN users u ON u.id=t.changed_by WHERE t.property_id=${p} AND t.outlet_id=ANY(${ids}::text[]) ORDER BY t.enabled DESC,t.changed_at DESC`;
  const events =
    await tx.$queryRaw`SELECT v.id,t.outlet_id AS outlet,t.cadence,t.metric,v.opened,v.cleared,v.resolution,v.acknowledged,u.name AS reviewer,v.note,v.details
 FROM outlet_variances v JOIN outlet_targets t ON t.id=v.target_id LEFT JOIN users u ON u.id=v.reviewer
 WHERE t.property_id=${p} AND t.outlet_id=ANY(${ids}::text[]) ORDER BY v.cleared NULLS FIRST,v.opened DESC LIMIT 300`;
  const closed = await tx.$queryRaw`SELECT t.outlet_id AS outlet,t.cadence,t.metric,v.details
 FROM outlet_target_periods v JOIN outlet_targets t ON t.id=v.target_id
 WHERE t.property_id=${p} AND t.outlet_id=ANY(${ids}::text[]) ORDER BY v.recorded DESC LIMIT 200`;
  return {
    targets,
    events,
    closed,
    editable,
    zone: property.timeZone,
    currency: property.baseCurrency,
    outlets: sites.map((s) => ({ id: s.id, name: (s.nameI18n as { en?: string }).en || s.id })),
  };
}
export async function checkTargets(db: PrismaClient, now = new Date()) {
  const groups = await db.$queryRaw<
    { property_id: string; outlet_id: string }[]
  >`SELECT property_id,outlet_id FROM outlet_targets WHERE enabled AND next_check<=${now}
 GROUP BY property_id,outlet_id ORDER BY min(next_check) LIMIT 25`;
  let failures = 0;
  for (const { property_id: p, outlet_id: id } of groups) {
    try {
      await runWithTenantScope([p], () =>
        db.$transaction(
          async (tx) => {
            const site = await tx.outlet.findFirstOrThrow({
              where: { id, propertyId: p },
              select: outletSelect,
            });
            const plans = await tx.$queryRaw<
              Target[]
            >`SELECT * FROM outlet_targets WHERE enabled AND property_id=${p} AND outlet_id=${id} AND next_check<=${now} ORDER BY id FOR UPDATE SKIP LOCKED`;
            await evaluate(tx, site, plans, now);
          },
          { timeout: 30000, isolationLevel: 'RepeatableRead' },
        ),
      );
    } catch {
      failures++;
    }
  }
  if (failures) throw new Error('Some outlet targets could not be checked');
}
