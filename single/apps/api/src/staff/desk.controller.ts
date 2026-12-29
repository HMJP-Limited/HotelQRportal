import { limitedManager, gmStaffRoles } from '../auth/team-scope.js';
import { storeReviews } from '../catalog/stores.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import {
  STAFF_ACCESS_GROUPS,
  deskNames,
  deskLeads,
  deskRole,
  productCatalogueGroup,
  type DeskName,
  type DeskRow,
  type DeskData,
  type StaffTask,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { localToday } from '../reports/report-calendar.js';
import { Departments, eligible } from '../service/teams.js';
import { breakfastAccess } from '../order/breakfast-access.js';
import { storeCommand, storeWrite } from '../catalog/stores.js';
import { AllowTask } from './tasks.js';

type Tx = Prisma.TransactionClient;
const pagePipe = new ZodValidationPipe(z.enum(deskNames));
const uuid = z.string().uuid();
const base = { request: uuid, outlet: uuid, note: z.string().trim().min(3).max(500) };
const change = {
  id: uuid,
  outlet: uuid,
  revision: z.int().positive(),
  note: z.string().trim().max(500).default(''),
};
export const deskCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...base,
    action: z.literal('handover'),
    complaint: z.boolean().optional(),
    title: z.string().trim().min(2).max(100),
    urgent: z.boolean(),
    assignee: uuid.optional(),
  }),
  z.strictObject({
    ...base,
    action: z.enum(['available', 'unavailable']),
    start: z.iso.datetime({ local: true }),
    end: z.iso.datetime({ local: true }),
  }),
  z.strictObject({ ...base, action: z.literal('swap'), shift: uuid, assignee: uuid }),
  z.strictObject({
    ...change,
    action: z.enum([
      'accept',
      'approve',
      'decline',
      'withdraw',
      'acknowledge',
      'resolve',
      'reopen',
      'comment',
    ]),
  }),
  z.strictObject({
    ...base,
    action: z.literal('supply'),
    item: uuid,
    qty: z.int().min(1).max(100000),
  }),
  z.strictObject({
    action: z.literal('assign'),
    id: uuid,
    outlet: uuid,
    assignee: uuid.nullable(),
    previous: uuid.nullable(),
  }),
  z.strictObject({
    action: z.literal('route'),
    id: uuid,
    outlet: uuid,
    team: z.string().min(1).max(40),
  }),
  z.strictObject({ action: z.literal('escalate'), id: uuid, outlet: uuid }),
  z.strictObject({ action: z.literal('read'), ids: z.array(z.string().max(100)).min(1).max(800) }),
]);
type Command = z.infer<typeof deskCommand>;
type Item = {
  guest_complaint: boolean;
  id: string;
  outlet_id: string;
  kind: string;
  status: string;
  revision: number;
  title: string;
  note: string;
  urgent: boolean;
  author: string;
  assignee: string | null;
  starts: Date | null;
  ends: Date | null;
  shift_id: string | null;
  updated: Date;
  history: DeskRow['history'];
};
const DeskTasks = () =>
  AllowTask(
    'dispatch.manage',
    'approvals.review',
    'supplies.review',
    'handover.manage',
    'rota.review',
    'stock.manage',
    'orders.read',
  );
const msg = 'This item changed. Refresh and check its status.';
function check(ok: unknown, why = msg): asserts ok {
  if (!ok) throw new ConflictException(why);
}
function allow(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('This action is outside your staff access.');
}
const text = (obj: Prisma.JsonValue) =>
  String((obj as Record<string, string>)?.en || Object.values(obj ?? {})[0] || '');
const stamp = (date: Date, zone: string) =>
  date.toLocaleString('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' });
