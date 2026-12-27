import { distributionReport } from '../payment/distribution.controller.js';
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
import { PrismaClient } from '@prisma/client';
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
import { StaffAiService } from '../support/staff-ai.service.js';
import { directorScope } from './director-policy.js';
import { executiveReport } from './executive-report.js';
import { tradeControl } from '../finance/trade-control.js';
import { flags, metrics } from './director-metrics.js';

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .refine((s) => {
    try {
      Temporal.PlainDateTime.from(s);
      return true;
    } catch {
      return false;
    }
  });
const range = z.strictObject({ from: date, to: date, outlet: z.uuid().optional() });
export const review = z.strictObject({
  order: z.uuid(),
  revision: z.number().int().min(0),
  result: z.enum(['Reviewed', 'Needs investigation', 'Resolved']),
  note: z.string().trim().min(5).max(450),
});
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('Director privilege or outlet access required.');
}
const percent = (n: number, d: number) => (d > 0 ? Math.round((1000 * n) / d) / 10 : null);
@Controller('api/v1/staff/oversight/:propertyId/director')
@UseGuards(JwtAuthGuard)
export class DirectorController {
  constructor(
    private db: PrismaClient,
    private ai: StaffAiService,
    private auth?: AuthService,
  ) {}
  private scopedReport<T>(
    a: Actor,
    p: string,
    b: z.infer<typeof range>,
    run: (
      tx: Parameters<typeof metrics>[0],
      sites: Parameters<typeof metrics>[1],
      scope: Awaited<ReturnType<typeof directorScope>>,
      start: Date,
      end: Date,
    ) => Promise<T>,
  ) {
    ensure(
      !a.lockedStation &&
        a.roles.some(
          (r) =>
            (r.role === 'director' || (r.role === 'group_admin' && !r.outletId && a.mfaAt)) &&
            r.propertyId === p,
        ),
    );
    return this.db.$transaction(
      async (tx) => {
        const scope = await directorScope(tx, p, a.id, false, !!a.mfaAt);

        if (b.outlet) ensure(scope.full || scope.ids.includes(b.outlet));
        const sites = await tx.outlet.findMany({
          where: { propertyId: p, id: b.outlet ?? (scope.full ? undefined : { in: scope.ids }) },
          select: outletSelect,
        });
        ensure(sites.length);
        const zone = sites[0]!.property.timeZone;
        const asDate = (s: string) =>
          new Date(Temporal.PlainDateTime.from(s).toZonedDateTime(zone).epochMilliseconds);
        const start = asDate(b.from),
          end = asDate(b.to);
        if (+start >= Date.now() || +end <= +start || +end - +start > 370 * 86400000)
          throw new BadRequestException('Select a started period of up to 370 days.');
        return run(tx, sites, scope, start, end);
      },
      { timeout: 45000, isolationLevel: 'RepeatableRead' },
    );
  }
  private load(a: Actor, p: string, b: z.infer<typeof range>, ai = false) {
    return this.scopedReport(a, p, b, (tx, sites, scope, start, end) => {
      ensure(!ai || scope.config.grants.includes('ai'));
      return metrics(
        tx,
        sites,
        scope.full && !b.outlet,
        a.id,
        scope.config,
        start,
        end,
        !!b.outlet,
      );
    });
  }

