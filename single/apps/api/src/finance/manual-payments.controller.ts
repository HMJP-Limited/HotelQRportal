import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { assertNoPendingCorrection, billPayments, dueOnBill } from './bill-balance.js';

const methods = ['manual_transfer', 'manual_pos'];
const confirmation = z
  .object({
    amountMinor: z.number().int().positive().max(2147483647),
    reference: z
      .string()
      .trim()
      .min(4)
      .max(80)
      .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]+$/),
  })
  .strict();

@Controller('api/v1/staff/outlets/:outletId/manual-payments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ASSISTED_ORDER_ROLES)
export class ManualPaymentsController {
  constructor(private readonly db: PrismaClient) {}
  @Get()
  async list(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number?: string,
  ) {
    const rows = await this.db.order.findMany({
      where: {
        outletId,
        outlet: assistedOutletScope(actor),
        isSynthetic: false,
        paymentMethod: { in: methods },
        status: { notIn: ['cancelled', 'voided', 'expired'] },
        payments: { none: { provider: 'hotel_manual', status: 'captured' } },
        ...(number
          ? { number: { contains: number.trim().slice(0, 80), mode: 'insensitive' } }
          : {}),
      },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: 50,
      include: billPayments,
    });
    return rows
      .map((order) => ({
        id: order.id,
        number: order.number,
        method: order.paymentMethod,
        currency: order.currency,
        dueMinor: dueOnBill(order),
      }))
      .filter((order) => order.dueMinor > 0);
  }
  @Post(':id/confirm')
  confirm(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(confirmation)) body: z.infer<typeof confirmation>,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: {
          id,
          outletId,
          outlet: assistedOutletScope(actor),
          isSynthetic: false,
          paymentMethod: { in: methods },
        },
        include: billPayments,
      });
      if (!order) throw new NotFoundException('Manual payment order unavailable.');
      const reference = body.reference.toUpperCase();
      const key = ['manual', order.propertyId, order.paymentMethod, reference].join(':');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},1))`;
      const prior = await tx.payment.findUnique({ where: { providerRef: key } });
      if (prior) {
        if (
          prior.orderId === id &&
          prior.status === 'captured' &&
          prior.amountMinor === body.amountMinor
        )
          return { paymentId: prior.id };
        throw new ConflictException(
          'This payment reference was already recorded. Check the original receipt.',
        );
      }
      await assertNoPendingCorrection(tx, id);
      if (dueOnBill(order) !== body.amountMinor)
        throw new ConflictException('The balance has changed. Check the receipt and amount again.');
      const paid = await tx.payment.create({
        data: {
          orderId: id,
          provider: 'hotel_manual',
          method: order.paymentMethod,
          providerRef: key,
          providerTransactionId: reference,
          idempotencyKey: key,
          status: 'captured',
          amountMinor: body.amountMinor,
          currency: order.currency,
          capturedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: order.propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'manual.payment.confirmed',
          targetType: 'order',
          targetId: id,
          after: {
            paymentId: paid.id,
            outletId,
            method: order.paymentMethod,
            amountMinor: body.amountMinor,
            currency: order.currency,
            reference,
          },
        },
      });
      return { paymentId: paid.id };
    });
  }
}
