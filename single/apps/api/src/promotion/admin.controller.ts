import { Temporal } from '@js-temporal/polyfill';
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
import {
  PromoChannelSchema,
  PromotionCampaignSchema,
  type PromotionCampaign,
} from '@hotelqr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ownsProperty } from '../manager/order-deletion.js';
import { hotelService, menuSection } from '../menu/menu.service.js';
import { effectivePriceMinor } from '../menu/promotion.js';
import { campaignSelection, localInstant } from './campaigns.js';

const write = z.strictObject({
  revision: z.int().nonnegative(),
  settings: PromotionCampaignSchema,
});
const preview = z.strictObject({
  settings: PromotionCampaignSchema,
  outlet: z.uuid(),
  channel: PromoChannelSchema,
  at: z.string().datetime().optional(),
  items: z
    .array(z.strictObject({ id: z.uuid(), quantity: z.int().min(1).max(99) }))
    .min(1)
    .max(50),
});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

@Controller('api/v1/admin/properties/:propertyId/promotions')
@UseGuards(JwtAuthGuard)
export class PromotionAdminController {
  constructor(
    private readonly db: PrismaClient,
    private readonly auth: AuthService,
  ) {}

  private async property(id: string, staff: StaffUserData) {
    if (!(await ownsProperty(this.db, staff, id))) throw new ForbiddenException();
    return this.db.property.findUniqueOrThrow({
      where: { id },
      select: { id: true, timeZone: true, baseCurrency: true },
    });
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() staff: StaffUserData,
  ) {
    const property = await this.property(propertyId, staff);
    const [campaigns, outlets, products] = await Promise.all([
      this.db.promoCampaign.findMany({ where: { propertyId }, orderBy: { createdAt: 'desc' } }),
      this.db.outlet.findMany({
        where: { propertyId, status: 'active' },
        select: { id: true, nameI18n: true },
      }),
      this.db.menuItem.findMany({
        where: { propertyId },
        select: {
          id: true,
          baseNameI18n: true,
          outletMenuItems: { where: { outlet: { status: 'active' } }, select: { outletId: true } },
        },
      }),
    ]);
    const label = (value: unknown) => {
      const values = value as Record<string, string> | null;
      return values?.en ?? Object.values(values ?? {})[0] ?? 'Unnamed';
    };
    return {
      ...property,
      campaigns: campaigns.map(({ id, revision, settings, uses, spentMinor }) => ({
        id,
        revision,
        settings,
        uses,
        spentMinor: String(spentMinor),
      })),
      outlets: outlets.map((outlet) => ({ id: outlet.id, name: label(outlet.nameI18n) })),
      products: products.map((product) => ({
        id: product.id,
        name: label(product.baseNameI18n),
        outlets: product.outletMenuItems.map((o) => o.outletId),
      })),
    };
  }

  @Post()
  create(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() staff: StaffUserData,
    @Headers('x-step-up-token') token: string,
    @Body(new ZodValidationPipe(write)) input: z.infer<typeof write>,
  ) {
    return this.save(propertyId, staff, token, input);
  }

  @Put(':id')
  edit(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() staff: StaffUserData,
    @Headers('x-step-up-token') token: string,
    @Body(new ZodValidationPipe(write)) input: z.infer<typeof write>,
  ) {
    return this.save(propertyId, staff, token, input, id);
  }

