import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ServiceChargePlanSchema } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { PricingService } from '../cart/pricing.service.js';

const update = z
  .object({
    revision: z.number().int().nonnegative(),
    plan: ServiceChargePlanSchema,
    vatPercent: z.number().min(0).max(100).multipleOf(0.01).optional(),
  })
  .strict();
@Controller('api/v1/admin/properties/:id/service-charges')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class ServiceChargesController {
  constructor(
    private readonly db: PrismaClient,
    private readonly pricing: PricingService,
  ) {}
  @Get()
  async read(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.db.property.findUniqueOrThrow({
      where: { id },
      select: {
        outletServiceCharges: true,
        serviceChargePolicy: true,
        taxConfig: true,
        baseCurrency: true,
        serviceChargeRevision: true,
        outlets: { select: { id: true, nameI18n: true }, orderBy: { id: 'asc' } },
      },
    });
    return {
      categories: (
        await this.db.menuCategory.findMany({
          where: { propertyId: id },
          select: { id: true, nameI18n: true, code: true },
          orderBy: { sortOrder: 'asc' },
        })
      ).map((c) => ({
        id: c.id,
        name: String((c.nameI18n as Record<string, string>)?.en ?? c.code),
      })),
      currency: p.baseCurrency,
      vatPercent: Number((Number(this.pricing.policyFrom(p).vatRate) * 100).toFixed(4)),
      defaultPercent: Number(this.pricing.policyFrom(p).serviceChargeRate) * 100,
      revision: p.serviceChargeRevision,
      plan: ServiceChargePlanSchema.parse(
        p.outletServiceCharges ?? { outlets: {}, specialRates: [] },
      ),
      outlets: p.outlets
        .map((o) => ({
          id: o.id,
          name: String(
            (o.nameI18n as Record<string, string>).en ??
              Object.values(o.nameI18n ?? {})[0] ??
              'Outlet',
          ),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
  @Put()
  async save(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(update)) body: z.infer<typeof update>,
  ) {
    await this.db.$transaction(async (tx) => {
      const before = await tx.property.findUniqueOrThrow({
        where: { id },
        select: { outletServiceCharges: true, taxConfig: true },
      });
      const ids = Object.keys(body.plan.outlets);
      if ((await tx.outlet.count({ where: { propertyId: id, id: { in: ids } } })) !== ids.length)
        throw new ConflictException('An assigned outlet does not belong to this hotel.');
      const eligible = [
        ...new Set(
          body.plan.specialRates.flatMap(({ rate }) => ('scope' in rate ? rate.categoryIds : [])),
        ),
      ];
      if (
        eligible.length &&
        (await tx.menuCategory.count({ where: { propertyId: id, id: { in: eligible } } })) !==
          eligible.length
      )
        throw new ConflictException('Choose categories from this hotel.');
      const taxConfig =
        body.vatPercent === undefined
          ? undefined
          : {
              ...(before.taxConfig &&
              typeof before.taxConfig === 'object' &&
              !Array.isArray(before.taxConfig)
                ? before.taxConfig
                : {}),
              vatRate: (body.vatPercent / 100).toFixed(4),
            };
      const result = await tx.property.updateMany({
        where: { id, serviceChargeRevision: body.revision },
        data: {
          ...(taxConfig ? { taxConfig } : {}),
          outletServiceCharges: body.plan,
          serviceChargeRevision: { increment: 1 },
        },
      });
      if (!result.count)
        throw new ConflictException('Settings changed. Reload the saved rates before editing.');
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorType: 'staff',
          actorId: actor.id,
          action: 'outlet.service_charges.updated',
          targetType: 'property',
          targetId: id,
          before: { plan: before.outletServiceCharges, taxConfig: before.taxConfig },
          after: { plan: body.plan, taxConfig: taxConfig ?? before.taxConfig },
        },
      });
    });
    return this.read(id);
  }
}
