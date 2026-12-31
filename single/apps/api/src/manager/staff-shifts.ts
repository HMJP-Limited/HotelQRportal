import { myTasks } from '../staff/tasks.js';
import { permitted, candidates, policy } from './shift-correction.js';
import { limitedManager, gmStaffRoles } from '../auth/team-scope.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
import { clock } from '../finance/pos-day.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
import { recordDocument, summaryBranding } from '../printer/profiles.js';
import { registerSnapshot } from '../printer/register.js';
import { dateWindow } from '../reports/report-calendar.js';
import { ACTIVE } from '../superadmin/system-overview.js';
import { supervisor } from '../order/executive-access.js';

type Tx = Prisma.TransactionClient;
export const boardQuery = z.strictObject({
  day: z.iso.date().optional(),
  search: z.string().trim().max(80).optional(),
  filter: z.enum(['all', 'active', 'ended', 'upcoming', 'pending']).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
});
export const outputQuery = z.strictObject({
  updatedAt: z.iso.datetime(),
  issue: z.enum(['print', 'pdf', 'xlsx']).optional(),
  variant: z.enum(['full', 'main', 'orders', 'payments', 'items', 'unsold', 'pending']).optional(),
});

function access(actor: Actor, propertyId: string, write = false) {
  const ids = actor.roles
    .filter(
      (r) =>
        r.propertyId === propertyId &&
        [
          ...supervisor,
          'hotel_manager',
          ...(write ? [] : ['supervisor', 'accountant', 'director']),
        ].includes(r.role),
    )
    .map((r) => r.outletId);
  for (const g of actor.grants ?? []) {
    if (
      g.propertyId === propertyId &&
      (g.tasks.includes('shifts.manage') ||
        (!write &&
          (g.tasks.includes('shifts.backdate') ||
            g.tasks.includes('shifts.create_missing') ||
            g.tasks.includes('shifts.review') ||
            g.tasks.includes('shifts.end'))))
    )
      ids.push(g.outletId ?? undefined);
  }
  return { all: ids.some((x) => !x), ids: ids.flatMap((x) => (x ? [x] : [])) };
}