  private async save(
    propertyId: string,
    staff: StaffUserData,
    token: string,
    { settings, revision }: z.infer<typeof write>,
    id?: string,
  ) {
    const property = await this.property(propertyId, staff);
    if (!this.auth.verifyStepUp(token, staff.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this campaign change.' },
      });
    this.validateDates(settings, property.timeZone);
    try {
      return await this.db.$transaction(async (tx) => {
        const [outlets, products] = await Promise.all([
          tx.outlet.count({ where: { propertyId, id: { in: settings.outletIds } } }),
          tx.menuItem.count({ where: { propertyId, id: { in: settings.menuItemIds } } }),
        ]);
        if (
          outlets !== new Set(settings.outletIds).size ||
          products !== new Set(settings.menuItemIds).size
        )
          throw new BadRequestException('Choose outlets and products within this hotel.');
        const before = id
          ? await tx.promoCampaign.findFirstOrThrow({ where: { id, propertyId } })
          : null;
        if ((before?.revision ?? 0) !== revision)
          throw new ConflictException('This campaign changed. Reload and review your edits.');
        const data = { code: settings.code, enabled: settings.enabled, settings };
        const result = before
          ? await tx.promoCampaign.update({
              where: { id: before.id, propertyId, revision },
              data: { ...data, revision: { increment: 1 } },
            })
          : await tx.promoCampaign.create({ data: { propertyId, ...data } });
        await tx.auditLog.create({
          data: {
            propertyId,
            actorType: 'staff',
            actorId: staff.id,
            targetType: 'promotion_campaign',
            targetId: result.id,
            action: before ? 'promotion.updated' : 'promotion.created',
            before: before?.settings ?? Prisma.JsonNull,
            after: settings,
          },
        });
        return { id: result.id, revision: result.revision };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('A campaign already uses this code at this hotel.');
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
        throw new ConflictException('This campaign changed. Reload and review your edits.');
      throw error;
    }
  }

  private validateDates(settings: PromotionCampaign, zone: string) {
    localInstant(settings.startsAt, zone);
    localInstant(settings.endsAt, zone);
  }

  @Post('preview')
  async preview(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() staff: StaffUserData,
    @Body(new ZodValidationPipe(preview)) body: z.infer<typeof preview>,
  ) {
    const property = await this.property(propertyId, staff);
    this.validateDates(body.settings, property.timeZone);
    const at = body.at ? new Date(body.at) : new Date();
    const rows = await this.db.outletMenuItem.findMany({
      where: {
        outletId: body.outlet,
        outlet: { propertyId },
        isAvailable: true,
        menuItemId: { in: body.items.map((item) => item.id) },
      },
      include: { menuItem: { include: { category: true } }, promotions: true },
    });
    const lines = body.items.map(({ id, quantity }) => {
      const row = rows.find((item) => item.menuItemId === id);
      if (!row) throw new BadRequestException('Choose available products from the preview outlet.');
      return {
        menuItemId: id,
        section: hotelService(row.menuItem.sourceData) ? 'services' : menuSection(row.menuItem),
        listMinor: row.priceMinor * quantity,
        saleMinor: effectivePriceMinor(row, property.timeZone, at) * quantity,
      };
    });
    const { winner, code, prices } = campaignSelection(
      [
        {
          id: '00000000-0000-4000-8000-000000000000',
          propertyId,
          code: body.settings.code,
          enabled: true,
          revision: 1,
          settings: body.settings,
          uses: 0,
          spentMinor: 0n,
          createdAt: at,
          updatedAt: at,
        },
      ],
      {
        propertyId,
        outletId: body.outlet,
        timeZone: property.timeZone,
        channel: body.channel,
        code: body.settings.code,
        at,
      },
      lines,
    );
    return {
      currency: property.baseCurrency,
      promotion: winner?.detail ?? null,
      code,
      listMinor: lines.reduce((sum, line) => sum + line.listMinor, 0),
      netMinor: prices.reduce((sum, amount) => sum + amount, 0),
    };
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  async report(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() staff: StaffUserData,
    @Query('from') from?: string,
    @Query('through') through?: string,
  ) {
    const property = await this.property(propertyId, staff);
    if (
      (from && !date.safeParse(from).success) ||
      (through && !date.safeParse(through).success) ||
      (from && through && from > through)
    )
      throw new BadRequestException('Choose a valid report date range.');
    const start = from ? localInstant(from + 'T00:00', property.timeZone) : null;
    const end = through ? localInstant(through + 'T00:00', property.timeZone) : null;
    // Include the entire final hotel day, even where its offset changes.
    const dayEnd = end ? Temporal.PlainDate.from(through!).add({ days: 1 }).toString() : null;
    const until = dayEnd ? localInstant(dayEnd + 'T00:00', property.timeZone) : null;
    const rows = await this.db.$queryRaw<
      {
        id: string;
        name: string;
        channel: string;
        outlet: string;
        currency: string;
        orders: number;
        inactive: number;
        list: string;
        discounts: string;
        net: string;
      }[]
    >`
      SELECT r."campaignId" AS id, r."campaignName" AS name, r.channel,
             coalesce(d."nameI18n"->>'en',r."outletId") AS outlet, r.currency, count(*)::int AS orders,
             count(*) FILTER (WHERE o.status IN ('cart_pending','cancelled','voided','expired','refunded'))::int AS inactive,
             sum(r."listSubtotalMinor")::text AS list, sum(r."discountMinor")::text AS discounts,
             sum(r."netSubtotalMinor")::text AS net
      FROM promo_redemptions r JOIN promo_campaigns c ON c.id=r."campaignId"
      JOIN active_orders o ON o.id=r."orderId" LEFT JOIN outlets d ON d.id=r."outletId"
      WHERE c."propertyId"=${propertyId} AND (${start}::timestamp IS NULL OR r."createdAt">=${start})
        AND (${until}::timestamp IS NULL OR r."createdAt"<${until})
      GROUP BY r."campaignId",r."campaignName",r.channel,d."nameI18n",r."outletId",r.currency
      ORDER BY r."campaignName",outlet,r.channel`;
    return { timeZone: property.timeZone, rows };
  }
}
