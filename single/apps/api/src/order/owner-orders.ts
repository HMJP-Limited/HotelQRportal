import { timedBill, orderClock } from '../finance/bill-balance.js';
import { randomUUID } from 'node:crypto';
import { directorScope } from '../manager/director-policy.js';
import { isDeepStrictEqual } from 'node:util';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AssistedDraftSchema, ASSISTED_ORDER_ROLES, type AssistedDraft } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { dateWindow, localToday } from '../reports/report-calendar.js';
import { OrderService } from './order.service.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';

type Tx = Prisma.TransactionClient;
type CheckoutVat = { taxMinor: number; appliedVatRate: string | null };
const uuid = z.string().uuid();
const money = z.number().int().min(0).max(2147483647);
const purpose = {
  beneficiary: uuid,
  purpose: z.enum(['Personal meal', 'Business hospitality']),
  occasion: z.string().trim().max(160),
  guests: z.number().int().min(1).max(500),
};
const reason = z.string().trim().min(3).max(400);
export const request = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('account'),
    user: uuid,
    operation: z.enum(['add', 'remove', 'enable', 'disable']),
    reason,
    revision: money,
  }),
  z
    .object({
      action: z.literal('policy'),
      perOrder: money,
      daily: money,
      directors: z.array(uuid).max(100),
      revision: money,
    })
    .strict(),
  z
    .object({
      action: z.literal('request'),
      id: uuid,
      ...purpose,
      expected: money,
      draft: AssistedDraftSchema,
      replaces: uuid.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('convert'),
      id: uuid,
      ...purpose,
      guestOrder: uuid,
      financialRevision: z.number().int().positive().optional(),
      reason,
      expected: money,
    })
    .strict(),
  z
    .object({
      action: z.literal('decide'),
      id: uuid,
      revision: money,
      decision: z.enum([
        'confirm',
        'release',
        'reject',
        'correct',
        'personal',
        'cover',
        'waste',
        'stop',
        'reassign',
      ]),
      reason: reason.optional(),
      method: z.enum(['manual_pos', 'manual_transfer', 'cash_on_delivery']).optional(),
      beneficiary: uuid.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('bulkReassign'),
      source: uuid,
      beneficiary: uuid,
      reason,
      orders: z
        .array(z.object({ id: uuid, revision: z.number().int().positive() }).strict())
        .min(2)
        .max(100),
    })
    .strict(),
  z.strictObject({
    action: z.literal('monthlyCap'),
    user: uuid,
    limit: money.nullable(),
    revision: money,
    reason,
  }),
]);
type Input = z.infer<typeof request>;
type RecordRow = {
  id: string;
  property_id: string;
  outlet_id: string;
  creator: string;
  beneficiary: string;
  order_id: string | null;
  state: string;
  revision: number;
  amount: number;
  exception_by: string | null;
  exception_at: Date | null;
  created: Date;
  changed: Date;
  history: unknown[];
  snapshot: {
    draft?: AssistedDraft;
    charges?: { service: number; vat: number };
    checkoutVat?: CheckoutVat;
    purpose: string;
    occasion: string;
    guests: number;
    destination: string;
    lines: unknown[];
    outlet: string;
    name: string;
    creatorName: string;
    adminCreator?: string;
    source?: string;
    breakfastRevision?: number;
  };
};
import {
  type Policy,
  supervisor,
  finance,
  role,
  policy,
  transferRoles,
} from './executive-access.js';
const closed = ['cancelled', 'voided', 'expired'];
function allowed(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('You cannot perform this action.');
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ConflictException(message);
}
const event = (a: Actor, action: string, reason?: string) => ({
  at: new Date().toISOString(),
  actor: a.id,
  name: a.name,
  action,
  reason,
});
async function directory(tx: Tx, p: string, config: Policy, all = false) {
  const director = {
    roleAssignments: {
      some: { propertyId: p, role: 'director' },
      none: { propertyId: p, role: { not: 'director' } },
    },
  };
  return tx.user.findMany({
    where: {
      status: 'active',
      roleAssignments: { some: { propertyId: p } },
      ...(!all
        ? {
            id: { notIn: [...config.disabled, ...config.removed] },
            OR: [
              director,
              { id: { in: config.directors } },
              { roleAssignments: { some: { propertyId: p, role: 'group_admin', outletId: null } } },
            ],
          }
        : {}),
    },
    select: { id: true, name: true, employeeNumber: true },
    orderBy: { name: 'asc' },
  });
}
async function executiveOutlet(tx: Tx, p: string, userId: string, site: string) {
  const roles = await tx.roleAssignment.findMany({
    where: { userId, propertyId: p, role: 'director' },
  });
  return !roles.length || roles.some((r) => !r.outletId || r.outletId === site);
}
async function lock(tx: Tx, p: string) {
  await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
}
async function allowances(tx: Tx, p: string, when?: Date) {
  return tx.$queryRaw<{ id: string; ceiling: number | null; used: number }[]>`
 WITH period AS (
 SELECT date_trunc('month',coalesce(${when ?? null}::timestamptz,now()) AT TIME ZONE "timeZone") AS m,"timeZone" AS tz FROM properties WHERE id=${p}
 ), totals AS (
 SELECT r.beneficiary, SUM(r.amount)::float8 AS used FROM active_owner_orders r CROSS JOIN period
 LEFT JOIN orders o ON o.id=r.order_id
 WHERE r.property_id=${p} AND r.created >= (m AT TIME ZONE tz) AND r.created < ((m+interval '1 month') AT TIME ZONE tz)
 AND r.state NOT IN ('personal','rejected','replaced','correction','waste')
 AND (o.status IS NULL OR o.status NOT IN ('cancelled','voided','expired','refunded'))
 GROUP BY r.beneficiary)
 SELECT COALESCE(c.beneficiary,t.beneficiary) AS id,c.cap_minor AS ceiling,COALESCE(t.used,0)::float8 AS used FROM
 (SELECT * FROM executive_monthly_caps WHERE property_id=${p}) c FULL JOIN totals t USING(beneficiary)`;
}
async function reserveMonthly(tx: Tx, p: string, id: string, amount: number, when?: Date) {
  // Force overlapping serializable transactions on the same capped account to retry.
  const changed =
    await tx.$executeRaw`UPDATE executive_monthly_caps SET cap_minor=cap_minor WHERE property_id=${p} AND beneficiary=${id}`;
  if (!changed) return;
  const balance = (await allowances(tx, p, when)).find((x) => x.id === id)!;
  const left = Math.max(0, balance.ceiling! - balance.used);
  check(
    amount <= left,
    'Monthly executive cap exceeded. Remaining for this order month: ₦' + (left / 100).toFixed(2),
  );
}

