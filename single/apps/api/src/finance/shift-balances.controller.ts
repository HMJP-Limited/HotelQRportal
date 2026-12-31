import { AllowTask } from '../staff/tasks.js';
import {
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
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { slipReference } from '../manager/pos-operations.js';
import { balanceRows, balanceScope, ensureUnchanged } from './shift-balances.js';
import { ManualPaymentsController } from './manual-payments.controller.js';
import { TillController } from './till.controller.js';
import { BadRequestException } from '@nestjs/common';

const filters = z.strictObject({
  period: z.literal('last_shift').optional(),
  view: z.enum(['mine', 'due', 'verify', 'sales']),
  outlet: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  fromTime: z.iso.time({ precision: -1 }).optional(),
  untilTime: z.iso.time({ precision: -1 }).optional(),
});
const proof = z.strictObject({
  order: z.uuid(),
  revision: z.int().positive(),
  amount: z.int().positive().max(2147483647),
  method: z.enum(['manual_transfer', 'manual_pos', 'cash_on_delivery']),
  reference: slipReference,
  note: z.string().trim().max(200).optional(),
  verified: z.literal(true),
  shift: z.uuid().optional(),
  requestId: z.uuid(),
});
@Controller('api/v1/staff/shift-balances/:propertyId')
@UseGuards(JwtAuthGuard)
export class ShiftBalancesController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @AllowTask('orders.take')
  @Get('rights')
  @Header('Cache-Control', 'private, no-store')
  async rights(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    const scope = await balanceScope(this.db, p, a);
    return {
      zone: (
        await this.db.property.findUniqueOrThrow({ where: { id: p }, select: { timeZone: true } })
      ).timeZone,
      mine: scope.sites.some((s) => scope.permits(s.id, 'self')),
      verify: scope.sites.some((s) => scope.permits(s.id, 'verify')),
      team: scope.sites.some((s) => scope.permits(s.id, 'team')),
    };
  }
  @AllowTask('orders.take')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query() input: unknown,
  ) {
    const q = filters.safeParse(input);
    if (!q.success) throw new BadRequestException('Choose a valid staff report and outlet.');
    const { view, outlet, from, to } = q.data;
    if ((q.data.fromTime || q.data.untilTime) && (!from || !to || view !== 'sales'))
      throw new BadRequestException('Select sales dates.');
    if (q.data.period && (from || to))
      throw new BadRequestException('Select dates or My Last Shift.');
    if (!q.data.period && view === 'sales' && (!from || !to))
      throw new BadRequestException('Choose the sales period.');
    return this.db.$transaction(
      (tx) =>
        balanceRows(
          tx,
          p,
          a,
          view,
          outlet,
          q.data.period ??
            (view === 'sales' && from && to
              ? { from, to, fromTime: q.data.fromTime, untilTime: q.data.untilTime }
              : undefined),
        ),
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
  @Post('verify')
  async verify(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body() input: unknown,
    @Headers('x-step-up-token') token?: string,
  ) {
    const b = proof.safeParse(input);
    if (!b.success)
      throw new BadRequestException(
        b.error.issues.some((issue) => issue.path[0] === 'reference')
          ? 'Enter the unique receipt or transfer ID (4–80 characters, no spaces). Put comments in Verification note. Never enter a card number.'
          : 'Verify the full balance, payment method and receipt reference.',
      );
    if (a.roles.some((r) => r.role === 'director') && !this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this Director action with MFA.' },
      });
    const v = b.data;
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${v.order}))`;
        await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${v.order} AND "propertyId"=${p} FOR UPDATE`;
        const report = await balanceRows(tx, p, a, 'verify', undefined, undefined, v.order);
        const row = report.rows[0];
        ensureUnchanged(row, v);
        if (!row?.source) throw new ConflictException('Refresh this bill.');
        const action = 'staff.ended_shift.payment_verified';
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${p + ':verification:' + v.reference}))`;
        if (
          await tx.auditLog.findFirst({
            where: { propertyId: p, action, after: { path: ['reference'], equals: v.reference } },
          })
        )
          throw new ConflictException('This verification reference has already been used.');
        let receipt: string;
        if (v.method === 'cash_on_delivery') {
          if (!v.shift || !report.tills.some((t) => t.id === v.shift && t.outlet === row.source))
            throw new ConflictException('Choose the open receiving till.');
          receipt = await new TillController(this.db).verifiedCash(
            tx,
            row.source,
            a,
            v.order,
            v.amount,
            v.shift,
            v.requestId,
          );
        } else {
          const payment = await new ManualPaymentsController(this.db).verifiedPayment(
            tx,
            row.source,
            v.order,
            a,
            { amountMinor: v.amount, expectedMethod: v.method, reference: v.reference },
          );
          receipt = payment.paymentId;
        }
        await tx.auditLog.create({
          data: {
            propertyId: p,
            actorId: a.id,
            actorType: 'staff',
            action,
            targetId: v.order,
            targetType: 'order',
            after: {
              ...v,
              receipt,
              staff: report.rows.map((r) => ({
                staff: r.staff,
                endsAt: r.end?.toISOString(),
                due: r.due,
                site: r.site,
              })),
            },
          },
        });
        return { receipt, number: row.number };
      },
      { isolationLevel: 'Serializable', timeout: 15000 },
    );
  }
}
