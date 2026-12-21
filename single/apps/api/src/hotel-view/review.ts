import {
  Body,
  Controller,
  Get,
  Post,
  Header,
  Param,
  Query,
  UseGuards,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { OperationsQuerySchema } from '@hotelqr/contracts';
import { collectOperationsBoard } from '../superadmin/operations-board.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import { FinanceService } from '../finance/finance.service.js';
import { AuthService } from '../auth/auth.service.js';
import { ViewGuard, check, parse, type Viewer } from './access.js';

const entry = z
  .object({
    kind: z.enum(['deposit', 'fee']),
    amountMinor: z.number().int().positive().max(99999999999),
    reference: z.string().trim().min(4).max(100),
    code: z.string().min(6).max(64),
  })
  .strict();
@Controller('api/v1/hotel-view/:p/review')
@UseGuards(ViewGuard)
export class Reviews {
  constructor(
    private db: PrismaClient,
    private finance: FinanceService,
    private auth: AuthService,
  ) {}
  @Get('board')
  @Header('Cache-Control', 'no-store')
  async board(
    @CurrentUser() u: Viewer,
    @Param('p') p: string,
    @Query() raw: Record<string, unknown>,
  ) {
    await check(this.db, u, p);
    const query = parse(OperationsQuerySchema, { ...raw, propertyId: p });
    const property = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      include: { outlets: true },
    });
    return collectOperationsBoard(this.db, property, query, new Date());
  }
  @Get('close/:id')
  @Header('Cache-Control', 'no-store')
  async close(@CurrentUser() u: Viewer, @Param('p') p: string, @Param('id') id: string) {
    await check(this.db, u, p);
    const day = await this.db.businessDay.findFirst({
      where: { propertyId: p, id },
      include: { outlet: { select: { nameI18n: true } } },
    });
    if (!day) throw new NotFoundException();
    const summary = await this.finance.businessDaySummary(id, u, day.closedAt ?? new Date());
    const bank = await this.db.$queryRaw<
      { kind: string; amountMinor: number; reference: string; staff: string; createdAt: Date }[]
    >`SELECT a.after->>'kind' AS kind,(a.after->>'amountMinor')::float8 AS "amountMinor",a.reason AS reference,a."createdAt",u.name AS staff FROM audit_logs a LEFT JOIN users u ON u.id=a."actorId" WHERE a."propertyId"=${p} AND a."targetId"=${id} AND a.action='owner.bank.recorded' ORDER BY a."createdAt"`;
    const total = (k: string) => bank.reduce((a, r) => a + (r.kind === k ? r.amountMinor : 0), 0);
    return {
      ...summary,
      report: day.closedAt ? 'Z · Closed' : 'X · Interim',
      outlet: (day.outlet.nameI18n as Record<string, string>).en,
      date: day.businessDate.toISOString().slice(0, 10),
      currency: day.currency,
      closedAt: day.closedAt,
      countedMinor: day.countedClosingCashMinor,
      varianceMinor: day.varianceMinor,
      expectedClosingCashMinor: day.expectedClosingCashMinor ?? summary.expectedClosingCashMinor,
      depositMinor: total('deposit'),
      unbankedMinor:
        day.countedClosingCashMinor === null
          ? null
          : day.countedClosingCashMinor - total('deposit'),
      providerFeesMinor: total('fee'),
      bank,
    };
  }
  @Post('close/:id')
  async record(
    @CurrentUser() u: Viewer,
    @Param('p') p: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (!(await check(this.db, u, p)).controls) throw new ForbiddenException();
    const { kind, amountMinor, reference, code } = parse(entry, body);
    await this.auth.stepUp(u.id, code);
    return this.db.$transaction(async (tx) => {
      const [day] = await tx.$queryRaw<
        { countedClosingCashMinor: number; currency: string }[]
      >`SELECT "countedClosingCashMinor",currency FROM business_days WHERE "propertyId"=${p} AND id=${id} AND "closedAt" IS NOT NULL FOR UPDATE`;
      if (!day) throw new ConflictException('Select a closed day');
      const [prior] = await tx.$queryRaw<
        { seen: boolean; deposits: number }[]
      >`SELECT bool_or(lower(reason)=lower(${reference}) AND after->>'kind'=${kind}) AS seen,coalesce(sum((after->>'amountMinor')::numeric) FILTER (WHERE after->>'kind'='deposit'),0)::float8 deposits FROM audit_logs WHERE "propertyId"=${p} AND "targetId"=${id} AND action='owner.bank.recorded'`;
      if (
        prior?.seen ||
        (kind === 'deposit' && amountMinor + (prior?.deposits ?? 0) > day.countedClosingCashMinor)
      )
        throw new ConflictException('Check reference and remaining cash');
      await tx.auditLog.create({
        data: {
          actorId: u.id,
          actorType: 'staff',
          propertyId: p,
          targetType: 'business_day',
          targetId: id,
          action: 'owner.bank.recorded',
          reason: reference,
          after: { kind, amountMinor, currency: day.currency },
        },
      });
      return { ok: true };
    });
  }
}
