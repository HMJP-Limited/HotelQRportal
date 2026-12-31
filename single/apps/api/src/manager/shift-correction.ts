import { createHash } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
import { limitedManager, gmStaffRoles } from '../auth/team-scope.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
import { z } from 'zod';

type Tx = Prisma.TransactionClient;
const time = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
export const correctionInput = z.strictObject({
  target: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('backdate'), id: z.uuid(), updatedAt: z.iso.datetime() }),
    z.strictObject({ mode: z.literal('missing'), assignment: z.uuid(), outlet: z.uuid() }),
  ]),
  startsAt: time,
  endsAt: time,
  reason: z.string().trim().min(3).max(300),
  confirm: z
    .strictObject({ review: z.string().length(64), acknowledge: z.literal(true) })
    .optional(),
});

const role = z.enum(['accountant', 'hotel_manager', 'director', 'property_admin']);
export const rolePolicy = z.strictObject({
  revision: z.number().int().nonnegative(),
  backdate: z.array(role).max(4),
  missing: z.array(role).max(4),
});
export async function policy(tx: Tx, p: string) {
  const [r] = await tx.$queryRaw<
    { revision: number; settings: object }[]
  >`select revision,settings from shift_correction_policy where property_id=${p}`;
  return rolePolicy.parse(
    r
      ? { ...r.settings, revision: r.revision }
      : { revision: 0, backdate: role.options, missing: role.options },
  );
}
export function permitted(
  a: Actor,
  p: string,
  task: 'shifts.create_missing' | 'shifts.backdate',
  targets: (string | null)[],
  rules: z.infer<typeof rolePolicy>,
) {
  if (
    a.lockedStation ||
    (a.roles.some((r) => r.role === 'director') && a.roles.some((r) => r.role !== 'director'))
  )
    return false;
  const roles: string[] = task === 'shifts.backdate' ? rules.backdate : rules.missing;
  const defaults = a.roles.filter(
    (r) =>
      r.propertyId === p &&
      (r.role === 'group_admin' ||
        (roles.includes(r.role === 'manager' ? 'hotel_manager' : r.role) &&
          !(a.supervisor && ['manager', 'hotel_manager'].includes(r.role)))),
  );
  const grants = (a.grants ?? []).filter((g) => g.propertyId === p && g.tasks.includes(task));
  return (
    targets.length > 0 &&
    targets.every(
      (id) =>
        defaults.some((r) => !r.outletId || r.outletId === id) ||
        grants.some((g) => !g.outletId || g.outletId === id),
    )
  );
}
export async function candidates(tx: Tx, p: string, a: Actor) {
  const rules = await policy(tx, p);
  const sites = (
    await tx.outlet.findMany({
      where: { propertyId: p, status: 'active' },
      select: { id: true, nameI18n: true },
    })
  ).filter((o) => permitted(a, p, 'shifts.create_missing', [o.id], rules));
  if (!sites.length) return [];
  const staff = await tx.user.findMany({
    where: {
      status: 'active',
      id: { not: a.id },
      roleAssignments: { some: { propertyId: p }, none: { role: 'group_admin' } },
    },
    select: {
      name: true,
      id: true,
      employeeNumber: true,
      roleAssignments: {
        where: { propertyId: p },
        select: { id: true, role: true, outletId: true, scope: true },
      },
    },
    orderBy: { name: 'asc' },
  });
  const prior = await tx.staffShift.groupBy({
    by: ['userId'],
    where: {
      propertyId: p,
      userId: { in: staff.map((u) => u.id) },
      status: 'scheduled',
      endsAt: { lte: new Date() },
      OR: [
        { outletId: { in: sites.map((s) => s.id) } },
        ...(a.roles.some(
          (r) =>
            r.propertyId === p &&
            !r.outletId &&
            [
              'group_admin',
              'hotel_manager',
              'manager',
              'accountant',
              'director',
              'property_admin',
            ].includes(r.role),
        )
          ? [{ outletId: null }]
          : []),
      ],
    },
    _max: { endsAt: true },
  });
  const ended = new Map(prior.map((x) => [x.userId, x._max.endsAt]));
  return staff.flatMap((u) => {
    if (
      u.roleAssignments.some(
        (r) =>
          r.role === 'director' ||
          (limitedManager(a, p) && !gmStaffRoles.includes(r.role)) ||
          (r.role === 'property_admin' &&
            !a.roles.some(
              (x) =>
                x.propertyId === p &&
                !x.outletId &&
                ['property_admin', 'group_admin'].includes(x.role),
            )),
      )
    )
      return [];
    return u.roleAssignments.flatMap((r) =>
      r.scope === 'unassigned'
        ? []
        : sites
            .filter((o) => !r.outletId || o.id === r.outletId)
            .map((o) => ({
              previousEnd: ended.get(u.id),
              assignment: r.id,
              userId: u.id,
              staff: u.name,
              number: u.employeeNumber,
              role: r.role,
              outlet: o.id,
              label: (o.nameI18n as { en?: string }).en || o.id,
            })),
    );
  });
}
export type Period = { startsAt: Date; endsAt: Date };
export async function previewChange(
  tx: Tx,
  p: string,
  a: Actor,
  input: z.infer<typeof correctionInput>,
  who: { userId: string; staff: string; role: string; siteIds: string[] | null },
  old: (Period & { id: string; extension: { status: string } | null }) | undefined,
  next: Period,
) {
  const sites = await tx.outlet.findMany({
    where: { propertyId: p, ...(who.siteIds && { id: { in: who.siteIds } }) },
    select: outletSelect,
    orderBy: { id: 'asc' },
  });
  if (!sites.length) throw new ForbiddenException();
  const hash = createHash('sha256');
  const { confirm: _, ...proposal } = input;
  hash.update(JSON.stringify([a.id, p, proposal, who, old, next]));
  const read = async (window: Period) => {
    const report = await summary(tx, sites, {
      operator: who.userId,
      staffShiftId: old?.id,
      start: window.startsAt,
      end: window.endsAt,
      timed: true,
      scope: sites.length === 1 ? 'mine' : 'mine_all',
    });
    const stock = new Map<
      string,
      {
        name: string;
        before: number | null;
        after: number | null;
        added: number | null;
        net: number | null;
      }
    >();
    for (const i of [...report.items, ...(report.unsoldItems ?? [])]) {
      const s = i.stock;
      if (!s) continue;
      stock.set(JSON.stringify([s.stockOutlet, s.sku]), {
        name: i.name + ' · ' + s.stockOutlet,
        before: s.before,
        after: s.after,
        added: s.added,
        net: s.netMovement ?? (s.before !== null && s.after !== null ? s.after - s.before : null),
      });
    }
    hash.update(JSON.stringify([report.bills, report.receipts, report.totals, Array.from(stock)]));
    return {
      stock,
      values: {
        orders: report.totals.orders,
        sales: report.totals.sales,
        payments: report.receipts.length,
        net: report.totals.net,
        outstanding: report.totals.outstanding,
        stock: stock.size,
      },
    };
  };
  const prior = old ? await read(old) : undefined;
  const proposed = await read(next);
  const changed = [...new Set([...(prior?.stock.keys() ?? []), ...proposed.stock.keys()])].flatMap(
    (k) => {
      const before = prior?.stock.get(k),
        after = proposed.stock.get(k);
      return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ before, after }];
    },
  );
  const reports = old
    ? await tx.$queryRaw<
        { starts: Date; ends: Date; issued: Date }[]
      >`select starts,ends,issued from shift_report where property_id=${p} and shift_id=${old.id} order by issued`
    : [];
  const verified = old
    ? await tx.auditLog.count({
        where: {
          propertyId: p,
          targetType: 'staff_shift',
          targetId: old.id,
          action: 'staff_shift.report_verified',
          after: { path: ['starts'], equals: old.startsAt.toISOString() },
          AND: { after: { path: ['ends'], equals: old.endsAt.toISOString() } },
        },
      })
    : 0;
  const result = {
    staff: who.staff,
    before: prior?.values,
    after: proposed.values,
    changed,
    issued: reports.filter((r) => old && +r.starts === +old.startsAt && +r.ends === +old.endsAt)
      .length,
    verified,
    pending: old?.extension?.status === 'pending',
  };
  return { ...result, review: hash.update(JSON.stringify([reports, result])).digest('hex') };
}
