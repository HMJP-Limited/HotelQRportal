import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
const statement = z
  .object({
    provider: z.enum(['paystack', 'stripe', 'flutterwave']),
    batch: z.string().trim().min(1).max(100),
    lines: z
      .array(
        z
          .object({
            reference: z.string().trim().min(1).max(180),
            currency: z.string().regex(/^[A-Z]{3}$/),
            amountMinor: z.number().int().positive().max(2147483647),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();
@Controller('api/v1/staff/outlets/:outletId/settlements')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('accountant', 'manager', 'property_admin', 'group_admin')
export class SettlementController {
  constructor(private readonly db: PrismaClient) {}
  private async permit(id: string, actor: StaffUserData) {
    if (
      !(await this.db.outlet.findFirst({
        where: {
          id,
          propertyId: {
            in: actor.roles
              .filter(
                (r) =>
                  ['accountant', 'manager', 'property_admin', 'group_admin'].includes(r.role) &&
                  (!r.outletId || r.outletId === id),
              )
              .map((r) => r.propertyId),
          },
        },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Outlet unavailable');
  }
  @Get()
  async list(@Param('outletId', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    await this.permit(id, actor);
    return this.db.settlementLine.findMany({
      where: { outletId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
  @Post()
  async reconcile(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(statement)) input: z.infer<typeof statement>,
  ) {
    await this.permit(id, actor);
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM outlets WHERE id=${id} FOR UPDATE`;
        const references = input.lines.map((l) => l.reference);
        if (new Set(references).size !== references.length)
          throw new ConflictException('Duplicate reference in statement.');
        const payments = await tx.payment.findMany({
          where: {
            provider: input.provider,
            providerRef: { in: references },
            order: { outletId: id, isSynthetic: false },
            status: { in: ['captured', 'refunded'] },
          },
        });
        const byReference = new Map(payments.map((p) => [p.providerRef, p]));
        let matched = 0;
        for (const line of input.lines) {
          const key = { outletId: id, provider: input.provider, reference: line.reference };
          const prior = await tx.settlementLine.findUnique({
            where: { outletId_provider_reference: key },
          });
          if (
            prior &&
            (prior.amountMinor !== line.amountMinor ||
              prior.currency !== line.currency ||
              prior.batch !== input.batch)
          )
            throw new ConflictException('Previously imported reference differs from statement.');
          const payment = byReference.get(line.reference);
          const paymentId =
            payment?.amountMinor === line.amountMinor && payment.currency === line.currency
              ? payment.id
              : null;
          if (paymentId) matched++;
          if (!prior)
            await tx.settlementLine.create({
              data: { ...key, ...line, batch: input.batch, recordedBy: actor.id, paymentId },
            });
          else if (!prior.paymentId && paymentId)
            await tx.settlementLine.update({ where: { id: prior.id }, data: { paymentId } });
        }
        return { matched, unmatched: input.lines.length - matched };
      },
      { timeout: 15000 },
    );
  }
}