function scope(a: Actor, p: string, page: DeskName) {
  const roles = a.roles.filter(
    (r) =>
      r.propertyId === p &&
      STAFF_ACCESS_GROUPS.some((g) => g.role === r.role) &&
      !(r.role === 'group_admin' && r.outletId),
  );
  allow(!a.lockedStation && roles.length);
  const has = (oid: string, ...names: string[]) =>
    roles.some(
      (r) => (!r.outletId || r.outletId === oid) && (!names.length || names.includes(r.role)),
    );
  const task = (id: StaffTask, oid = '') =>
    !!a.grants?.some(
      (g) => g.propertyId === p && (!g.outletId || g.outletId === oid) && g.tasks.includes(id),
    );
  const lead = (oid: string) => has(oid, ...deskLeads);
  const review = (oid: string) => lead(oid) || task('rota.review');
  const dispatch = (oid: string) =>
    lead(oid) || has(oid, 'front_desk') || task('dispatch.manage', oid);
  const manage = (oid: string) => lead(oid) || task('handover.manage', oid);
  const eligible = (oid: string) =>
    has(oid) &&
    (roles.some(
      (r) => (!r.outletId || r.outletId === oid) && deskRole(page, r.role, !!r.outletId),
    ) ||
      (page === 'service-dispatch' && task('dispatch.manage', oid)) ||
      (page === 'approvals' && task('approvals.review')));
  return { has, task, lead, review, dispatch, manage, eligible };
}
type Scope = ReturnType<typeof scope>;
function commands(d: Item, s: Scope, id: string) {
  const own = d.author === id,
    target = d.assignee === id;
  const hand = d.kind === 'handover',
    manage = s.manage(d.outlet_id);
  if (hand) {
    const resolve = own || target || manage;
    return d.status === 'resolved'
      ? resolve
        ? ['reopen']
        : []
      : [
          ...(d.status === 'open' && (!d.assignee || target) && !own ? ['acknowledge'] : []),
          'comment',
          ...(resolve ? ['resolve'] : []),
        ];
  }
  if (!['pending', 'offered'].includes(d.status)) return [];
  if (own) return ['withdraw'];
  if (d.status === 'offered') return target ? ['accept', 'decline'] : [];
  return !target && s.review(d.outlet_id) ? ['approve', 'decline'] : [];
}
async function audit(tx: Tx, p: string, a: Actor, id: string, action: string) {
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: a.id,
      actorType: 'staff',
      targetType: 'staff_desk',
      targetId: id,
      action: 'desk.' + action,
    },
  });
}
async function people(db: Tx, p: string, oid: string, role?: string) {
  return db.user.findMany({
    where: {
      status: 'active',
      roleAssignments: {
        some: { propertyId: p, role, OR: [{ outletId: null }, { outletId: oid }] },
      },
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}
async function shiftCheck(tx: Tx, p: string, oid: string, id: string, from: string, to: string) {
  const shift = await tx.staffShift.findFirst({
    where: {
      id,
      propertyId: p,
      userId: from,
      outletId: oid,
      status: 'scheduled',
      startsAt: { gt: new Date() },
    },
  });
  check(shift, 'Choose an upcoming scheduled shift.');
  check(
    from !== to && (await people(tx, p, oid, shift.role)).some((u) => u.id === to),
    'Choose a colleague with the same role at this outlet.',
  );
  check(
    !(await tx.staffShift.count({
      where: {
        propertyId: p,
        userId: to,
        status: { not: 'cancelled' },
        startsAt: { lt: shift.endsAt },
        endsAt: { gt: shift.startsAt },
      },
    })),
    'That colleague already has a shift at this time.',
  );
  return shift;
}
async function supplies(db: Tx, p: string, oid: string, hotelWide: boolean) {
  const items = await db.menuItem.findMany({
    where: {
      propertyId: p,
      stockTracked: true,
      isActive: true,
      OR: [
        { outletMenuItems: { some: { outletId: oid } } },
        ...(hotelWide ? [{ outletMenuItems: { none: {} } }] : []),
      ],
    },
    select: { id: true, baseNameI18n: true, sku: true, sourceData: true, stockUnit: true },
    orderBy: { sku: 'asc' },
  });
  return items
    .filter((i) => productCatalogueGroup(i) !== 'services')
    .map((i) => ({ id: i.id, name: text(i.baseNameI18n) + ' · ' + i.sku + ' · ' + i.stockUnit }));
}

@Controller('api/v1/staff/desks/:propertyId')
@UseGuards(JwtAuthGuard)
export class DeskController {
  private readonly dept: Departments;
  constructor(private db: PrismaClient) {
    this.dept = new Departments(db);
  }
  private async context(a: Actor, p: string, page: DeskName) {
    const s = scope(a, p, page);
    const hotel = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: {
        name: true,
        timeZone: true,
        baseCurrency: true,
        outlets: { where: { status: 'active' }, select: { id: true, nameI18n: true } },
      },
    });
    const outlets = hotel.outlets
      .filter((o) => s.eligible(o.id))
      .map((o) => ({ id: o.id, name: text(o.nameI18n) }))
      .sort((x, y) => x.name.localeCompare(y.name));
    allow(outlets.length || s.eligible(''));
    const data: DeskData = {
      property: hotel.name,
      zone: hotel.timeZone,
      today: localToday(hotel.timeZone),
      outlets,
      rows: [],
      mine: a.id,
    };
    return { s, data, ids: outlets.map((o) => o.id), currency: hotel.baseCurrency };
  }
  private async service(a: Actor, p: string, oid: string, s: Scope) {
    // Only dispatch operations use the department lead view. Never modify the authenticated roles.
    const ctx = await this.dept.context(oid, a, s.dispatch(oid) ? p : undefined);
    allow(ctx.pid === p);
    return ctx;
  }
  @Get(':page')
  @DeskTasks()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page', pagePipe) page: DeskName,
    @CurrentUser() a: Actor,
  ) {
    const { data, s, ids, currency } = await this.context(a, p, page);
    const { rows, zone } = data;
    if (page === 'service-dispatch') {
      for (const oid of ids) {
        const ctx = await this.service(a, p, oid, s);
        const tasks = await this.dept.tasks(ctx);
        const crew = ctx.lead && tasks.length ? await this.dept.crew(ctx) : [];
        for (const t of tasks) {
          const late = Date.now() - +(t.requestedFor ?? t.createdAt) > t.minutes * 60000;
          const policy = ctx.list.find((x) => x.team === t.team)!;
          const choices = crew
            .filter(
              (u) =>
                (!policy.members.length || policy.members.includes(u.id)) &&
                u.roleAssignments.some((r) => eligible(r.role, t.team)),
            )
            .map(({ id, name }) => ({ id, name }));
          const route =
            ctx.lead &&
            t.status === 'open' &&
            !t.paid &&
            t.type !== 'bill' &&
            !t.printed &&
            !t.assignedStaffId;
          rows.push({
            id: t.id,
            kind: t.team,
            title: t.locationLabel + ' · ' + t.type,
            detail: [
              t.details,
              t.requestedFor && 'Requested for ' + stamp(t.requestedFor, zone),
              'Target ' + t.minutes + ' min',
            ]
              .filter(Boolean)
              .join(' · '),
            status: t.escalatedAt
              ? 'escalated'
              : late
                ? 'overdue'
                : t.assignedStaffId
                  ? 'assigned'
                  : t.status,
            at: t.createdAt.toISOString(),
            outletId: oid,
            urgent: late || !!t.escalatedAt || !!t.reviewAt,
            previous: t.assignedStaffId ?? undefined,
            who:
              crew.find((u) => u.id === t.assignedStaffId)?.name ??
              (t.assignedStaffId ? 'Assigned' : 'Unassigned'),
            choices,
            teams: ctx.list.map((x) => x.team).filter((x) => x !== t.team && x !== 'cashier'),
            commands: [
              ...(ctx.lead && !t.reviewAt ? ['assign'] : []),
              ...(route ? ['route'] : []),
              ...(!t.escalatedAt ? ['escalate'] : []),
            ],
          });
        }
      }
    } else if (page === 'stock-requests') {
      data.products = {};
      for (const id of ids) data.products[id] = await supplies(this.db, p, id, s.has(''));
      const docs = await this.db.$queryRaw<
        {
          id: string;
          ref: string;
          item: string;
          state: string;
          destination: string;
          author: string;
          created: Date;
          data: { qty: string; note: string };
          name: string;
        }[]
      >`select d.id, 'ST-'||d.number as ref, d.item,d.state,d.destination,d.author,d.created,d.data,u.name from store_documents d left join users u on u.id=d.author where property_id=${p} and kind='Transfer' and d.destination=any(${ids}::text[]) and (author=${a.id} or destination=any(${ids.filter((id) => s.lead(id) || s.task('supplies.review') || s.task('stock.manage'))}::text[])) order by created desc limit 500`;
      for (const d of docs)
        rows.push({
          id: d.id,
          kind: 'Transfer ' + d.ref,
          title:
            d.data.qty +
            ' × ' +
            (data.products[d.destination].find((i) => i.id === d.item)?.name ?? 'Archived product'),
          who: d.name,
          detail: d.data.note,
          at: d.created.toISOString(),
          outletId: d.destination,
          status: d.state,
          href:
            s.lead(d.destination) || s.task('stock.manage')
              ? '/management/stock-documents?document=' + d.id + '&propertyId=' + p
              : undefined,
        });
    } else if (page === 'approvals') await this.approvals(p, a, s, ids, currency, rows);
    else if (page === 'notifications') await this.notifications(p, a, s, ids, rows);
    else {
      const hand = page === 'shift-handover';
      if (hand) {
        data.people = {};
        for (const oid of ids)
          data.people[oid] = (await people(this.db, p, oid)).filter((x) => x.id !== a.id);
      } else {
        data.shifts = [];
        const shifts = await this.db.staffShift.findMany({
          where: {
            propertyId: p,
            userId: a.id,
            outletId: { in: ids },
            startsAt: { gt: new Date() },
            status: 'scheduled',
          },
          orderBy: { startsAt: 'asc' },
        });
        for (const sh of shifts)
          data.shifts.push({
            id: sh.id,
            name: stamp(sh.startsAt, zone) + ' – ' + stamp(sh.endsAt, zone) + ' · ' + sh.role,
            outletId: sh.outletId!,
            people: (await people(this.db, p, sh.outletId!, sh.role)).filter((x) => x.id !== a.id),
          });
      }
      const limited = !hand && limitedManager(a, p);
      const items = await this.db.$queryRaw<
        (Item & { creator: string; target?: string })[]
      >`select d.*, u.name creator,v.name target from staff_desk_items d join users u on u.id=d.author left join users v on v.id=d.assignee where d.property_id=${p} and outlet_id=any(${ids}::text[]) and (kind='handover')=${hand}
      and (not ${limited} or author=${a.id} or assignee=${a.id} or not exists (
        select 1 from role_assignments ra where ra."propertyId"=${p} and ra."userId" in (d.author,d.assignee)
        and ra.role <> all(${gmStaffRoles}::text[])))
      and (not guest_complaint or author=${a.id} or assignee=${a.id} or outlet_id=any(${ids.filter(s.manage)}::text[])) and (${hand} or author=${a.id} or assignee=${a.id} or outlet_id=any(${ids.filter(s.review)}::text[])) order by (d.status in ('open','pending','offered','acknowledged')) desc,d.updated desc limit 500`;
      for (const d of items)
        rows.push({
          id: d.id,
          kind: d.guest_complaint ? 'guest_complaint' : d.kind,
          title: d.title,
          who: d.creator + (d.target ? ' → ' + d.target : ''),
          detail: d.note,
          status: d.status,
          urgent: d.urgent && d.status !== 'resolved',
          at: d.updated.toISOString(),
          outletId: d.outlet_id,
          commands: commands(d, s, a.id),
          revision: d.revision,
          history: d.history,
        });
    }
    return data;
  }
  private async approvals(
    p: string,
    a: Actor,
    s: Scope,
    ids: string[],
    currency: string,
    rows: DeskRow[],
  ) {
    const read = s.task('approvals.review');
    const money = (n: number, c = currency) =>
      new Intl.NumberFormat('en-NG', { style: 'currency', currency: c }).format(n / 100);
    const requests = await this.db.managerActionRequest.findMany({
      where: {
        propertyId: p,
        status: 'pending',
        order: { outletId: { in: ids.filter((id) => s.lead(id) || read) } },
      },
      include: { order: { select: { number: true, outletId: true, currency: true } } },
    });
    for (const d of requests)
      rows.push({
        id: d.id,
        kind: 'Order',
        title: '#' + d.order.number + ' · ' + d.action,
        detail: money(d.amountMinor, d.order.currency) + ' · ' + d.reason,
        status: d.requestedBy === a.id ? 'awaiting colleague' : 'pending',
        at: d.requestedAt.toISOString(),
        outletId: d.order.outletId,
        href: s.lead(d.order.outletId)
          ? '/manager?request=' + d.id + '&outletId=' + d.order.outletId
          : undefined,
      });
    if (s.has('', 'accountant', ...deskLeads) || read) {
      const expenses = await this.db.expense.findMany({
        where: { propertyId: p, status: 'submitted' },
      });
      for (const d of expenses)
        rows.push({
          id: d.id,
          kind: 'Expense',
          title: d.reference || 'Expense submission',
          detail: money(d.amountMinor, d.currency) + ' · ' + d.remarks,
          status: d.submittedBy === a.id ? 'awaiting colleague' : 'submitted',
          at: (d.submittedAt ?? d.createdAt).toISOString(),
          outletId: d.outletId ?? undefined,
          href: s.has('', 'accountant', ...deskLeads)
            ? '/finance?expense=' +
              d.id +
              '&propertyId=' +
              p +
              '&incurred=' +
              d.incurredOn.toISOString().slice(0, 10)
            : undefined,
        });
    }
    const { rights } = await breakfastAccess(this.db, p, a.id, a.roles);
    if ((rights.view && (rights.approve || rights.correct)) || read) {
      const rooms = await this.db.$queryRaw<
        { room: string; number: string; day: string; updated: Date; pending: number }[]
      >`select r.id room,r.number,b."serviceDate"::text AS "day",b."updatedAt" updated,count(*)::int pending from breakfast_register b join rooms r on r.id=b."roomId",lateral jsonb_array_elements(b.entries) e where b."propertyId"=${p} and ((${read || rights.approve} and e->>'status'='pending') or (${read || rights.correct} and e ? 'correction')) group by 1,2,3,4`;
      for (const r of rooms)
        rows.push({
          id: r.day + r.room,
          kind: 'Breakfast',
          title: 'Room ' + r.number + ' · ' + r.day,
          detail: 'Guests awaiting review · ' + r.pending,
          status: 'pending',
          at: r.updated.toISOString(),
          href: rights.view
            ? '/breakfast?propertyId=' + p + '&day=' + r.day + '&room=' + r.room
            : undefined,
        });
    }
    const operator = s.task('stock.manage');
    if (
      operator ||
      s.has('', 'accountant', 'group_admin', 'property_admin') ||
      ids.some((id) => s.has(id, 'manager'))
    ) {
      for (const d of await storeReviews(this.db, p, a, operator))
        rows.push({
          id: d.id,
          kind: 'Inventory',
          title: d.ref + ' · ' + d.kind,
          detail: d.actions.join(' · '),
          at: d.at,
          status: d.state,
          href: '/management/stock-documents?document=' + d.id + '&propertyId=' + p,
        });
    }
    rows.sort((x, y) => x.at.localeCompare(y.at));
  }
  private async notifications(p: string, a: Actor, s: Scope, ids: string[], rows: DeskRow[]) {
    const reports = await this.db.reportNotification.findMany({
      where: { propertyId: p, userId: a.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    for (const r of reports)
      rows.push({
        id: 'report:' + r.id,
        title: r.title,
        detail: r.body,
        kind: 'Report',
        status: r.readAt ? 'read' : 'unread',
        at: r.createdAt.toISOString(),
        href: '/reports?runId=' + r.runId,
      });
    const visible = ids.filter(
      (id) =>
        s.has(id, ...deskLeads, 'kitchen', 'bar', 'waiter', 'runner') || s.task('orders.read', id),
    );
    const orders = await this.db.order.findMany({
      where: {
        propertyId: p,
        outletId: { in: visible },
        isSynthetic: false,
        placedAt: { lte: new Date() },
      },
      select: {
        id: true,
        number: true,
        status: true,
        outletId: true,
        placedAt: true,
        readyAt: true,
        mobileAlertReads: { where: { userId: a.id }, select: { kind: true } },
      },
      orderBy: { placedAt: 'desc' },
      take: 250,
    });
    for (const o of orders) {
      const oid = o.outletId,
        full = s.lead(oid) || s.task('orders.read', oid);
      const kinds = [
        ...(full || s.has(oid, 'waiter', 'kitchen', 'bar') ? ['placed'] : []),
        ...(o.readyAt && (full || s.has(oid, 'waiter', 'runner')) ? ['ready'] : []),
      ];
      for (const kind of kinds)
        rows.push({
          id: 'order:' + o.id + ':' + (kind === 'placed' ? 'new' : 'ready'),
          outletId: oid,
          kind: 'Order',
          title: '#' + o.number + (kind === 'placed' ? ' placed' : ' ready'),
          detail: 'Current status · ' + o.status,
          status: o.mobileAlertReads.some((r) => r.kind === kind) ? 'read' : 'unread',
          at: (kind === 'placed' ? o.placedAt : o.readyAt!).toISOString(),
          href: full
            ? '/all-orders?order=' + encodeURIComponent(o.number) + '&propertyId=' + p
            : s.has(oid, 'runner', 'waiter')
              ? '/runner'
              : '/kds',
        });
    }
    const activity = await this.db.$queryRaw<
      Item[]
    >`select * from staff_desk_items where property_id=${p} and outlet_id=any(${ids}::text[]) and (author=${a.id} or assignee=${a.id}) order by updated desc limit 100`;
    for (const d of activity)
      rows.push({
        id: 'team:' + d.id + ':' + d.revision,
        outletId: d.outlet_id,
        kind: 'Team',
        title: d.title,
        detail: d.kind + ' · ' + d.status,
        status: 'unread',
        at: d.updated.toISOString(),
        href:
          '/' +
          (d.kind === 'handover' ? 'shift-handover' : 'my-shifts') +
          '?record=' +
          d.id +
          '&propertyId=' +
          p,
      });
    const seen = await this.db.$queryRaw<
      { item: string }[]
    >`select item from staff_desk_reads where property_id=${p} and staff=${a.id} and item=any(${rows.map((d) => d.id)}::text[])`;
    const read = new Set(seen.map((d) => d.item));
    for (const row of rows) if (read.has(row.id)) row.status = 'read';
    rows.sort((x, y) => y.at.localeCompare(x.at));
  }
  @Post(':page')
  @DeskTasks()
  async write(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page', pagePipe) page: DeskName,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(deskCommand)) b: Command,
  ) {
    const { s, data, ids } = await this.context(a, p, page);
    if (b.action === 'read') {
      allow(page === 'notifications');
      const visible: DeskRow[] = [];
      await this.notifications(p, a, s, ids, visible);
      const accepted = visible.filter((d) => b.ids.includes(d.id));
      await this.db.$transaction(async (tx) => {
        await tx.reportNotification.updateMany({
          where: {
            userId: a.id,
            propertyId: p,
            id: { in: accepted.filter((d) => d.kind === 'Report').map((d) => d.id.slice(7)) },
            readAt: null,
          },
          data: { readAt: new Date() },
        });
        await tx.$executeRaw`insert into staff_desk_reads(property_id,staff,item) select ${p},${a.id},unnest(${accepted.map((d) => d.id)}::text[]) on conflict do nothing`;
        const marks = accepted
          .filter((d) => d.kind === 'Order')
          .map((d) => ({
            userId: a.id,
            outletId: d.outletId!,
            orderId: d.id.split(':')[1],
            kind: d.id.endsWith(':ready') ? 'ready' : 'placed',
          }));
        if (marks.length)
          await tx.mobileAlertRead.createMany({ data: marks, skipDuplicates: true });
      });
      return { count: accepted.length };
    }
    const oid = b.outlet;
    allow(ids.includes(oid));
    if (b.action === 'assign' || b.action === 'route' || b.action === 'escalate') {
      allow(page === 'service-dispatch');
      const ctx = await this.service(a, p, oid, s);
      if (b.action === 'assign') return this.dept.assign(ctx, b.id, b.assignee, b.previous);
      if (b.action === 'route') return this.dept.decision(ctx, b.id, 'route', b.team);
      const job = await this.dept.one(ctx, b.id);
      return this.db.$transaction(async (tx) => {
        check(
          await tx.$executeRaw`update service_requests set "escalatedAt"=now(),"updatedAt"=now() where id=${b.id} and "outletId"=${oid} and coalesce(routed,"serviceTeam")=${job.team} and status in ('open','claimed') and "escalatedAt" is null`,
        );
        await tx.$executeRaw`insert into service_alerts(request,kind)values(${b.id},'overdue')`;
        await audit(tx, p, a, b.id, b.action);
        return { id: b.id };
      });
    }
    if (b.action === 'supply') {
      check(b.note.length <= 160, 'Keep the stock request note within 160 characters.');
      allow(page === 'stock-requests');
      check(
        (await supplies(this.db, p, oid, s.has(''))).some((x) => x.id === b.item),
        'Select a tracked item supplied to this outlet.',
      );
      // Only construct a new transfer request. No command, source, state or approval comes from the client.
      const source = s.has('') ? { source: 'shared' } : { fromStore: 'shared' };
      return storeWrite(
        this.db,
        p,
        a,
        true,
        storeCommand.parse({
          action: 'Transfer',
          request: b.request,
          values: { ...source, item: b.item, destination: oid, qty: String(b.qty), note: b.note },
        }),
      );
    }
    allow(page === 'my-shifts' || page === 'shift-handover');
    return this.db.$transaction(
      async (tx) => {
        if ('request' in b) {
          const hand = b.action === 'handover';
          allow(hand === (page === 'shift-handover'));
          const assignee = 'assignee' in b ? (b.assignee ?? null) : null;
          if (assignee)
            allow(assignee !== a.id && (await people(tx, p, oid)).some((u) => u.id === assignee));
          let start: Date | null = null,
            end: Date | null = null,
            shift: string | null = null;
          if (hand) {
            const duty = await tx.staffShift.findFirst({
              where: {
                propertyId: p,
                userId: a.id,
                status: { not: 'cancelled' },
                startsAt: { lte: new Date() },
                endsAt: { gt: new Date() },
                OR: [{ outletId: oid }, { outletId: null }],
              },
              orderBy: { startsAt: 'desc' },
              select: { id: true },
            });
            shift = duty?.id ?? null;
          } else if (b.action === 'swap') {
            const sh = await shiftCheck(tx, p, oid, b.shift, a.id, b.assignee);
            start = sh.startsAt;
            end = sh.endsAt;
            shift = sh.id;
          } else if ('start' in b) {
            try {
              const parse = (v: string) =>
                new Date(
                  Temporal.PlainDateTime.from(v).toZonedDateTime(data.zone, {
                    disambiguation: 'reject',
                  }).epochMilliseconds,
                );
              start = parse(b.start);
              end = parse(b.end);
            } catch {
              throw new BadRequestException('Check the local time at this hotel.');
            }
            check(start < end && end > new Date(), 'Choose a time range ending in the future.');
          }
          const title =
            b.action === 'handover'
              ? b.title
              : stamp(start!, data.zone) + ' – ' + stamp(end!, data.zone);
          const status = hand ? 'open' : shift ? 'offered' : 'pending';
          check(
            await tx.$executeRaw`insert into staff_desk_items(id,property_id,outlet_id,kind,author,assignee,title,note,urgent,status,starts,ends,shift_id,guest_complaint)values(${b.request},${p},${oid},${b.action},${a.id},${assignee},${title},${b.note},${b.action === 'handover' && b.urgent},${status},${start},${end},${shift},${b.action === 'handover' && !!b.complaint}) on conflict do nothing`,
            'Already submitted. Check the open requests.',
          );
          await audit(
            tx,
            p,
            a,
            b.request,
            b.action === 'handover' && b.complaint ? 'complaint.created' : b.action,
          );
          return { id: b.request };
        }
        const [item] = await tx.$queryRaw<
          Item[]
        >`select * from staff_desk_items where id=${b.id} and property_id=${p} and outlet_id=${oid} for update`;
        allow(item && (item.kind === 'handover') === (page === 'shift-handover'));
        allow(
          !item.guest_complaint || item.author === a.id || item.assignee === a.id || s.manage(oid),
        );
        if (
          limitedManager(a, p) &&
          (b.action === 'approve' || (b.action === 'decline' && item.status === 'pending'))
        ) {
          const participants = [item.author, ...(item.assignee ? [item.assignee] : [])];
          const eligibleCount = await tx.user.count({
            where: {
              id: { in: participants },
              status: 'active',
              roleAssignments: {
                some: { propertyId: p, role: { in: gmStaffRoles } },
                none: { propertyId: p, role: { notIn: gmStaffRoles } },
              },
            },
          });
          allow(eligibleCount === participants.length);
        }
        check(item.revision === b.revision);
        allow(commands(item, s, a.id).includes(b.action));
        if (['comment', 'resolve', 'reopen', 'decline'].includes(b.action))
          check(b.note.trim().length >= 3, 'Add a brief note.');
        if (item.kind === 'swap' && ['accept', 'approve'].includes(b.action)) {
          const sh = await shiftCheck(tx, p, oid, item.shift_id!, item.author, item.assignee!);
          check(+sh.startsAt === +item.starts! && +sh.endsAt === +item.ends!);
          if (b.action === 'approve')
            await tx.staffShift.update({
              where: { id: sh.id, updatedAt: sh.updatedAt },
              data: { userId: item.assignee! },
            });
        }
        const status = {
          comment: item.status,
          resolve: 'resolved',
          reopen: 'open',
          acknowledge: 'acknowledged',
          accept: 'pending',
          withdraw: 'withdrawn',
          approve: 'approved',
          decline: 'declined',
        }[b.action];
        const event = {
          action: b.action,
          note: b.note,
          name: a.name,
          at: new Date().toISOString(),
        };
        await tx.$executeRaw`update staff_desk_items set status=${status},updated=now(),revision=revision+1,history=history||${JSON.stringify([event])}::jsonb where id=${b.id}`;
        await audit(tx, p, a, b.id, item.guest_complaint ? 'complaint.' + b.action : b.action);
        return { id: b.id };
      },
      { isolationLevel: 'Serializable' },
    );
  }
}
