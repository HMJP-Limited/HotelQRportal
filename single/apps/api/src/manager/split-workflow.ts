import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { recipients } from '../order/order-attribution.js';

type Tx = Prisma.TransactionClient;
const minute = z.int().min(1).max(1440);
const rule = z.strictObject({
  outlet: z.uuid(),
  strategy: z.enum(['hybrid', 'accept', 'designated', 'rotation', 'workload', 'manual']),
  designated: z.uuid().optional(),
  food: z.array(z.uuid()).max(100),
  drinks: z.array(z.uuid()).max(100),
  terminal: z.uuid().optional(),
});
export const workflowSchema = z
  .strictObject({
    outlets: z.array(rule).max(150).default([]),
    service: z.enum(['first', 'proportional', 'source']).default('first'),
    thresholds: z.tuple([minute, minute, minute, minute]).default([2, 5, 10, 15]),
    reminders: z.boolean().default(true),
  })
  .refine(
    (v) => v.thresholds.every((m, i) => !i || m > v.thresholds[i - 1]!),
    'Escalation times must increase.',
  );
export type Workflow = z.infer<typeof workflowSchema>;
export async function workflow(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    { settings: unknown }[]
  >`select settings from split_workflow where property_id=${p}`;
  return workflowSchema.parse(row?.settings ?? {});
}
export async function devices(tx: Tx, p: string) {
  const rows = await tx.staffDevice.findMany({
    where: { propertyId: p, platform: 'windows', status: 'approved' },
    select: { id: true, terminal: true },
  });
  return rows.flatMap((d) => {
    const t = d.terminal as { name?: string; printer?: string; outletId?: string } | null;
    return t?.name
      ? [
          {
            id: d.id,
            name: t.name,
            printer: t.printer || 'Xprinter XP-80',
            outlet: t.outletId || null,
          },
        ]
      : [];
  });
}
export async function saveWorkflow(tx: Tx, p: string, w: Workflow, active: Set<string>) {
  const terminals = await devices(tx, p);
  const seen = new Set<string>();
  for (const r of w.outlets) {
    if (!active.has(r.outlet) || seen.has(r.outlet))
      throw new BadRequestException('Choose each active outlet once.');
    seen.add(r.outlet);
    if (r.terminal) {
      if (
        seen.has(r.terminal) ||
        !terminals.some(
          (d) =>
            d.id === r.terminal &&
            (!d.outlet || d.outlet === r.outlet) &&
            d.printer.toLowerCase() === 'xprinter xp-80',
        )
      )
        throw new BadRequestException(
          'Choose a separate approved Xprinter terminal for each outlet.',
        );
      seen.add(r.terminal);
    }
    const team = await recipients(tx, p, [r.outlet], []);
    if (
      (r.strategy === 'designated' && !r.designated) ||
      [...r.food, ...r.drinks, ...(r.designated ? [r.designated] : [])].some(
        (id) => !team.some((u) => u.id === id),
      )
    )
      throw new BadRequestException('Choose active staff with sales access at this outlet.');
  }
  await tx.$executeRaw`insert into split_workflow(property_id,settings) values(${p},${JSON.stringify(w)}::jsonb) on conflict(property_id) do update set settings=excluded.settings`;
}

export async function station(tx: Tx, p: string, a: StaffUserData, w: Workflow) {
  if (!a.familyId || !w.outlets.some((o) => o.terminal)) return;
  const s = await tx.staffRefreshSession.findFirst({
    where: {
      id: a.familyId,
      userId: a.id,
      revokedAt: null,
      mobilePlatform: 'windows',
      expiresAt: { gt: new Date() },
    },
    select: { mobileDeviceId: true },
  });
  if (!s?.mobileDeviceId) return;
  const r = w.outlets.find((o) => o.terminal === s.mobileDeviceId);
  if (
    r &&
    (await devices(tx, p)).some(
      (d) =>
        d.id === r.terminal &&
        (!d.outlet || d.outlet === r.outlet) &&
        d.printer.toLowerCase() === 'xprinter xp-80',
    )
  )
    return r.outlet;
}
export function permitted(w: Workflow, a: StaffUserData, p: string, dest: string, section: string) {
  if (a.lockedStation) return false;
  const r = w.outlets.find((o) => o.outlet === dest);
  return (
    !!r &&
    (section === 'food' ? r.food : r.drinks).includes(a.id) &&
    (a.roles.some(
      (g) =>
        g.propertyId === p &&
        (!g.outletId || g.outletId === dest) &&
        ['cashier', 'waiter', 'front_desk', 'manager', 'property_admin', 'group_admin'].includes(
          g.role,
        ),
    ) ||
      !!a.grants?.some(
        (g) =>
          g.propertyId === p &&
          (!g.outletId || g.outletId === dest) &&
          g.tasks.includes('orders.take'),
      ))
  );
}
export async function chooseStaff(tx: Tx, p: string, dest: string, w: Workflow) {
  const r = w.outlets.find((o) => o.outlet === dest);
  const mode = r?.strategy ?? 'hybrid';
  if (mode === 'manual' || mode === 'accept') return null;
  // Serialise the selection and rotation cursor with the sale being opened.
  if (mode === 'rotation' || mode === 'workload')
    await tx.$queryRaw`select 1 from pg_advisory_xact_lock(hashtextextended(${dest},37))`;
  const team = await recipients(tx, p, [dest], []);
  const shifts = await tx.$queryRaw<
    { id: string }[]
  >`select distinct "userId" as id from staff_shifts ss
 where "propertyId"=${p} and ("outletId" is null or "outletId"=${dest}) and status='scheduled'
 and (ss.origin<>'staff_login' or coalesce(ss."outletId",(select a.after->>'ruleOutletId' from audit_logs a where a."propertyId"=${p} and a."targetId"=ss.id and a.action='staff_shift.checked_in' limit 1),${dest})=${dest})
 and "startsAt"<=now() at time zone 'UTC' and "endsAt">now() at time zone 'UTC'`;
  const ids = team
    .filter((u) => shifts.some((s) => s.id === u.id))
    .map((u) => u.id)
    .sort();
  if (!ids.length) return null;
  if ((mode === 'hybrid' || mode === 'designated') && r?.designated && ids.includes(r.designated))
    return r.designated;
  if (mode === 'designated') return null;
  if (mode === 'hybrid') return ids.length === 1 ? ids[0]! : null;
  if (mode === 'workload') {
    const counts = await tx.$queryRaw<
      { id: string; n: number }[]
    >`select s.staff_id id,count(*)::int n from split_sales s join prep_tickets t using(order_id,section)
  join active_orders o on o.id=s.order_id where s.destination=${dest} and s.staff_id=any(${ids}::text[]) and o.status in ('placed','accepted','preparing')
  and t.archived_at is null and t.stage not in ('ready','cancelled') group by s.staff_id`;
    const load = (id: string) => counts.find((c) => c.id === id)?.n ?? 0;
    return ids.sort((a, b) => load(a) - load(b))[0]!;
  }
  const [cursor] = await tx.$queryRaw<
    { last_staff: string }[]
  >`select last_staff from split_rotation where destination=${dest}`;
  const next = ids.find((id) => id > (cursor?.last_staff ?? '')) ?? ids[0]!;
  await tx.$executeRaw`insert into split_rotation values(${dest},${next}) on conflict(destination) do update set last_staff=excluded.last_staff`;
  return next;
}