async function cap(tx: Tx, p: string, amount: number) {
  const cfg = await policy(tx, p);
  const hotel = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true },
  });
  const day = localToday(hotel.timeZone);
  const { start, end } = dateWindow(day, day, hotel.timeZone);
  const [used] = await tx.$queryRaw<
    { n: bigint }[]
  >`SELECT coalesce(sum(amount),0) AS n FROM active_owner_orders WHERE property_id=${p} AND exception_at>=${start} AND exception_at<${end}`;
  check(
    cfg.perOrder > 0 &&
      cfg.daily > 0 &&
      amount <= cfg.perOrder &&
      Number(used!.n) + amount <= cfg.daily,
    'Exception disabled or limit exceeded. Wait for confirmation.',
  );
}
async function record(tx: Tx, p: string, a: Actor, id: string, action: string, reason?: string) {
  await tx.auditLog.create({
    data: {
      actorId: a.id,
      actorType: 'staff',
      propertyId: p,
      action: 'owner_order.' + action,
      targetType: 'owner_order',
      targetId: id,
      reason,
    },
  });
}
async function subject(tx: Tx, p: string, id: string) {
  const user = await tx.user.findFirst({
    where: { id, status: 'active' },
    select: {
      jobTitle: true,
      id: true,
      name: true,
      email: true,
      propertyId: true,
      roleAssignments: {
        where: { propertyId: p, OR: [{ scope: null }, { scope: { not: 'unassigned' } }] },
        select: { outletId: true, propertyId: true, role: true },
      },
    },
  });
  allowed(user);
  return {
    ...user,
    supervisor: /\bsupervisor\b/i.test(user.jobTitle ?? ''),
    roles: user.roleAssignments.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
  };
}
async function find(tx: Tx, p: string, id: string) {
  const [row] = await tx.$queryRaw<
    RecordRow[]
  >`SELECT * FROM active_owner_orders WHERE property_id=${p} AND id=${id}`;
  allowed(row);
  return row;
}

