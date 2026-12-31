import { lastStaffShift } from '../finance/order-shift.js';
import { teamAccess } from '../auth/team-scope.js';
import { AllowTask } from '../staff/tasks.js';
import { transactionLabel } from '@hotelqr/contracts';
import { salesLedger } from '../prisma/tenant-prisma-client.js';
import {
  acknowledgeTarget,
  acknowledgeInput,
  saveTarget,
  targetInput,
  targetView,
} from './outlet-targets.js';
import { outletComparison } from './outlet-comparison.js';
import {
  directorScope,
  directorAdmin,
  directorPolicy,
  saveDirector,
  type DirectorPolicy,
} from './director-policy.js';
import { FirsService } from '../firs/firs.service.js';
import { FirsSandboxAdapter } from '../firs/firs.adapters.js';
import { batch, recordTax, taxLedger } from './oversight-tax.js';
import { pulse } from './oversight-pulse.js';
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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
import {
  mayInspectChanges,
  orderChanges,
  changeHistoryPage,
} from '../order/order-change-history.js';

const operation = z.strictObject({
  order: z.uuid(),
  revision: z.number().int().positive(),
  record: z.uuid().optional(),
  mode: z.enum(['sandbox', 'live']),
});
import {
  areas,
  permits,
  settings,
  profile,
  reportingRoles,
  type Area,
  type Settings,
} from './oversight-access.js';
export { permits } from './oversight-access.js';
const input = z.strictObject({
  archived: z.literal('yes').optional(),
  area: z.enum(['transactions', 'god', 'tax']),
  from: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  to: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  staff: z.uuid().optional(),
  outlet: z.uuid().optional(),
  shift: z.uuid().optional(),
});

const comparison = input.pick({ from: true, to: true }).extend({
  compare: z.enum(['previous', 'year']).default('previous'),
});
const admin = (a: Actor, p: string) =>
  !a.lockedStation &&
  a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'group_admin');
