import {
  Body,
  ForbiddenException,
  Headers,
  ConflictException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { Prisma, PrismaClient } from '@prisma/client';
import { PaymentMethodSchema, TransferAccountSchema } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const selection = {
  posCollection: true,
  transferAccount: true,
  checkoutMethods: true,
  checkoutMethodsRevision: true,
} as const;
const update = z
  .object({
    posCollection: z.enum(['at_cashier', 'at_delivery']).nullable().optional(),
    transferAccount: TransferAccountSchema.nullable().optional(),
    checkoutMethods: z
      .array(PaymentMethodSchema)
      .max(5)
      .refine((values) => new Set(values).size === values.length),
    checkoutMethodsRevision: z.number().int().nonnegative(),
  })
  .strict();

@Controller('api/v1/admin/properties/:id/checkout-methods')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class CheckoutMethodsController {
  constructor(
    private readonly db: PrismaClient,
    private readonly auth: AuthService,
  ) {}
  @Get()
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.property.findUniqueOrThrow({ where: { id }, select: selection });
  }
  @Put()
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(update)) body: z.infer<typeof update>,
  ) {
    return this.db.$transaction(async (tx) => {
      const before = await tx.property.findUniqueOrThrow({ where: { id }, select: selection });
      const account = body.transferAccount;
      const previous = TransferAccountSchema.nullable().parse(before.transferAccount);
      const changed = account !== undefined && JSON.stringify(account) !== JSON.stringify(previous);
      if (changed && !this.auth.verifyStepUp(proof, actor.id))
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Confirm bank account changes with MFA.' },
        });
      const result = await tx.property.updateMany({
        where: { id, checkoutMethodsRevision: body.checkoutMethodsRevision },
        data: {
          posCollection: body.posCollection,
          ...(changed ? { transferAccount: account ?? Prisma.DbNull } : {}),
          checkoutMethods: body.checkoutMethods,
          checkoutMethodsRevision: { increment: 1 },
        },
      });
      if (!result.count)
        throw new ConflictException(
          'Another administrator changed these methods. Reload and review the current selection.',
        );
      const after = await tx.property.findUniqueOrThrow({ where: { id }, select: selection });
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorType: 'staff',
          actorId: actor.id,
          action: 'checkout.methods.updated',
          targetType: 'property',
          targetId: id,
          before: { ...before, transferAccount: previous?.accountNumber.slice(-4) ?? null },
          after: {
            ...after,
            transferAccount:
              (account ?? (changed ? null : previous))?.accountNumber.slice(-4) ?? null,
          },
        },
      });
      return after;
    });
  }
}