// Check scope before returning any order details. Repeat the checks under lock on conversion.
// A cashier can propose an executive breakfast. It stays a collectible bill until
// the beneficiary or an authorised reviewer accepts it under the executive policy.
export async function breakfastBeneficiaries(tx: Tx, p: string, a: Actor, site: string) {
  const admin = role(a, p, ['group_admin']);
  const people = await directory(tx, p, await policy(tx, p));
  const sites = await tx.roleAssignment.findMany({
    where: { propertyId: p, role: 'director', userId: { in: people.map((x) => x.id) } },
    select: { userId: true, outletId: true },
  });
  return people
    .filter((u) => {
      const scope = sites.filter((x) => x.userId === u.id);
      return (
        (admin || u.id !== a.id) &&
        (!scope.length || scope.some((x) => !x.outletId || x.outletId === site))
      );
    })
    .map(({ id, name }) => ({ id, name }));
}
async function acceptBreakfast(
  tx: Tx,
  p: string,
  order: string,
  amount: number,
  site: string,
  revision: number,
) {
  await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${order} AND "propertyId"=${p} FOR UPDATE`;
  const changed = await tx.order.updateMany({
    where: {
      id: order,
      propertyId: p,
      outletId: site,
      status: 'completed',
      isSynthetic: false,
      idempotencyKey: { startsWith: 'breakfast:' + p + ':' },
      financialRevision: revision,
      totalMinor: amount,
      paymentMethod: { in: ['manual_pos', 'manual_transfer'] },
      payments: { none: {} },
      cashCollections: { none: {} },
      cashMovements: { none: {} },
      cashPayouts: { none: {} },
      managerActions: { none: {} },
      pmsPostings: { none: {} },
      firsRecords: { none: {} },
      diningCheckId: null,
    },
    data: {
      paymentMethod: 'owner_internal',
      taxMinor: 0,
      appliedVatRate: '0',
      trackCashCollection: false,
      transferAccount: Prisma.DbNull,
      posCollection: null,
      financialRevision: { increment: 1 },
      revision: { increment: 1 },
    },
  });
  check(changed.count === 1, 'Breakfast was already paid or changed. Review the original bill.');
}
export async function executiveBreakfast(
  tx: Tx,
  p: string,
  a: Actor,
  site: string,
  id: string,
  order: string,
  beneficiary: string,
  reason: string,
) {
  await lock(tx, p);
  const admin = role(a, p, ['group_admin']);
  if (admin) allowed(role(await subject(tx, p, a.id), p, ['group_admin']));
  const person = (await breakfastBeneficiaries(tx, p, a, site)).find((u) => u.id === beneficiary);
  allowed(person);
  const q = await tx.order.findFirstOrThrow({
    where: { id: order, propertyId: p, outletId: site, createdByStaff: a.id },
    include: { room: true, outlet: true, items: true },
  });
  const snapshot: RecordRow['snapshot'] = {
    breakfastRevision: q.financialRevision,
    checkoutVat: { taxMinor: q.taxMinor, appliedVatRate: q.appliedVatRate },
    lines: q.items.map((i) => ({
      name: (i.menuItemSnapshot as { name: string }).name,
      qty: i.quantity,
      amount: i.linePriceMinor,
    })),
    charges: { vat: 0, service: 0 },
    purpose: 'Personal meal',
    occasion: reason,
    guests: 1,
    destination: 'Room ' + q.room?.number,
    source: q.number,
    name: person.name,
    creatorName: a.name,
    adminCreator: admin ? a.id : undefined,
    outlet: (q.outlet.nameI18n as { en: string }).en || 'Rooms',
  };
  if (admin) await acceptBreakfast(tx, p, order, q.totalMinor, site, q.financialRevision);
  const state = admin ? 'approved' : 'requested';
  const history = [
    {
      ...event(a, admin ? 'confirm' : 'request', reason),
      state,
      ...(admin ? { authority: 'group_admin' } : {}),
    },
  ];
  await reserveMonthly(tx, p, person.id, q.totalMinor);
  await tx.$executeRaw`INSERT INTO owner_orders(id,property_id,outlet_id,creator,beneficiary,order_id,state,amount,snapshot,history) VALUES(${id},${p},${site},${a.id},${person.id},${order},${state},${q.totalMinor},${JSON.stringify(snapshot)}::jsonb,${JSON.stringify(history)}::jsonb)`;
  await record(tx, p, a, id, admin ? 'confirm' : 'request', reason);
}

export async function conversionBill(
  tx: Tx,
  p: string,
  a: Actor,
  match: Pick<Prisma.OrderWhereInput, 'id' | 'number'>,
) {
  const all = role(a, p, supervisor);
  const outlets = a.roles
    .filter((r) => r.propertyId === p && r.outletId && role(a, p, supervisor, r.outletId))
    .map((r) => r.outletId!);
  allowed(all || outlets.length > 0);
  return eligibleExecutiveBill(tx, p, match, all ? {} : { outletId: { in: outlets } });
}

export async function eligibleExecutiveBill(
  tx: Tx,
  p: string,
  match: Pick<Prisma.OrderWhereInput, 'id' | 'number'>,
  scope: Prisma.OrderWhereInput,
) {
  const matches = await tx.order.findMany({
    where: {
      ...match,
      propertyId: p,
      AND: [scope],
      isSynthetic: false,
      status: { in: ['placed', 'accepted', 'preparing'] },
      guestSessionId: { not: null },
      currency: 'NGN',
      totalMinor: { gt: 0 },
      releaseAt: null,
      scheduledFor: null,
      diningCheckId: null,
      invoiceType: 'b2c',
      loyaltyAccountId: null,
      OR: [{ tipMinor: null }, { tipMinor: 0 }],
      paymentMethod: { in: ['manual_pos', 'manual_transfer', 'cash_on_delivery'] },
      payments: { none: {} },
      cashCollections: { none: {} },
      cashMovements: { none: {} },
      cashPayouts: { none: {} },
      managerActions: { none: { status: { not: 'superseded' } } },
      pmsPostings: { none: {} },
      firsRecords: { none: {} },
      loyaltyEntries: { none: {} },
      deliveryExceptions: { none: {} },
    },
    take: 2,
    include: {
      guestSession: { select: { qrToken: true } },
      items: { where: { status: { notIn: ['cancelled', 'voided'] } } },
      room: true,
      table: true,
      outlet: { select: { nameI18n: true } },
    },
  });
  const q = matches[0];
  check(
    matches.length === 1 && q && !q.idempotencyKey?.startsWith('breakfast:'),
    'Choose one open, completely unpaid order in your outlet. Shared checks, breakfast, scheduled and adjusted orders are excluded.',
  );
  check(
    !(await tx.businessDay.findFirst({
      where: {
        outletId: q.outletId,
        status: { not: 'open' },
        openedAt: { lte: q.placedAt },
        closedAt: { gte: q.placedAt },
      },
      select: { id: true },
    })),
    'This business day is closed. Contact Finance.',
  );
  const conflicts = await tx.$queryRaw<{ id: string }[]>`
    SELECT order_id AS id FROM active_owner_orders WHERE order_id=${q.id}
    UNION ALL SELECT "orderId" FROM transaction_reviews WHERE "orderId"=${q.id} AND status='pending'
    UNION ALL SELECT "originalId" FROM order_links WHERE "originalId"=${q.id} OR "duplicateId"=${q.id}
    UNION ALL SELECT "orderId" FROM breakfast_actions WHERE "orderId"=${q.id}
    UNION ALL SELECT r.id FROM audit_logs r WHERE r."targetId"=${q.id} AND r.action='pos.amount.requested'
      AND NOT EXISTS (SELECT 1 FROM audit_logs f WHERE f."targetId"=r."targetId" AND f.action='pos.terminal.final'
        AND f.after->>'key'=r.after->>'key') LIMIT 1`;
  check(
    !conflicts.length,
    'Check linked orders, owner records and outstanding payment or approval requests before converting.',
  );
  return q;
}

@Controller(['api/v1/staff/owner-orders/:propertyId', 'api/v1/superadmin/owner-orders/:propertyId'])
@UseGuards(JwtAuthGuard)
export class OwnerOrdersController {
  constructor(
    private db: PrismaClient,
    private orders: OrderService,
    private auth: AuthService,
  ) {}
  private access(p: string, a: Actor) {
    allowed(!a.lockedStation && a.roles.some((r) => r.propertyId === p));
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('view') view?: string,
  ) {
    this.access(p, a);
    const reporting = a.roles.some((r) => r.role === 'director')
      ? await directorScope(this.db, p, a.id)
      : null;
    if (reporting)
      allowed(
        reporting.config.grants.includes('register') &&
          ['inbox', 'all', 'history', 'mine'].includes(view ?? ''),
      );
    const hotel = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { name: true, timeZone: true, checkoutMethods: true, baseCurrency: true },
    });
    const zone = hotel.timeZone,
      today = localToday(zone);
    const admin = role(a, p, ['group_admin']);
    const config = await policy(this.db, p);
    const people = await directory(this.db, p, config);
    const selectable = admin ? people : people.filter((u) => u.id !== a.id);
    const creator = a.roles.some(
      (r) =>
        r.propertyId === p &&
        role(a, p, [...ASSISTED_ORDER_ROLES, 'group_admin'], r.outletId ?? undefined),
    );
    const base = {
      today,
      zone,
      hotel: hotel.name,
      actor: a.id,
      methods: hotel.checkoutMethods.filter((m) =>
        ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(m),
      ),
      canSubmit: creator,
      canBenefit:
        people.some((u) => u.id === a.id) &&
        (!reporting || reporting.config.grants.includes('statement')),
      canConvert: a.roles.some(
        (r) => r.propertyId === p && role(a, p, supervisor, r.outletId ?? undefined),
      ),
      people: creator ? selectable : [],
      admin,
    };
    if (view === 'directory') return base;
    if (view === 'accounts') {
      allowed(admin);
      const accounts = await directory(this.db, p, config, true);
      const enabled = new Set(people.map((u) => u.id));
      return {
        ...base,
        entries: [],
        config,
        accounts: accounts.map((u) => ({
          ...u,
          state: enabled.has(u.id)
            ? 'Enabled'
            : config.disabled.includes(u.id)
              ? 'Disabled'
              : 'Available',
        })),
      };
    }
    const allDates = view === 'history';
    const { start, end } = allDates
      ? { start: new Date(0), end: new Date() }
      : dateWindow(from || today, to || from || today, zone);
    const movers = await transferRoles(this.db, p, a);
    const reportRoles = [...movers, ...finance];
    const reportGrants =
      a.grants?.filter((g) => g.propertyId === p && g.tasks.includes('orders.executive_report')) ??
      [];
    const full =
      reporting?.full ?? (role(a, p, reportRoles) || reportGrants.some((g) => !g.outletId));
    const outlets = reporting?.ids ?? [
      ...reportGrants.flatMap((g) => (g.outletId ? [g.outletId] : [])),
      ...a.roles
        .filter((r) => r.propertyId === p && r.outletId && reportRoles.includes(r.role))
        .map((r) => r.outletId!),
    ];
    const rows = await this.db.$queryRaw<
      (RecordRow & { dailyNumber: string | null; number: string | null; status: string | null })[]
    >`
   SELECT r.*,o.number,o."dailyNumber",o.status FROM active_owner_orders r LEFT JOIN active_orders o ON o.id=r.order_id
   WHERE r.property_id=${p} AND (${full} OR r.outlet_id=ANY(${outlets}::text[]) OR (${!reporting} AND (r.creator=${a.id} OR r.beneficiary=${a.id})))
    AND ${allDates ? Prisma.sql`TRUE` : view === 'inbox' ? Prisma.sql`r.state IN ('requested','released','correction','disputed') AND (o.status IS NULL OR o.status NOT IN ('cancelled','expired','voided'))` : Prisma.sql`r.created<${end} AND (r.created>=${start} OR r.changed>=${start} OR r.state IN ('requested','released','disputed','correction'))`}
   ORDER BY r.created DESC`;

    const clocks = new Map(
      (
        await this.db.order.findMany({
          where: {
            propertyId: p,
            id: { in: rows.flatMap((r) => (r.order_id ? [r.order_id] : [])) },
          },
          select: {
            ...timedBill,
            id: true,
            placedAt: true,
            currency: true,
            status: true,
            paymentMethod: true,
            totalMinor: true,
          },
        })
      ).map((o) => [o.id, { placedAt: o.placedAt, ...orderClock(o) }]),
    );
    const directorSites = await this.db.roleAssignment.findMany({
      where: { propertyId: p, role: 'director', userId: { in: selectable.map((u) => u.id) } },
      select: { userId: true, outletId: true },
    });
    const entries = rows.map((r) => {
      const mine = r.beneficiary === a.id,
        own = r.creator === a.id;
      const manager = admin || (role(a, p, supervisor, r.outlet_id) && !mine && !own);
      const review =
        admin || (role(a, p, finance, r.outlet_id) && !mine && !own && a.id !== r.exception_by);
      const elapsed = Date.now() - r.changed.getTime();
      const cancelled = closed.includes(r.status ?? '');
      const fulfilled = ['delivered', 'completed', 'completed_with_comp'].includes(r.status ?? '');
      const state = cancelled
        ? 'cancelled'
        : r.state === 'approved' && fulfilled
          ? 'covered'
          : r.state;
      const actions: string[] = [];
      const reassignTo =
        admin || (!cancelled && !mine && role(a, p, movers, r.outlet_id))
          ? selectable
              .filter((u) => {
                const assignments = directorSites.filter((s) => s.userId === u.id);
                return (
                  u.id !== r.beneficiary &&
                  (admin || u.id !== r.creator) &&
                  (!assignments.length ||
                    assignments.some((s) => !s.outletId || s.outletId === r.outlet_id))
                );
              })
              .map((u) => u.id)
          : [];
      if (!cancelled) {
        if (
          (mine || (admin && state !== 'requested')) &&
          (admin || !own) &&
          people.some((u) => u.id === r.beneficiary) &&
          ['requested', 'released'].includes(state)
        )
          if (state === 'requested' && r.snapshot.breakfastRevision !== undefined)
            actions.push('confirm', 'reject');
          else actions.push('confirm', 'personal', 'correct', 'reject');

        // A proxy confirmation never grants the beneficiary's other choices.
        if (
          admin &&
          !reporting &&
          !mine &&
          !own &&
          state === 'requested' &&
          people.some((u) => u.id === r.beneficiary)
        ) {
          const assignments = directorSites.filter((s) => s.userId === r.beneficiary);
          if (
            !assignments.length ||
            assignments.some((s) => !s.outletId || s.outletId === r.outlet_id)
          )
            actions.push('confirm');
        }
        if (review && state === 'disputed') actions.push('cover', 'waste');
        if (manager && state === 'disputed' && r.status === 'placed') actions.push('stop');
      }
      if (reassignTo.length) actions.push('reassign');
      const { draft: _draft, ...details } = r.snapshot;
      const pendingAt = (cutoff: Date) => {
        if (r.created >= cutoff) return false;
        const events = r.history as { at: string; action: string; state?: string }[];
        const last = events.filter((h) => new Date(h.at) < cutoff).at(-1);
        if (last?.state)
          return ['requested', 'released', 'correction', 'disputed'].includes(last.state);
        return (
          (!!last &&
            ['request', 'convert', 'release', 'reassign', 'correct'].includes(last.action)) ||
          (!!last &&
            last.action === 'reject' &&
            !!r.exception_at &&
            r.exception_at < cutoff &&
            !cancelled)
        );
      };
      const opening = pendingAt(start),
        closing = pendingAt(end) && !cancelled,
        addition = r.created >= start && r.created < end;
      return {
        ...details,
        beneficiaryId: r.beneficiary,
        inReportScope: full || outlets.includes(r.outlet_id),
        opening,
        closing,
        addition,
        id: r.id,
        number: r.number,
        dailyNumber: r.dailyNumber,
        order: r.order_id,
        outletId: r.outlet_id,
        status: r.status,
        state,
        revision: r.revision,
        created: r.created,
        ...(r.order_id ? clocks.get(r.order_id) : {}),
        ...(r.snapshot.draft && { placedAt: r.created }),
        amount: r.amount,
        actions: reporting
          ? actions.filter((x) => ['confirm', 'reject', 'correct', 'reassign'].includes(x))
          : actions,
        reassignTo,
        mine,
        own,
        history: r.history,
        reminder: !['requested', 'released', 'correction', 'disputed'].includes(state)
          ? ''
          : elapsed >= 86400000
            ? 'Finance review overdue'
            : elapsed >= 900000
              ? 'Follow up now'
              : '',
        attention:
          (mine && actions.includes('confirm')) ||
          (own && state === 'correction') ||
          (manager && elapsed >= 900000 && ['requested', 'released'].includes(state)) ||
          (review && (state === 'disputed' || elapsed >= 86400000)),
      };
    });
    return {
      ...base,
      people: creator
        ? selectable
        : selectable.filter((u) => entries.some((e) => e.reassignTo.includes(u.id))),
      canReport: full || outlets.length > 0,
      canOpen:
        creator ||
        full ||
        outlets.length > 0 ||
        people.some((u) => u.id === a.id) ||
        entries.some((e) => e.own),
      entries: entries.filter(
        (r) =>
          allDates ||
          view === 'inbox' ||
          r.addition ||
          r.opening ||
          r.history.some((h) => {
            const t = new Date((h as { at: string }).at);
            return t >= start && t < end;
          }),
      ),
      ...(admin && view === 'policy'
        ? {
            config,
            allowances: await allowances(this.db, p),
            accounts: await directory(this.db, p, config, true),
          }
        : {}),
    };
  }

  @Get('convertible')
  @Header('Cache-Control', 'private, no-store')
  async convertible(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('number') number: string,
  ) {
    this.access(p, a);
    if (typeof number !== 'string' || !number.trim() || number.length > 80)
      throw new BadRequestException('Enter the full order ID.');
    const q = await conversionBill(this.db, p, a, {
      number: { equals: number.trim().replace(/^#/, ''), mode: 'insensitive' },
    });
    return {
      id: q.id,
      number: q.number,
      dailyNumber: q.dailyNumber,
      financialRevision: q.financialRevision,
      totalMinor: q.totalMinor,
      outlet: (q.outlet.nameI18n as { en: string }).en,
      location: q.room ? 'Room ' + q.room.number : q.table ? 'Table ' + q.table.label : 'Pickup',
      items: q.items.map(
        (item) =>
          item.quantity +
          ' × ' +
          String((item.menuItemSnapshot as { name?: string }).name || 'Item'),
      ),
    };
  }

  @Post()
  async change(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(request)) b: Input,
    @Headers('x-step-up-token') token?: string,
  ) {
    this.access(p, a);
    const admin = role(a, p, ['group_admin']);
    if (a.roles.some((r) => r.role === 'director')) {
      allowed(
        b.action === 'bulkReassign' ||
          (b.action === 'decide' &&
            ['confirm', 'reject', 'correct', 'reassign'].includes(b.decision)),
      );
      if (!this.auth.verifyStepUp(token, a.id))
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Verify your Director action with MFA.' },
        });
      const rights = await directorScope(this.db, p, a.id);
      allowed(rights.config.grants.includes('approve'));
      if (b.action === 'bulkReassign') return this.moveBatch(p, a, b);
      const row = await find(this.db, p, b.id);
      allowed(
        (b.decision === 'reassign' || (row.beneficiary === a.id && row.creator !== a.id)) &&
          (rights.full || rights.ids.includes(row.outlet_id)),
      );
      return this.decide(p, a, b);
    }
    if (b.action === 'account' || b.action === 'monthlyCap') {
      allowed(admin);
      if (!this.auth.verifyStepUp(token, a.id))
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Verify the executive account change.' },
        });
      return this.db.$transaction(async (tx) => {
        await lock(tx, p);
        allowed(role(await subject(tx, p, a.id), p, ['group_admin']));
        const prev = await policy(tx, p);
        check(prev.revision === b.revision, 'Accounts changed. Refresh before saving.');
        const person = (await directory(tx, p, prev, true)).find((u) => u.id === b.user);
        allowed(person);
        const active = (await directory(tx, p, prev)).some((u) => u.id === b.user);
        const paused = prev.disabled.includes(b.user);
        if (b.action === 'monthlyCap') {
          allowed(active || paused);
          const before = (await allowances(tx, p)).find((x) => x.id === b.user)?.ceiling ?? null;
          await tx.$executeRaw`INSERT INTO owner_order_policy(property_id,revision,per_order,daily) VALUES(${p},1,0,0) ON CONFLICT(property_id) DO UPDATE SET revision=owner_order_policy.revision+1`;
          if (b.limit === null)
            await tx.$executeRaw`DELETE FROM executive_monthly_caps WHERE property_id=${p} AND beneficiary=${b.user}`;
          else
            await tx.$executeRaw`INSERT INTO executive_monthly_caps(property_id,beneficiary,cap_minor) VALUES(${p},${b.user},${b.limit}) ON CONFLICT(property_id,beneficiary) DO UPDATE SET cap_minor=excluded.cap_minor`;
          await tx.auditLog.create({
            data: {
              actorType: 'staff',
              actorId: a.id,
              propertyId: p,
              targetType: 'user',
              targetId: b.user,
              action: 'executive.monthly_cap',
              reason: b.reason,
              before: { limit: before },
              after: { limit: b.limit },
            },
          });
          return { ok: true };
        }
        check(
          b.operation === 'add'
            ? !active && !paused
            : b.operation === 'enable'
              ? paused
              : b.operation === 'disable'
                ? active
                : active || paused,
          'Check the account status and refresh.',
        );
        const directors = new Set(prev.directors),
          disabled = new Set(prev.disabled),
          removed = new Set(prev.removed);
        if (b.operation === 'remove') {
          directors.delete(b.user);
          disabled.delete(b.user);
          removed.add(b.user);
        } else if (b.operation === 'disable') {
          disabled.add(b.user);
        } else {
          disabled.delete(b.user);
          removed.delete(b.user);
          if (
            b.operation === 'add' ||
            !(await directory(tx, p, { ...prev, disabled: [...disabled] })).some(
              (u) => u.id === b.user,
            )
          )
            directors.add(b.user);
        }
        check(
          directors.size <= 100,
          'The executive list supports up to 100 manually added people.',
        );
        await tx.$executeRaw`INSERT INTO owner_order_policy(property_id,revision,per_order,daily,directors,disabled_accounts,removed_accounts) VALUES(${p},1,0,0,${[...directors]}::text[],${[...disabled]}::text[],${[...removed]}::text[])
        ON CONFLICT(property_id) DO UPDATE SET revision=owner_order_policy.revision+1,directors=excluded.directors,disabled_accounts=excluded.disabled_accounts,removed_accounts=excluded.removed_accounts`;
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: a.id,
            propertyId: p,
            targetType: 'user',
            targetId: b.user,
            action: 'executive.account.' + b.operation,
            reason: b.reason,
            before: { active, paused },
            after: { operation: b.operation, revision: b.revision + 1 },
          },
        });
        return { ok: true };
      });
    }
    if (b.action === 'policy') {
      allowed(admin);
      if (!this.auth.verifyStepUp(token, a.id))
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Verify the owner policy change.' },
        });
      check(
        (!b.perOrder && !b.daily) || (b.perOrder > 0 && b.daily >= b.perOrder),
        'Set both limits, or set both to zero.',
      );
      return this.db.$transaction(async (tx) => {
        await lock(tx, p);
        const prev = await policy(tx, p);
        check(prev.revision === b.revision, 'Settings changed. Refresh first.');
        const accounts = await directory(tx, p, prev, true);
        allowed(
          b.directors.every(
            (id) => prev.directors.includes(id) || accounts.some((u) => u.id === id),
          ),
        );
        await tx.$executeRaw`INSERT INTO owner_order_policy(property_id,revision,per_order,daily,directors) VALUES(${p},1,${b.perOrder},${b.daily},${b.directors}::text[]) ON CONFLICT(property_id) DO UPDATE SET revision=owner_order_policy.revision+1,per_order=excluded.per_order,daily=excluded.daily,directors=excluded.directors`;
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: a.id,
            propertyId: p,
            action: 'owner_order.policy',
            targetType: 'property',
            targetId: p,
            before: { ...prev },
            after: b,
          },
        });
        return { ok: true };
      });
    }
    if (b.action === 'bulkReassign') return this.moveBatch(p, a, b);
    if (b.action === 'decide') return this.decide(p, a, b);
    const converting = b.action === 'convert';
    check(admin || b.beneficiary !== a.id, 'Another member of staff must enter your order.');
    check(
      b.purpose !== 'Business hospitality' || b.occasion.length >= 3,
      'Enter the hospitality occasion.',
    );
    let lines: unknown;
    let charges: RecordRow['snapshot']['charges'];
    if (b.action === 'request') {
      allowed(
        role(a, p, [...ASSISTED_ORDER_ROLES, 'group_admin'], b.draft.outletId) && !b.draft.payment,
      );
      allowed(await this.db.outlet.count({ where: { id: b.draft.outletId, propertyId: p } }));
      const quote = await this.orders.assistedOrder(a, b.draft, { reference: b.id });
      if (
        !('total' in quote) ||
        Number(quote.total) !== b.expected ||
        b.expected <= 0 ||
        quote.currency !== 'NGN'
      )
        throw new BadRequestException('Check the order and current prices.');
      lines = quote.lines;
      charges = { service: Number(quote.serviceCharge), vat: Number(quote.ofWhichVat) };
    }
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        if (admin) allowed(role(await subject(tx, p, a.id), p, ['group_admin']));
        const [prior] = await tx.$queryRaw<
          RecordRow[]
        >`SELECT * FROM active_owner_orders WHERE id=${b.id}`;
        if (prior) {
          check(
            prior.property_id === p &&
              prior.creator === a.id &&
              prior.beneficiary === b.beneficiary &&
              prior.amount === b.expected &&
              prior.snapshot.occasion === b.occasion &&
              prior.snapshot.purpose === b.purpose &&
              prior.snapshot.guests === b.guests &&
              (b.action === 'request'
                ? isDeepStrictEqual(prior.snapshot.draft, b.draft)
                : prior.order_id === b.guestOrder),
            'Reference already used.',
          );
          return { id: b.id };
        }
        const person = (await directory(tx, p, await policy(tx, p))).find(
          (u) => u.id === b.beneficiary,
        );
        allowed(person);
        let checkoutVat: CheckoutVat | undefined;
        let site: string,
          destination: string,
          order: string | null = null,
          source: string | undefined;
        if (b.action === 'convert') {
          await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${b.guestOrder} AND "propertyId"=${p} FOR UPDATE`;
          const q = await conversionBill(tx, p, a, { id: b.guestOrder });
          check(
            q.totalMinor === b.expected &&
              (b.financialRevision === undefined
                ? !q.createdByStaff && q.guestSession?.qrToken !== 'staff-assisted'
                : q.financialRevision === b.financialRevision),
            'The order changed. Reopen it and check the amount.',
          );
          checkoutVat = { taxMinor: q.taxMinor, appliedVatRate: q.appliedVatRate };
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorType: 'staff',
              actorId: a.id,
              action: 'order.converted_to_owner',
              targetType: 'order',
              targetId: q.id,
              reason: b.reason,
              before: {
                method: q.paymentMethod,
                financialRevision: q.financialRevision,
                ...checkoutVat,
              },
              after: {
                method: 'owner_internal',
                ownerOrderId: b.id,
                taxMinor: 0,
                authorizedByAdmin: admin,
                beneficiary: b.beneficiary,
                amount: q.totalMinor,
              },
            },
          });
          // An explicit owner authorization does not spend a supervisor's emergency allowance.
          if (!admin) await cap(tx, p, b.expected);
          site = q.outletId;
          order = q.id;
          source = q.number;
          destination = q.room
            ? 'Room ' + q.room.number
            : q.table
              ? 'Table ' + q.table.label
              : 'Pickup';
          lines = q.items.map((i) => ({
            name: (i.menuItemSnapshot as { name: string }).name,
            qty: i.quantity,
            amount: i.linePriceMinor,
            options: (i.menuItemSnapshot as { modifierDescriptions?: string[] })
              .modifierDescriptions,
          }));
          charges = { service: q.serviceChargeMinor, vat: 0 };
          await tx.order.update({
            where: { id: q.id },
            data: {
              paymentMethod: 'owner_internal',
              taxMinor: 0,
              appliedVatRate: '0',
              trackCashCollection: false,
              transferAccount: Prisma.DbNull,
              posCollection: null,
              financialRevision: { increment: 1 },
              revision: { increment: 1 },
            },
          });
        } else {
          site = b.draft.outletId;
          const d = b.draft.destination;
          destination =
            d.kind === 'room'
              ? 'Room ' +
                (await tx.room.findFirstOrThrow({ where: { id: d.id, propertyId: p } })).number
              : d.kind === 'table'
                ? 'Table ' +
                  (await tx.table.findFirstOrThrow({ where: { id: d.id, outletId: site } })).label
                : 'Pickup';
          if (b.replaces) {
            const prev = await find(tx, p, b.replaces);
            allowed(
              prev.creator === a.id &&
                prev.beneficiary === person.id &&
                prev.state === 'correction' &&
                !prev.order_id,
            );
            await tx.$executeRaw`UPDATE owner_orders SET state='replaced',revision=revision+1,changed=now(),history=history||${JSON.stringify([event(a, 'replaced', b.id)])}::jsonb WHERE id=${prev.id}`;
          }
        }
        const outlet = await tx.outlet.findFirstOrThrow({
          where: { id: site, propertyId: p, status: 'active' },
          select: { nameI18n: true, property: { select: { baseCurrency: true } } },
        });
        check(outlet.property.baseCurrency === 'NGN', 'Owner policy uses NGN only.');
        const snapshot = {
          draft: b.action === 'request' ? b.draft : undefined,
          lines,
          charges,
          checkoutVat,
          source,
          destination,
          name: person.name,
          creatorName: a.name,
          adminCreator: admin ? a.id : undefined,
          outlet: (outlet.nameI18n as { en: string }).en || 'Outlet',
          purpose: b.purpose,
          occasion: b.occasion,
          guests: b.guests,
        };
        allowed(await executiveOutlet(tx, p, b.beneficiary, site));
        const action = converting ? 'convert' : 'request';
        const exception = converting && !admin;
        const reason = b.action === 'convert' ? b.reason : b.replaces;
        const history = [
          {
            ...event(a, action, reason),
            state: converting ? 'released' : 'requested',
            ...(admin ? { authority: 'group_admin' } : {}),
          },
        ];
        await reserveMonthly(tx, p, person.id, b.expected);
        await tx.$executeRaw`INSERT INTO owner_orders(id,property_id,outlet_id,creator,beneficiary,order_id,state,amount,snapshot,history,exception_at,exception_by) VALUES(${b.id},${p},${site},${a.id},${person.id},${order},${converting ? 'released' : 'requested'},${b.expected},${JSON.stringify(snapshot)}::jsonb,${JSON.stringify(history)}::jsonb,${exception ? new Date() : null},${exception ? a.id : null})`;
        await record(tx, p, a, b.id, action, b.action === 'convert' ? b.reason : undefined);
        return { id: b.id };
      },
      { isolationLevel: 'Serializable' },
    );
  }

  private async moveBatch(p: string, a: Actor, b: Extract<Input, { action: 'bulkReassign' }>) {
    if (b.source === b.beneficiary || new Set(b.orders.map((o) => o.id)).size !== b.orders.length)
      throw new BadRequestException('Choose distinct orders and a different beneficiary.');
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const batch = {
          tx,
          source: b.source,
          id: randomUUID(),
          eligible: await directory(tx, p, await policy(tx, p)),
        };
        for (const { id, revision } of b.orders) {
          await this.decide(
            p,
            a,
            {
              action: 'decide',
              decision: 'reassign',
              id,
              revision,
              beneficiary: b.beneficiary,
              reason: b.reason,
            },
            batch,
          );
        }
        return { id: batch.id, count: b.orders.length };
      },
      { isolationLevel: 'Serializable', timeout: 25000 },
    );
  }

  private async decide(
    p: string,
    a: Actor,
    b: Extract<Input, { action: 'decide' }>,
    batch?: { tx: Tx; source: string; id: string; eligible: Awaited<ReturnType<typeof directory>> },
  ) {
    const choice = b.decision;
    const admin = role(a, p, ['group_admin']);
    const before = await find(batch?.tx ?? this.db, p, b.id);
    const proxy =
      admin &&
      choice === 'confirm' &&
      before.state === 'requested' &&
      before.beneficiary !== a.id &&
      before.creator !== a.id;
    const reason = proxy ? 'Accepted on behalf of ' + before.snapshot.name : b.reason;
    check(before.revision === b.revision, 'This request changed. Refresh before deciding.');
    if (!['confirm', 'personal'].includes(choice) && !b.reason)
      throw new BadRequestException('Provide a reason.');
    const apply = async (tx: Tx, placed?: string, checkoutVat?: CheckoutVat) => {
      if (!batch) await lock(tx, p);
      const r = batch ? before : await find(tx, p, b.id);
      check(r.revision === b.revision, 'This request was already reviewed.');
      if (admin) allowed(role(await subject(tx, p, a.id), p, ['group_admin']));
      if (a.roles.some((x) => x.role === 'director')) {
        const scope = await directorScope(tx, p, a.id, true);
        allowed(
          scope.config.grants.includes('approve') &&
            (choice === 'reassign' || (r.beneficiary === a.id && r.creator !== a.id)) &&
            (scope.full || scope.ids.includes(r.outlet_id)),
        );
      }
      const name = r.snapshot.name;
      const eligible = batch?.eligible ?? (await directory(tx, p, await policy(tx, p)));
      const self = a.id === r.beneficiary;
      const independent = !self && a.id !== r.creator;
      const manager = admin || (independent && role(a, p, supervisor, r.outlet_id));
      if (choice === 'reassign') {
        if (batch)
          check(
            r.beneficiary === batch.source,
            'The selected orders must belong to one beneficiary. Refresh and select again.',
          );
        const next = eligible.find((u) => u.id === b.beneficiary);
        allowed(next && next.id !== r.beneficiary);
        if (!admin) {
          allowed(
            !self &&
              next.id !== a.id &&
              next.id !== r.creator &&
              role(a, p, [...supervisor, 'director'], r.outlet_id) &&
              role(await subject(tx, p, a.id), p, await transferRoles(tx, p, a), r.outlet_id),
          );
          if (r.order_id) {
            const linkedOrder = await tx.order.findFirstOrThrow({
              where: { propertyId: p, id: r.order_id },
              select: { status: true },
            });
            allowed(!closed.includes(linkedOrder.status));
          }
        }
        allowed(await executiveOutlet(tx, p, next.id, r.outlet_id));
        const state = r.state === 'correction' && !r.order_id ? 'requested' : r.state;
        const change = {
          ...event(a, 'reassign', b.reason),
          ...(batch ? { batchId: batch.id } : {}),
          from: r.beneficiary,
          to: next.id,
          fromName: name,
          toName: next.name,
          state,
          ...(admin ? { authority: 'group_admin' } : {}),
        };
        const patch = {
          name: next.name,
          ...(admin && next.id === r.creator ? { adminTransferToCreator: r.creator } : {}),
        };
        await reserveMonthly(tx, p, next.id, r.amount, r.created);
        await tx.$executeRaw`UPDATE owner_orders SET beneficiary=${next.id},snapshot=(snapshot-'adminTransferToCreator')||${JSON.stringify(patch)}::jsonb,history=history||${JSON.stringify([change])}::jsonb,state=${state},revision=revision+1,changed=now() WHERE id=${r.id}`;
        await tx.auditLog.create({
          data: {
            actorId: a.id,
            actorType: 'staff',
            propertyId: p,
            targetType: 'owner_order',
            targetId: r.id,
            action: 'owner_order.reassign',
            reason: b.reason,
            before: { beneficiary: r.beneficiary, revision: r.revision },
            after: change,
          },
        });
        return;
      }
      // Check the original beneficiary and current authority again under the property lock.
      if (r.state === 'requested') {
        allowed(
          (self || (proxy && r.beneficiary === before.beneficiary)) &&
            r.creator !== a.id &&
            choice !== 'release' &&
            eligible.some((u) => u.id === r.beneficiary),
        );
        allowed(await executiveOutlet(tx, p, r.beneficiary, r.outlet_id));
      }
      if (r.snapshot.breakfastRevision !== undefined && r.state === 'requested' && r.order_id) {
        const release = choice === 'release';
        allowed(
          release ? manager : (self || admin) && (choice === 'confirm' || choice === 'reject'),
        );
        const approved = choice !== 'reject';
        const exception = release && !admin;
        if (approved) {
          allowed(
            eligible.some((u) => u.id === r.beneficiary) &&
              (await executiveOutlet(tx, p, r.beneficiary, r.outlet_id)),
          );
          if (exception) await cap(tx, p, r.amount);
          await acceptBreakfast(
            tx,
            p,
            r.order_id,
            r.amount,
            r.outlet_id,
            r.snapshot.breakfastRevision,
          );
        }
        const state = exception ? 'released' : approved ? 'approved' : 'rejected';
        const change = {
          ...event(a, choice, reason),
          ...(proxy ? { onBehalfOf: r.beneficiary } : {}),
          state,
          ...(admin ? { authority: 'group_admin' } : {}),
        };
        await tx.$executeRaw`UPDATE owner_orders SET state=${state},revision=revision+1,changed=now(),history=history||${JSON.stringify([change])}::jsonb,exception_at=${exception ? new Date() : null},exception_by=${exception ? a.id : null} WHERE id=${r.id}`;
        await record(tx, p, a, r.id, choice, reason);
        return;
      }
      const linked = r.order_id ?? placed;
      const order = linked
        ? await tx.order.findFirstOrThrow({
            where: { id: linked, propertyId: p, outletId: r.outlet_id },
            include: {
              property: {
                select: { checkoutMethods: true, posCollection: true, transferAccount: true },
              },
            },
          })
        : null;
      check(
        !order ||
          (!closed.includes(order.status) &&
            order.paymentMethod === 'owner_internal' &&
            order.totalMinor === r.amount),
        'Fulfilment or amount changed. Refresh before deciding.',
      );
      // Historical executive orders already store their original VAT on the order.
      // Newly created or converted orders store the personal-payment tax separately.
      let charges = r.snapshot.charges;
      if (placed && order) charges = { service: order.serviceChargeMinor, vat: order.taxMinor };
      checkoutVat ??= r.snapshot.checkoutVat;
      let state: string;
      if (choice === 'release') {
        allowed(
          manager &&
            r.state === 'requested' &&
            placed &&
            eligible.some((u) => u.id === r.beneficiary),
        );
        await cap(tx, p, r.amount);
        state = 'released';
      } else if (choice === 'stop') {
        allowed(manager && r.state === 'disputed' && order?.status === 'placed');
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: 'cancelled',
            cancelledAt: new Date(),
            cancelReason: b.reason,
            revision: { increment: 1 },
          },
        });
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            fromStatus: 'placed',
            toStatus: 'cancelled',
            actorType: 'staff',
            actorId: a.id,
            note: b.reason,
            revision: order.revision + 1,
          },
        });
        await settleOrderStock(tx, order.id, 'release', a.id);
        state = 'rejected';
      } else if (choice === 'cover' || choice === 'waste') {
        allowed(
          (admin || (independent && a.id !== r.exception_by && role(a, p, finance, r.outlet_id))) &&
            r.state === 'disputed' &&
            order,
        );
        if (choice === 'waste') {
          check(
            ['accepted', 'preparing', 'ready', 'placed'].includes(order.status),
            'Only record prepared, unserved food as waste.',
          );
          await settleOrderStock(tx, order.id, 'fulfill', a.id);
          await tx.order.update({
            where: { id: order.id },
            data: { status: 'completed_with_comp', revision: { increment: 1 } },
          });
          await tx.orderEvent.create({
            data: {
              orderId: order.id,
              fromStatus: order.status,
              toStatus: 'completed_with_comp',
              actorType: 'staff',
              actorId: a.id,
              note: 'Waste · ' + b.reason,
              revision: order.revision + 1,
            },
          });
        }
        state = choice === 'cover' ? 'approved' : 'waste';
      } else {
        allowed(
          (self || admin) &&
            (admin || a.id !== r.creator) &&
            eligible.some((u) => u.id === r.beneficiary) &&
            ['requested', 'released'].includes(r.state),
        );
        if (choice === 'personal') {
          check(
            order && b.method && order.property.checkoutMethods.includes(b.method),
            'Choose an enabled payment method.',
          );
          await tx.order.update({
            where: { id: order.id },
            data: {
              paymentMethod: b.method,
              ...checkoutVat,
              trackCashCollection: true,
              financialRevision: { increment: 1 },
              revision: { increment: 1 },
              posCollection: b.method === 'manual_pos' ? order.property.posCollection : null,
              transferAccount:
                b.method === 'manual_transfer' && order.property.transferAccount
                  ? (order.property.transferAccount as Prisma.InputJsonValue)
                  : Prisma.DbNull,
            },
          });
          charges = {
            service: order.serviceChargeMinor,
            vat: checkoutVat?.taxMinor ?? order.taxMinor,
          };
          state = 'personal';
        } else if (choice === 'confirm') {
          allowed(order);
          state = 'approved';
        } else state = order ? 'disputed' : choice === 'correct' ? 'correction' : 'rejected';
      }
      const history = [
        {
          ...event(a, choice, reason ?? b.method),
          ...(proxy ? { onBehalfOf: r.beneficiary } : {}),
          ...(admin ? { authority: 'group_admin' } : {}),
          state,
        },
      ];
      const taxSnapshot = JSON.stringify({ charges, checkoutVat });
      await tx.$executeRaw`UPDATE owner_orders SET snapshot=snapshot||${taxSnapshot}::jsonb,state=${state},revision=revision+1,order_id=${linked ?? null},changed=now(),history=history||${JSON.stringify(history)}::jsonb WHERE id=${b.id}`;
      if (choice === 'release')
        await tx.$executeRaw`UPDATE owner_orders SET exception_at=now(),exception_by=${a.id} WHERE id=${b.id}`;
      await record(tx, p, a, b.id, choice, reason);
    };
    if (!before.order_id && ['confirm', 'release', 'personal'].includes(choice)) {
      allowed(before.state === 'requested' && before.snapshot.draft);
      allowed(choice !== 'release' && (before.beneficiary === a.id || proxy));
      const creator = await subject(this.db, p, before.creator);
      await this.orders.assistedOrder(
        creator,
        { ...before.snapshot.draft, requestId: b.id, expectedTotalMinor: before.amount },
        { reference: b.id, requestedAt: before.created, attach: apply },
      );
    } else if (batch) await apply(batch.tx);
    else await this.db.$transaction((tx) => apply(tx), { isolationLevel: 'Serializable' });
    return { id: b.id };
  }
}