async function roster(tx: Tx, p: string, a: Actor, where: Prisma.StaffShiftWhereInput) {
  const read = access(a, p),
    write = access(a, p, true);
  if (
    a.lockedStation ||
    (!read.all && !read.ids.length) ||
    (a.roles.some((r) => r.role === 'director') && a.roles.some((r) => r.role !== 'director')) ||
    !(await tx.user.count({ where: { id: a.id, status: 'active' } }))
  )
    throw new ForbiddenException();
  const restricted =
    a.roles.some((r) => r.propertyId === p && r.role === 'supervisor') &&
    !a.roles.some(
      (r) =>
        r.propertyId === p &&
        !r.outletId &&
        ['accountant', 'hotel_manager', 'property_admin', 'group_admin'].includes(r.role),
    );
  const grants = restricted ? await myTasks(tx, a) : [];
  const rules = await policy(tx, p);
  const shifts = await tx.staffShift.findMany({
    where: {
      ...where,
      propertyId: p,
      status: { not: 'cancelled' },
      user: {
        roleAssignments: { none: { role: 'group_admin' } },
      },
    },
    select: {
      id: true,
      role: true,
      userId: true,
      startsAt: true,
      endsAt: true,
      updatedAt: true,
      outletId: true,
      user: {
        select: {
          name: true,
          status: true,
          roleAssignments: { where: { propertyId: p }, select: { outletId: true, role: true } },
        },
      },
      extensions: {
        where: { propertyId: p },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: {
          id: true,
          status: true,
          requestedEnd: true,
          baseEnd: true,
          reason: true,
          decisionReason: true,
        },
      },
    },
    orderBy: [{ user: { name: 'asc' } }, { startsAt: 'asc' }, { id: 'asc' }],
  });
  return shifts.flatMap((s) => {
    // Login shifts span the staff member's assignments. A single matching outlet
    // cannot confer control of a whole multi-outlet duty.
    const assignments = s.user.roleAssignments;
    const targets = s.outletId ? [s.outletId] : assignments.map((r) => r.outletId);
    const covers = (scope: ReturnType<typeof access>) =>
      scope.all || (targets.length > 0 && targets.every((id) => id && scope.ids.includes(id)));
    if (!covers(read)) return [];
    const endScope = (a.grants ?? []).filter(
      (g) => g.propertyId === p && g.tasks.includes('shifts.end'),
    );
    const endAllowed =
      a.roles.some(
        (r) =>
          r.propertyId === p && !r.outletId && ['group_admin', 'property_admin'].includes(r.role),
      ) ||
      covers({
        all: endScope.some((g) => !g.outletId),
        ids: endScope.flatMap((g) => (g.outletId ? [g.outletId] : [])),
      });
    const eligible =
      s.userId !== a.id &&
      (!limitedManager(a, p) || assignments.every((r) => gmStaffRoles.includes(r.role))) &&
      s.user.status === 'active' &&
      assignments.some((r) => !s.outletId || !r.outletId || r.outletId === s.outletId) &&
      (!assignments.some((r) => r.role === 'property_admin') ||
        a.roles.some(
          (r) =>
            r.propertyId === p && !r.outletId && ['group_admin', 'property_admin'].includes(r.role),
        ));
    const { user, extensions, ...shift } = s;
    return [
      {
        ...shift,
        staff: user.name,
        canPrint:
          !restricted ||
          s.userId === a.id ||
          (targets.length > 0 &&
            targets.every((id) =>
              grants.some(
                (g) =>
                  g.propertyId === p &&
                  (!g.outletId || g.outletId === id) &&
                  g.tasks.includes('shifts.print'),
              ),
            )),
        canSpreadsheet:
          !restricted ||
          (targets.length > 0 &&
            targets.every((id) =>
              grants.some(
                (g) =>
                  g.propertyId === p &&
                  (!g.outletId || g.outletId === id) &&
                  g.tasks.includes('shifts.spreadsheet'),
              ),
            )),
        canManage: eligible && !a.roles.some((r) => r.role === 'director') && covers(write),
        canBackdate: eligible && permitted(a, p, 'shifts.backdate', targets, rules),
        canEnd: eligible && !a.roles.some((r) => r.role === 'director') && endAllowed,
        extension: extensions[0] ?? null,
        siteIds: s.outletId
          ? [s.outletId]
          : read.all
            ? null
            : [...new Set(targets.flatMap((id) => (id ? [id] : [])))],
      },
    ];
  });
}
export async function pendingApprovals(db: Tx, p: string, a: Actor) {
  const scope = access(a, p, true);
  if (!scope.all && !scope.ids.length) return 0;
  const rows = await roster(db, p, a, {
    extensions: { some: { propertyId: p, status: 'pending' } },
  });
  return rows.filter((r) => r.canManage && r.extension?.status === 'pending').length;
}
type Shift = Awaited<ReturnType<typeof roster>>[number];
export async function boardShift(
  tx: Tx,
  p: string,
  a: Actor,
  id: string,
  updatedAt: string,
  write: boolean,
) {
  const [shift] = await roster(tx, p, a, { id });
  if (!shift) throw new NotFoundException('Shift unavailable.');
  if (write && !shift.canManage) throw new ForbiddenException('You cannot change this shift.');
  if (+shift.updatedAt !== Date.parse(updatedAt))
    throw new ConflictException('The shift changed. Refresh and review its hours.');
  return shift;
}
function outlets(tx: Tx, p: string) {
  return tx.outlet.findMany({
    where: { propertyId: p },
    select: outletSelect,
    orderBy: { id: 'asc' },
  });
}
async function activity(tx: Tx, sites: Awaited<ReturnType<typeof outlets>>, s: Shift) {
  const selected = sites.filter((o) => !s.siteIds || s.siteIds.includes(o.id));
  if (!selected.length) throw new BadRequestException('No outlets for this shift.');
  const data = await summary(tx, selected, {
    operator: s.userId,
    staffShiftId: s.id,
    start: s.startsAt,
    end: s.endsAt,
    timed: true,
    scope: selected.length === 1 ? 'mine' : 'mine_all',
  });
  return {
    ...data,
    title: 'Shift summary',
    scope: 'staff_shift',
    outlet:
      selected.length === 1
        ? data.outlet
        : s.siteIds
          ? selected.map((o) => (o.nameI18n as { en?: string })?.en || 'Outlet').join(', ')
          : 'All outlets',
  };
}
function counts(report: Awaited<ReturnType<typeof activity>>) {
  const bills = report.bills.filter(
    (b) => !['cancelled', 'voided', 'expired'].includes(b.status) && b.method !== 'owner_internal',
  );
  const { orders, cancelled, sales, outstanding, net, refunded } = report.totals;
  return {
    orders,
    cancelled,
    sales,
    outstanding,
    net,
    refunded,
    open: bills.filter((b) => ACTIVE.includes(b.status)).length,
    payments: report.receipts.length,
    paid: bills.filter((b) => b.amount > 0 && !b.due).length,
    pending: bills.filter((b) => b.due > 0 && b.due >= b.amount).length,
    partial: bills.filter((b) => b.due > 0 && b.due < b.amount).length,
    split: bills.filter((b) => 'split' in b && b.split).length,
    other: report.bills.length - bills.filter((b) => b.amount > 0 || b.due > 0).length - cancelled,
  };
}

