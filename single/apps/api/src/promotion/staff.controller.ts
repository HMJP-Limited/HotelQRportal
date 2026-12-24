import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ASSISTED_ORDER_ROLES, PromotionCampaignSchema } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ownsProperty } from '../manager/order-deletion.js';
import { rights } from '../manager/transaction-policy.js';
import { isPromotionActive } from '../menu/promotion.js';
import { localInstant } from './campaigns.js';

@Controller('api/v1/staff/promotions/:propertyId')
@UseGuards(JwtAuthGuard)
export class StaffPromotionsController {
  constructor(private readonly db: PrismaClient) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async workspace(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    if (actor.lockedStation || actor.id.startsWith('assist_')) throw new ForbiddenException();
    const scoped = actor.roles.filter((role) => role.propertyId === propertyId);
    const owner = await ownsProperty(this.db, actor, propertyId);
    if (!owner && !scoped.length) throw new ForbiddenException();

    const allOutlets = owner || scoped.some((role) => !role.outletId);
    const outletIds = scoped.flatMap((role) => (role.outletId ? [role.outletId] : []));
    const [property, outlets] = await Promise.all([
      this.db.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: { baseCurrency: true, timeZone: true },
      }),
      this.db.outlet.findMany({
        where: { propertyId, status: 'active', ...(allOutlets ? {} : { id: { in: outletIds } }) },
        select: { id: true, nameI18n: true },
      }),
    ]);
    const discountOutlets = (
      await Promise.all(
        outlets.map(async (outlet) => {
          const right = (await rights(this.db, actor, propertyId, outlet.id)).find(
            (entry) => entry.action === 'discount',
          );
          return right?.allowed
            ? { id: outlet.id, name: label(outlet.nameI18n), limit: right.limit }
            : null;
        }),
      )
    ).filter((outlet) => outlet !== null);

    const visible = outlets.filter(
      ({ id }) =>
        owner ||
        scoped.some(
          (role) =>
            (!role.outletId || role.outletId === id) &&
            ASSISTED_ORDER_ROLES.some((allowed) => allowed === role.role),
        ),
    );
    const rows = visible.length
      ? await this.db.promoCampaign.findMany({
          where: { propertyId, enabled: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const now = new Date();
    const campaigns = rows.flatMap((row) => {
      const result = PromotionCampaignSchema.safeParse(row.settings);
      if (!result.success) return [];
      const settings = result.data;
      const outlets = visible.filter(
        (outlet) => !settings.outletIds.length || settings.outletIds.includes(outlet.id),
      );
      if (!outlets.length) return [];
      const startsAt = localInstant(settings.startsAt, property.timeZone);
      const endsAt = localInstant(settings.endsAt, property.timeZone);
      if (endsAt && endsAt <= now) return [];
      const hasCodeAccess =
        owner ||
        scoped.some(
          (role) =>
            ['manager', 'property_admin'].includes(role.role) &&
            (!role.outletId || outlets.some((outlet) => outlet.id === role.outletId)),
        );
      const capped =
        (settings.maxUses != null && row.uses >= settings.maxUses) ||
        (settings.budgetMinor != null && row.spentMinor >= BigInt(settings.budgetMinor));
      const active = isPromotionActive(
        {
          isActive: true,
          startsAt,
          endsAt,
          daysOfWeek: settings.daysOfWeek,
          dailyStart: settings.dailyStart,
          dailyEnd: settings.dailyEnd,
        },
        property.timeZone,
        now,
      );
      return [
        {
          id: row.id,
          name: settings.name,
          kind: settings.kind,
          value: settings.value,
          outlets: outlets.map((outlet) => label(outlet.nameI18n)),
          channels: settings.channels,
          codeRequired: !!row.code,
          code: hasCodeAccess ? row.code : null,
          menuSections: settings.menuSections,
          restrictedItems: settings.menuItemIds.length,
          minimumMinor: settings.minimumMinor,
          startsAt,
          endsAt,
          status: capped ? 'limit_reached' : active ? 'active' : 'scheduled',
        },
      ];
    });

    return { ...property, campaigns, discountOutlets, canManage: owner };
  }
}

function label(value: unknown) {
  const names = value as Record<string, string> | null;
  return names?.en ?? Object.values(names ?? {})[0] ?? 'Outlet';
}