  @Get('trade-control')
  @Header('Cache-Control', 'private, no-store')
  trade(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(range)) b: z.infer<typeof range>,
  ) {
    return this.scopedReport(a, p, b, (tx, sites, scope, start, end) => {
      ensure(scope.config.grants.includes('finance') && scope.config.grants.includes('inventory'));
      const { timeZone, baseCurrency } = sites[0]!.property;
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone });
      const until = new Date(Math.min(+end, Date.now()));
      return tradeControl(
        tx,
        p,
        sites.map((s) => s.id),
        scope.full && !b.outlet,
        start,
        until,
        day.format(start),
        day.format(new Date(+until - 1)),
        baseCurrency,
        timeZone,
      );
    });
  }

  @Get('distributions')
  @Header('Cache-Control', 'private, no-store')
  distributions(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(range)) b: z.infer<typeof range>,
  ) {
    return this.scopedReport(a, p, b, (tx, sites, scope, start, end) => {
      ensure(scope.config.grants.includes('finance'));
      return distributionReport(
        tx,
        p,
        sites.map((v) => v.id),
        start,
        end,
      );
    });
  }

  @Get('executive')
  @Header('Cache-Control', 'private, no-store')
  executive(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(range)) b: z.infer<typeof range>,
  ) {
    return this.scopedReport(a, p, b, (tx, sites, scope, start, end) => {
      ensure(scope.config.grants.includes('register'));
      return executiveReport(
        tx,
        sites,
        start,
        new Date(Math.min(Date.now(), +end)),
        scope.config.grants.includes('finance'),
      );
    });
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  dashboard(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(range)) b: z.infer<typeof range>,
  ) {
    return this.load(a, p, b);
  }
  @Post('analysis')
  @Header('Cache-Control', 'private, no-store')
  async analyse(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(range)) b: z.infer<typeof range>,
  ) {
    const m = await this.load(a, p, b, true);
    const t = m.totals;
    const values = {
      yearOnYearSalesChange: m.previous
        ? percent(t.sales - m.previous.sales, m.previous.sales)
        : null,
      outstandingShare: percent(t.outstanding, t.sales),
      creditShare: percent(t.credits, t.sales + t.credits),
      targetAchieved: m.target ? percent(t.sales, m.target) : null,
      expenseShare: m.finance ? percent(m.finance.spent, m.finance.revenue) : null,
      occupancy: m.rooms?.occupancy == null ? null : Math.round(m.rooms.occupancy * 1000) / 10,
    };
    const answer = await this.ai.directorBrief(p, values).catch(() => undefined);
    await this.db.auditLog.create({
      data: {
        propertyId: p,
        actorType: 'staff',
        actorId: a.id,
        targetType: 'property',
        targetId: p,
        action: 'director.analysis',
        after: { ...b, generated: !!answer },
      },
    });
    return {
      generated: !!answer,
      answer:
        answer ??
        (t.sales
          ? `Outstanding balances represent ${values.outstandingShare}% of sales. ${t.outstanding ? 'Review outstanding orders with the outlet lead.' : 'Compare collections with your till records.'}`
          : 'No sales recorded in this period. Check the dates and outlet selection.'),
    };
  }
  @Post('review')
  async review(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(review)) b: z.infer<typeof review>,
    @Headers('x-step-up-token') proof?: string,
  ) {
    if (!this.auth?.verifyStepUp(proof, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this review with MFA.' },
      });
    ensure(
      !a.lockedStation &&
        a.roles.some(
          (r) =>
            (r.role === 'director' || (r.role === 'group_admin' && !r.outletId && a.mfaAt)) &&
            r.propertyId === p,
        ),
    );
    return this.db.$transaction(async (tx) => {
      const scope = await directorScope(tx, p, a.id, true, !!a.mfaAt);
      ensure(scope.config.grants.includes('review') && scope.config.grants.includes('exceptions'));
      const order = await tx.order.findFirst({
        where: { propertyId: p, id: b.order, isSynthetic: false },
        select: { outletId: true, placedAt: true },
      });
      ensure(order && (scope.full || scope.ids.includes(order.outletId)));
      const sites = await tx.outlet.findMany({
        where: { propertyId: p, id: scope.full ? undefined : { in: scope.ids } },
        select: outletSelect,
      });
      const data = await summary(tx, sites, {
        start: order.placedAt,
        end: new Date(+order.placedAt + 1),
        scope: 'hotel',
        timed: true,
        oversight: true,
      });
      const bill = data.bills.find((x) => x.ref === b.order);
      ensure(bill && flags(bill).length);
      const n =
        await tx.$executeRaw`insert into director_reviews(property_id,order_id,revision,actor,result,note)
 select ${p},${b.order},${b.revision + 1},${a.id},${b.result},${b.note} where (select coalesce(max(revision),0) from director_reviews where property_id=${p} and order_id=${b.order})=${b.revision} on conflict do nothing`;
      if (!n)
        throw new ConflictException(
          'Another review was recorded. Refresh and check the latest note.',
        );
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: a.id,
          actorType: 'staff',
          targetType: 'order',
          targetId: b.order,
          action: 'director.review',
          after: b,
        },
      });
      return { saved: true };
    });
  }
}