export async function shiftBoard(
  db: PrismaClient,
  p: string,
  a: Actor,
  q: z.infer<typeof boardQuery>,
) {
  return db.$transaction(
    async (tx) => {
      const { timeZone: zone, baseCurrency: currency } = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: { timeZone: true, baseCurrency: true },
      });
      const now = new Date(),
        today = clock(zone, now).date,
        day = q.day ?? today;
      const range = dateWindow(day, day, zone);
      const shifts = await roster(
        tx,
        p,
        a,
        q.filter === 'pending'
          ? { extensions: { some: { propertyId: p, status: 'pending' } } }
          : { startsAt: { lt: range.end }, endsAt: { gt: range.start } },
      );
      const state = (s: Shift) =>
        s.startsAt > now ? 'upcoming' : s.endsAt <= now ? 'ended' : 'active';
      const pending = (s: Shift) => s.extension?.status === 'pending';
      const all = shifts.filter(
        (s) =>
          !q.search ||
          [s.staff, s.role.replaceAll('_', ' ')]
            .join(' ')
            .toLowerCase()
            .includes(q.search.toLowerCase()),
      );
      const matches = all.filter(
        (s) =>
          !q.filter ||
          q.filter === 'all' ||
          (q.filter === 'pending' ? pending(s) : state(s) === q.filter),
      );
      const pageSize = 15,
        pages = Math.max(1, Math.ceil(matches.length / pageSize)),
        page = Math.min(pages, q.page ?? 1);
      const sites = await outlets(tx, p);
      const rows = [];
      for (const shift of matches.slice((page - 1) * pageSize, page * pageSize)) {
        const report = await activity(tx, sites, shift);
        const { siteIds: _, userId: _user, ...visible } = shift;
        rows.push({
          ...visible,
          state: state(shift),
          outlet: report.outlet,
          transactions: counts(report),
        });
      }
      return {
        day,
        zone,
        today,
        currency,
        now,
        page,
        pages,
        candidates: await candidates(tx, p, a),
        count: matches.length,
        rows,
        stats: {
          all: all.length,
          active: all.filter((s) => state(s) === 'active').length,
          upcoming: all.filter((s) => state(s) === 'upcoming').length,
          ended: all.filter((s) => state(s) === 'ended').length,
          pending: all.filter(pending).length,
        },
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 30000 },
  );
}

export async function shiftOutput(
  db: PrismaClient,
  p: string,
  a: Actor,
  id: string,
  q: z.infer<typeof outputQuery>,
) {
  const { report, design } = await db.$transaction(
    async (tx) => {
      const shift = await boardShift(tx, p, a, id, q.updatedAt, false);
      if (q.issue && q.issue !== 'xlsx' && !shift.canPrint)
        throw new ForbiddenException('Team print permission required.');
      if (q.issue === 'xlsx' && !shift.canSpreadsheet)
        throw new ForbiddenException('Team spreadsheet permission required.');
      const sites = await outlets(tx, p);
      const report = await activity(tx, sites, shift);
      return { report, design: sites[0]!.property.receiptPrintDesign };
    },
    { isolationLevel: 'RepeatableRead', timeout: 20000 },
  );
  if (!q.issue) return report;
  const branding = await summaryBranding(db, p);
  await recordDocument(db, p, a.id, 'summary', report.outletId, false, 'document.prepared');
  const marked = await registerSnapshot(
    db,
    a.id,
    p,
    report.outletId,
    'summary',
    'staff-shift-' + id,
    { ...report, issued: undefined, variant: q.variant ?? 'full' },
  );
  return { ...report, ...branding, marked, printedAt: new Date(), design, preparedBy: a.name };
}
