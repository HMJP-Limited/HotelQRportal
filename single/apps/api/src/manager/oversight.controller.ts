import {directorScope,directorAdmin, directorPolicy,saveDirector,type DirectorPolicy} from './director-policy.js';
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
import { orderChanges, changeHistoryPage } from '../order/order-change-history.js';

const operation = z.strictObject({
  order: z.uuid(),
  revision: z.number().int().positive(),
  record: z.uuid().optional(),
  mode: z.enum(['sandbox', 'live']),
});
const areas = ['transactions', 'god', 'tax', 'prepare', 'file', 'nrs', 'export'] as const;
type Area = (typeof areas)[number];
const settings = z.strictObject({
  profile: z.enum(['default', 'supervisor', 'director', 'custom']),
  grants: z.array(z.enum(areas)).max(7),
  revision: z.number().int().nonnegative(),
});
type Settings = z.infer<typeof settings>;
const input = z.strictObject({
  area: z.enum(['transactions', 'god', 'tax']),
  from: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  to: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  staff: z.uuid().optional(),
  outlet: z.uuid().optional(),
  shift: z.uuid().optional(),
});
type Tx = Prisma.TransactionClient;
const admin = (a: Actor, p: string) =>
  !a.lockedStation &&
  a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'group_admin');
function guard(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('This view is outside your assigned access.');
}
async function profile(tx: Tx, p: string, u: string) {
  const [r] = await tx.$queryRaw<
    { settings: Settings; revision: number }[]
  >`select settings,revision from oversight_access where property_id=${p} and user_id=${u}`;
  return r
    ? { ...r.settings, revision: r.revision }
    : { profile: 'default' as const, grants: [] as Area[], revision: 0 };
}
export function permits(role: string, config: Settings, area: Area) {
  if (role === 'director') return ['transactions', 'god', 'tax', 'export'].includes(area);
  if (role === 'group_admin') return true;
  if (config.grants.includes(area)) return true;
  if (config.profile === 'custom') return false;
  const kind = config.profile === 'default' ? role : config.profile;
  if (kind === 'supervisor' || kind === 'property_admin') return area === 'transactions';
  if (['director', 'manager', 'accountant'].includes(kind)) {
    if (area === 'prepare') return kind === 'accountant';
    return (
      ['transactions', 'god', 'export'].includes(area) ||
      (area === 'tax' && ['accountant', 'director'].includes(kind))
    );
  }
  return false;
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
    let roles = a.roles.filter((r) => r.propertyId === p);
    guard(!a.lockedStation && roles.length);
    const config = await profile(this.db, p, a.id);
    // Historical manager assignments also represent supervisors. Titles can only narrow access.
    if (roles.some((r) => r.role === 'manager') && config.profile === 'default') {
      const person = await this.db.user.findUnique({
        where: { id: a.id },
        select: { jobTitle: true },
      });
      if (/\bsupervisor\b/i.test(person?.jobTitle ?? ''))
        roles = roles.map((r) => (r.role === 'manager' ? { ...r, role: 'supervisor' } : r));
    }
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
    return { sites, allowed, full };
  }
  @Get('permissions/:user')
  async permissions(
    @Query("view") view:string,
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('user', ParseUUIDPipe) u: string,
  ) {
    guard(admin(a, p));
    if (view === "director") return directorAdmin(this.db,p,u);
    return profile(this.db, p, u);
  }
  @Put('permissions/:user')
  async change(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('user', ParseUUIDPipe) u: string,
    @Body(new ZodValidationPipe(z.union([settings,directorPolicy]))) b: Settings|DirectorPolicy,
    @Headers('x-step-up-token') token?: string,
  ) {
    guard(admin(a, p) && a.id !== u);
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the reporting access change.' },
      });
    return this.db.$transaction(async (tx) => {
      if ("director" in b) return saveDirector(tx,p,u,a.id,b);
      const assignments = await tx.roleAssignment.findMany({
        where: { propertyId: p, userId: u }, select: { role: true },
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
    return this.db.property.findMany({
      where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: 'asc' },
    });
  }
  @Get('access')
  @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { allowed } = await this.scope(a, p);
    return Object.fromEntries(
      ['transactions', 'god', 'tax'].map((k) => [k, allowed(k as Area).length > 0]),
    );
  }
  @Get('options/:area')
  @Header('Cache-Control', 'private, no-store')
  async options(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('area') key: Area,
  ) {
    guard(['transactions', 'god', 'tax'].includes(key));
    const { allowed, full } = await this.scope(a, p);
    const sites = allowed(key);
    guard(sites.length);
    const ids = sites.map((s) => s.id);
    const staff = await this.db.roleAssignment.findMany({
      where: { propertyId: p, OR: [{ outletId: null }, { outletId: { in: ids } }] },
      select: { user: { select: { id: true, name: true } } },
      distinct: ['userId'],
    });
    const shifts = await this.db.staffShift.findMany({
      where: {
        propertyId: p,
        OR: [{ outletId: null }, { outletId: { in: ids } }],
        status: { not: 'cancelled' },
        startsAt: { lte: new Date() },
      },
      orderBy: { startsAt: 'desc' },
      take: 300,
      select: { id: true, userId: true, startsAt: true, endsAt: true, outletId: true },
    });
    return {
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
        outletId: { in: allowed('transactions').map((s) => s.id) },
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
    const w = { start, end, scope: 'hotel', operator: b.staff, timed: true, oversight: true };
    return this.db.$transaction(
      async (tx) => {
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
          shifts,
          ...(b.area === 'god' && {
            pulse: await pulse(tx, sites, start, end, full('god') && !b.outlet, b.staff,a.roles.some(r=>r.role==='director')?(await directorScope(tx,p,a.id)).config.grants:undefined),
          }),
        };
      },
      { timeout: 30000, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