function guard(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('This view is outside your assigned access.');
}
function instant(text: string, zone: string) {
  try {
    return new Date(
      Temporal.PlainDateTime.from(text).toZonedDateTime(zone, { disambiguation: 'reject' })
        .epochMilliseconds,
    );
  } catch {
    throw new BadRequestException('Choose valid hotel-local times.');
  }
}
@Controller('api/v1/staff/oversight/:propertyId')
@UseGuards(JwtAuthGuard)
export class OversightController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private firs: FirsService,
  ) {}
  private async scope(a: Actor, p: string) {
    guard(!a.lockedStation && a.roles.some((r) => r.propertyId === p));
    const { roles, config } = await reportingRoles(this.db, a, p);
    const full = (key: Area) => roles.some((r) => !r.outletId && permits(r.role, config, key));
    const sites = await this.db.outlet.findMany({
      where: {
        propertyId: p,
        ...(!roles.some((r) => !r.outletId) && {
          id: { in: roles.flatMap((r) => r.outletId ?? []) },
        }),
      },
      select: outletSelect,
    });
    const allowed = (key: Area) =>
      sites.filter((s) =>
        roles.some((r) => (!r.outletId || r.outletId === s.id) && permits(r.role, config, key)),
      );
    return { sites, allowed, full, roles, config };
  }
  @Get('permissions/:user')
  async permissions(
    @Query('view') view: string,
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('user', ParseUUIDPipe) u: string,
  ) {
    guard(admin(a, p));
    if (view === 'director') return directorAdmin(this.db, p, u);
    return profile(this.db, p, u);
  }
  @Put('permissions/:user')
  async change(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('user', ParseUUIDPipe) u: string,
    @Body(new ZodValidationPipe(z.union([settings, directorPolicy]))) b: Settings | DirectorPolicy,
    @Headers('x-step-up-token') token?: string,
  ) {
    guard(admin(a, p) && a.id !== u);
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the reporting access change.' },
      });
    return this.db.$transaction(async (tx) => {
      if ('director' in b) return saveDirector(tx, p, u, a.id, b);
      const assignments = await tx.roleAssignment.findMany({
        where: { propertyId: p, userId: u },
        select: { role: true },
      });
      guard(assignments.length && !assignments.some((r) => r.role === 'director'));
      const before = await profile(tx, p, u);
      if (before.revision !== b.revision)
        throw new ConflictException('Access changed. Refresh first.');
      const n =
        await tx.$executeRaw`insert into oversight_access(property_id,user_id,settings) values(${p},${u},${JSON.stringify(b)}::jsonb) on conflict(property_id,user_id) do update set settings=excluded.settings,revision=oversight_access.revision+1 where oversight_access.revision=${b.revision}`;
      if (!n) throw new ConflictException();
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: a.id,
          actorType: 'staff',
          targetType: 'user',
          targetId: u,
          action: 'oversight.permissions',
          before,
          after: b,
        },
      });
      return profile(tx, p, u);
    });
  }
  @Get('directory')
  @Header('Cache-Control', 'private, no-store')
  async directory(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    guard(!a.lockedStation && a.roles.some((r) => r.propertyId === p && r.role === 'director'));
    const ids = a.roles.filter((r) => r.role === 'director').map((r) => r.propertyId);
    const properties = await this.db.property.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return Promise.all(
      properties.map(async (hotel) => ({
        ...hotel,
        executive: (await directorScope(this.db, hotel.id, a.id)).config.grants.includes(
          'register',
        ),
      })),
    );
  }
  @Get('access')
  @AllowTask('team.read')
  @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { allowed, roles } = await this.scope(a, p);
    const archive =
      admin(a, p) ||
      (!a.lockedStation &&
        a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'property_admin') &&
        (
          await this.db.$queryRaw<
            unknown[]
          >`SELECT property_id FROM sales_retirement_settings WHERE property_id=${p} AND allow_admin_read`
        ).length > 0);
    return {
      archive,
      team: teamAccess(roles, p, a.grants).allowed,
      ...Object.fromEntries(
        ['transactions', 'god', 'tax'].map((k) => [k, allowed(k as Area).length > 0]),
      ),
    };
  }
  @Get('options/:area')
  @Header('Cache-Control', 'private, no-store')
  async options(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('area') key: Area,
  ) {
    guard(['transactions', 'god', 'tax'].includes(key));
    const { allowed, full, roles, config } = await this.scope(a, p);
    const sites = allowed(key);
    guard(sites.length);
    const ids = sites.map((s) => s.id);
    const directoryFilter = a.roles.some((r) => r.role === 'director')
      ? { user: { roleAssignments: { none: { role: 'group_admin' } } } }
      : {};
    const staff = await this.db.roleAssignment.findMany({
      where: {
        propertyId: p,
        ...directoryFilter,
        OR: [{ outletId: null }, { outletId: { in: ids } }],
      },
      select: { user: { select: { id: true, name: true } } },
      distinct: ['userId'],
    });
    const shifts = await this.db.staffShift.findMany({
      where: {
        propertyId: p,
        ...directoryFilter,
        OR: [{ outletId: null }, { outletId: { in: ids } }],
        status: { not: 'cancelled' },
        startsAt: { lte: new Date() },
      },
      orderBy: { startsAt: 'desc' },
      take: 300,
      select: { id: true, userId: true, startsAt: true, endsAt: true, outletId: true },
    });
    const last =
      key !== 'tax' && staff.some((s) => s.user.id === a.id)
        ? await lastStaffShift(this.db, p, a.id, ids)
        : null;
    if (last && !shifts.some((s) => s.id === last.id)) shifts.push(last);
    return {
      lastShiftId: last?.id,
      canPrint:
        config.profile === 'default' &&
        sites.every((site) =>
          roles.some(
            (role) =>
              (!role.outletId || role.outletId === site.id) &&
              ['hotel_manager', 'property_admin'].includes(role.role),
          ),
        ),
      zone: sites[0]!.property.timeZone,
      staff: staff.map((s) => s.user),
      shifts: key === 'tax' ? [] : shifts,
      full: full(key),
      readOnly: a.roles.some((r) => r.role === 'director'),
      outlets: sites.map((s) => ({ id: s.id, name: (s.nameI18n as { en?: string }).en || s.id })),
      rights: areas.filter(
        (k) =>
          full(k) || (k === 'export' && sites.every((s) => allowed(k).some((o) => o.id === s.id))),
      ),
    };
  }
  @Get('history/:id')
  @Header('Cache-Control', 'private, no-store')
  async history(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page', new ZodValidationPipe(changeHistoryPage)) page: number,
  ) {
    const { allowed } = await this.scope(a, p);
    const order = await this.db.order.findFirst({
      where: {
        id,
        propertyId: p,
        outletId: {
          in: allowed('transactions')
            .filter((s) => mayInspectChanges(a.roles, p, s.id))
            .map((s) => s.id),
        },
        isSynthetic: false,
      },
      select: { id: true, propertyId: true, currency: true },
    });
    guard(order);
    return orderChanges(this.db, order, page);
  }
  @Post('snapshot')
  async snapshot(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { full, allowed } = await this.scope(a, p);
    guard(full('god') && !a.roles.some((r) => r.role === 'director'));
    const sites = allowed('god');
    guard(sites.length);
    const now = Temporal.Now.zonedDateTimeISO(sites[0]!.property.timeZone);
    const start = new Date(now.startOfDay().epochMilliseconds),
      end = new Date(now.epochMilliseconds);
    return this.db.$transaction(
      async (tx) => {
        const { totals } = await summary(tx, sites, { start, end, scope: 'hotel', timed: true });
        const snapshot = {
          from: start.toISOString(),
          to: end.toISOString(),
          by: a.name,
          sales: totals.sales,
          orders: totals.orders,
          net: totals.net,
          due: totals.outstanding,
          currency: sites[0]!.property.baseCurrency,
        };
        await tx.auditLog.create({
          data: {
            propertyId: p,
            targetType: 'property',
            targetId: p,
            actorId: a.id,
            actorType: 'staff',
            action: 'oversight.hotel_snapshot',
            after: snapshot,
          },
        });
        return snapshot;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 },
    );
  }
  @Post('nrs/test')
  async simulate(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { full } = await this.scope(a, p);
    guard(full('nrs') && full('tax'));
    const result = await new FirsSandboxAdapter().transmit({
      merchantTin: 'DEMO',
      merchantName: 'QA',
      invoiceNumber: 'LOCAL-DEMO',
      invoiceType: 'b2c',
      paid: false,
      issuedAt: new Date().toISOString(),
      currency: 'NGN',
      totalMinor: 10750,
      vatMinor: 750,
      lineItems: [
        {
          description: 'Local fixture',
          quantity: 1,
          unitPriceExclMinor: 10000,
          lineTaxExclusiveMinor: 10000,
          vatRate: 0.075,
          vatMinor: 750,
          lineTotalMinor: 10750,
        },
      ],
    });
    await this.db.auditLog.create({
      data: {
        propertyId: p,
        actorId: a.id,
        actorType: 'staff',
        action: 'nrs.local_test',
        targetType: 'property',
        targetId: p,
      },
    });
    return { reference: result.firsReference };
  }
  @Post('nrs/process')
  async process(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(operation)) b: z.infer<typeof operation>,
  ) {
    const { full } = await this.scope(a, p);
    guard(full('nrs') && full('tax'));
    const config = await this.firs.readiness(p);
    if (!config.configured || config.mode !== b.mode)
      throw new ConflictException('Confirm provider configuration before processing.');
    const order = await this.db.order.findFirst({
      where: { id: b.order, propertyId: p, isSynthetic: false },
      select: {
        id: true,
        status: true,
        paymentMethod: true,
        financialRevision: true,
        invoiceType: true,
        buyerTin: true,
        buyerName: true,
        firsRecords: { select: { id: true, status: true, invoiceRevision: true, sandbox: true } },
      },
    });
    guard(
      order &&
        order.financialRevision === b.revision &&
        order.paymentMethod !== 'owner_internal' &&
        !['cart_pending', 'voided', 'cancelled', 'expired', 'refunded'].includes(order.status),
    );
    if (order.invoiceType !== 'b2c' && (!order.buyerTin || !order.buyerName))
      throw new BadRequestException('Check customer invoice details.');
    const previous = order.firsRecords.find((v) => v.invoiceRevision === b.revision);
    if (
      order.firsRecords.some(
        (v) => v.invoiceRevision !== b.revision && ['reported', 'cleared'].includes(v.status),
      )
    )
      throw new ConflictException('Reconcile the earlier invoice before any further submission.');
    if (previous)
      guard(
        previous.id === b.record &&
          previous.sandbox === (b.mode === 'sandbox') &&
          ['pending', 'failed'].includes(previous.status),
      );
    else guard(!b.record);
    await this.db.auditLog.create({
      data: {
        propertyId: p,
        actorId: a.id,
        actorType: 'staff',
        action: 'nrs.process_requested',
        targetType: 'order',
        targetId: order.id,
        after: b,
      },
    });
    const result = previous
      ? previous.status === 'failed'
        ? await this.firs.retryTransmission(previous.id)
        : await this.firs.transmitRecord(previous.id)
      : await this.firs.prepareOrder(order.id);
    return { status: 'status' in result ? result.status : 'skipped' };
  }
  @Post('register')
  async register(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(batch)) b: z.infer<typeof batch>,
  ) {
    const { full } = await this.scope(a, p);
    guard(full('tax'));
    return this.db.$transaction(
      (tx) => recordTax(tx, p, a.id, b.rows, full('prepare'), full('file')),
      { timeout: 20000 },
    );
  }
  private async performanceScope(a: Actor, p: string) {
    const { allowed, roles } = await this.scope(a, p);
    const sites = allowed('god');
    guard(sites.length);
    const editable = a.roles.some((r) => r.role === 'director')
      ? []
      : sites.filter((s) =>
          roles.some(
            (r) =>
              ['manager', 'group_admin', 'property_admin'].includes(r.role) &&
              (!r.outletId || r.outletId === s.id),
          ),
        );
    return { sites, editable };
  }

  @Get('targets')
  @Header('Cache-Control', 'private, no-store')
  async targets(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { sites, editable } = await this.performanceScope(a, p);
    return this.db.$transaction(
      (tx) =>
        targetView(
          tx,
          sites,
          editable.map((s) => s.id),
        ),
      { isolationLevel: 'RepeatableRead' },
    );
  }

  @Get('targets/count')
  @Header('Cache-Control', 'private, no-store')
  async targetCount(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { sites } = await this.performanceScope(a, p);
    const [row] = await this.db.$queryRaw<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM outlet_variances v
      JOIN outlet_targets t ON t.id=v.target_id WHERE v.cleared IS NULL AND v.acknowledged IS NULL
      AND t.enabled AND t.property_id=${p} AND t.outlet_id=ANY(${sites.map((s) => s.id)}::text[])`;
    return row;
  }

  @Put('targets')
  async setTarget(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(targetInput)) b: z.infer<typeof targetInput>,
  ) {
    const { editable } = await this.performanceScope(a, p);
    const site = editable.find((s) => s.id === b.outlet);
    guard(site);
    return this.db.$transaction((tx) => saveTarget(tx, site, a.id, b), { timeout: 30000 });
  }

  @Post('targets/acknowledge')
  async acknowledge(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(acknowledgeInput)) b: z.infer<typeof acknowledgeInput>,
  ) {
    const { editable } = await this.performanceScope(a, p);
    guard(editable.length);
    return this.db.$transaction((tx) =>
      acknowledgeTarget(
        tx,
        p,
        editable.map((s) => s.id),
        a.id,
        b,
      ),
    );
  }

  @Get('outlet-comparison')
  @Header('Cache-Control', 'private, no-store')
  async compareOutlets(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(comparison)) b: z.infer<typeof comparison>,
  ) {
    const sites = (await this.scope(a, p)).allowed('god');
    guard(sites.length);
    const zone = sites[0]!.property.timeZone;
    const start = instant(b.from, zone),
      until = instant(b.to, zone);
    if (+start >= Date.now() || +until <= +start || +until - +start > 370 * 86400000)
      throw new BadRequestException('Select a started period of up to 370 days.');
    return this.db.$transaction(
      async (tx) => {
        const director = a.roles.some((r) => r.role === 'director');
        const finance = director
          ? (await directorScope(tx, p, a.id)).config.grants.includes('finance')
          : sites.every((site) =>
              a.roles.some(
                (r) =>
                  r.propertyId === p &&
                  ['group_admin', 'accountant'].includes(r.role) &&
                  (!r.outletId || site.id === r.outletId),
              ),
            );
        return outletComparison(tx, sites, start, until, b.compare === 'year', finance);
      },
      { timeout: 45000, isolationLevel: 'RepeatableRead' },
    );
  }

  @Get('lifetime')
  @Header('Cache-Control', 'private, no-store')
  async lifetime(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(z.strictObject({ outlet: z.uuid().optional() })))
    query: { outlet?: string },
  ) {
    const { allowed } = await this.scope(a, p);
    const sites = allowed('god').filter((s) => !query.outlet || s.id === query.outlet);
    guard(sites.length);
    const ids = sites.map((s) => s.id),
      zone = sites[0]!.property.timeZone;
    return this.db.$transaction(
      async (tx) => {
        // Include cross-outlet sales, collections and proposals without a linked bill.
        const [first] = await tx.$queryRaw<{ first: Date | null }[]>`
      SELECT min(d) AS first FROM (
        SELECT min(o."placedAt") d FROM active_orders o WHERE o."propertyId"=${p} AND NOT o."isSynthetic"
        AND (o."outletId"=any(${ids}::text[]) OR EXISTS(SELECT FROM split_sales s WHERE s.order_id=o.id AND s.destination=any(${ids}::text[]))
        OR EXISTS(SELECT FROM split_receipts r WHERE r.order_id=o.id AND r.collector=any(${ids}::text[])))
        UNION ALL SELECT min(created) FROM active_owner_orders WHERE property_id=${p} AND outlet_id=any(${ids}::text[])
      ) dates`;
        const end = new Date(),
          start = first?.first ?? end;
        const years = [],
          totals: Record<string, number> = {},
          types = new Map<string, { label: string; count: number; amount: number }>();
        let cursor = start;
        while (cursor < end) {
          const year =
            Temporal.Instant.fromEpochMilliseconds(+cursor).toZonedDateTimeISO(zone).year;
          const until = new Date(Math.min(+end, +instant(year + 1 + '-01-01T00:00', zone)));
          const r = await summary(tx, sites, {
            start: cursor,
            end: until,
            scope: 'hotel',
            timed: true,
            oversight: true,
          });
          years.push({ year, totals: r.totals });
          for (const [key, v] of Object.entries(r.totals)) totals[key] = (totals[key] ?? 0) + v;
          for (const bill of r.bills) {
            const label = transactionLabel(bill);
            const row = types.get(label) ?? { label, count: 0, amount: 0 };
            row.count++;
            row.amount += bill.amount;
            types.set(label, row);
          }
          cursor = until;
        }
        return {
          start,
          end,
          currency: sites[0]!.property.baseCurrency,
          years,
          totals,
          types: [...types.values()],
        };
      },
      { timeout: 60000, isolationLevel: 'RepeatableRead' },
    );
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  async report(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(input)) b: z.infer<typeof input>,
  ) {
    const { allowed, full } = await this.scope(a, p);
    const sites = allowed(b.area).filter((s) => !b.outlet || s.id === b.outlet);
    guard(sites.length);
    const zone = sites[0]!.property.timeZone,
      ids = sites.map((s) => s.id);
    let start = instant(b.from, zone),
      end = instant(b.to, zone);
    if (b.shift) {
      const shift = await this.db.staffShift.findFirst({
        where: { id: b.shift, propertyId: p, status: { not: 'cancelled' } },
      });
      guard(shift && shift.userId === b.staff && (!shift.outletId || shift.outletId === b.outlet));
      start = shift.startsAt;
      end = shift.endsAt;
    }
    if (+end <= +start || +end - +start > 370 * 86400000)
      throw new BadRequestException('Choose a period of up to 370 days.');
    if (b.staff)
      guard(
        await this.db.roleAssignment.count({
          where: {
            propertyId: p,
            userId: b.staff,
            OR: [{ outletId: null }, { outletId: { in: ids } }],
          },
        }),
      );
    const historyOutlets = sites
      .filter((s) => mayInspectChanges(a.roles, p, s.id))
      .map((s) => s.id);
    const w = {
      start,
      end,
      scope: 'hotel',
      operator: b.staff,
      staffShiftId: b.shift,
      timed: true,
      oversight: true,
      historyOutlets,
    };
    const include = b.area === 'tax' || b.archived === 'yes';
    if (b.archived === 'yes') guard(admin(a, p));
    return salesLedger(include, () =>
      this.db.$transaction(
        async (tx) => {
          if (include) await tx.$queryRaw`select set_config('hotelqr.include_archived','on',true)`;
          const result = await summary(tx, sites, w);
          if (b.area === 'tax') {
            guard(!b.staff && !b.shift);
            const whole = full('tax') && !b.outlet;
            const nrs = whole
              ? {
                  ...(await this.firs.readiness(p)),
                  orders: await tx.order.findMany({
                    where: {
                      propertyId: p,
                      isSynthetic: false,
                      placedAt: { gte: start, lt: end },
                      paymentMethod: { not: 'owner_internal' },
                      status: {
                        notIn: ['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'],
                      },
                    },
                    orderBy: { placedAt: 'desc' },
                    select: {
                      id: true,
                      number: true,
                      invoiceType: true,
                      financialRevision: true,
                      firsRecords: {
                        orderBy: { invoiceRevision: 'desc' },
                        select: {
                          id: true,
                          invoiceRevision: true,
                          invoiceNumber: true,
                          status: true,
                          sandbox: true,
                          firsReference: true,
                          attempts: true,
                          errorCode: true,
                          nextAttemptAt: true,
                          transmittedAt: true,
                        },
                      },
                    },
                  }),
                }
              : null;
            return {
              ...result,
              nrs,
              shifts: [],
              register: whole ? await taxLedger(tx, p, zone, start, end) : null,
            };
          }
          const shifts = await tx.tillShift.findMany({
            where: {
              businessDay: { propertyId: p, outletId: { in: ids } },
              cashierId: b.staff,
              openedAt: { lt: end },
              OR: [{ closedAt: null }, { closedAt: { gte: start } }],
            },
            select: {
              cashierId: true,
              registerName: true,
              openedAt: true,
              closedAt: true,
              openingMinor: true,
              expectedMinor: true,
              countedMinor: true,
              businessDay: { select: { outletId: true, status: true } },
            },
          });
          return {
            ...result,
            ...(!b.staff && {
              collections: await tx.$queryRaw`
          SELECT c.channel, count(*)::int AS count, sum(c.amount)::float8 AS gross, sum(c.fee)::float8 AS fees,
          count(c.fee)::int AS reported FROM collection_credits c
          JOIN active_orders o ON o.id=c."orderId" AND o."propertyId"=c."propertyId"
          WHERE c."propertyId"=${p} AND c.state='applied' AND o."outletId" IN (${Prisma.join(ids)})
          AND c."paidAt">=${start} AND c."paidAt"<${end}
          GROUP BY c.channel ORDER BY c.channel`,
            }),
            shifts,
            ...(b.area === 'god' && {
              pulse: await pulse(
                tx,
                sites,
                start,
                end,
                full('god') && !b.outlet,
                b.staff,
                a.roles.some((r) => r.role === 'director')
                  ? (await directorScope(tx, p, a.id)).config.grants
                  : undefined,
              ),
            }),
          };
        },
        { timeout: 30000, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      ),
    );
  }
}
