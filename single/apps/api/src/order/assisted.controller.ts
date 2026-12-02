import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import {
  ASSISTED_ORDER_ROLES,
  AssistedDraftSchema,
  AssistedPlacementSchema,
  type AssistedDraft,
  type AssistedPlacement,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { MenuService } from '../menu/menu.service.js';
import { OrderService } from './order.service.js';
import { assistedOutletScope } from './assisted-scope.js';

@Controller('api/v1/staff/assisted-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ASSISTED_ORDER_ROLES)
export class AssistedOrderController {
  constructor(
    private readonly db: PrismaClient,
    private readonly menu: MenuService,
    private readonly orders: OrderService,
  ) {}
  @Get('outlets')
  async outlets(@CurrentUser() actor: StaffUserData) {
    const outlets = await this.db.outlet.findMany({
      where: { ...assistedOutletScope(actor), status: 'active' },
      select: {
        id: true,
        nameI18n: true,
        isAcceptingOrders: true,
        property: { select: { name: true } },
      },
      orderBy: { id: 'asc' },
    });
    return outlets
      .map((outlet) => ({
        id: outlet.id,
        name: String((outlet.nameI18n as Record<string, string>)?.en || 'Outlet'),
        property: outlet.property.name,
        open: outlet.isAcceptingOrders,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  @Get('outlets/:id')
  async context(@CurrentUser() actor: StaffUserData, @Param('id', ParseUUIDPipe) id: string) {
    const outlet = await this.db.outlet.findFirst({
      where: { ...assistedOutletScope(actor), id, status: 'active' },
      select: { propertyId: true, property: { select: { baseCurrency: true } } },
    });
    if (!outlet) throw new NotFoundException('Outlet unavailable');
    const [menu, tables, rooms] = await Promise.all([
      this.menu.getOutletMenu(
        {
          propertyId: outlet.propertyId,
          outletId: id,
          deviceLanguage: 'en',
          displayCurrency: null,
        },
        'en',
      ),
      this.db.table.findMany({
        where: { outletId: id },
        select: { id: true, label: true },
        orderBy: { label: 'asc' },
      }),
      this.db.room.findMany({
        where: { propertyId: outlet.propertyId },
        select: { id: true, number: true },
        orderBy: { number: 'asc' },
      }),
    ]);
    return {
      items: menu.items.filter(
        (item) => item.available && item.currency === outlet.property.baseCurrency,
      ),
      paused: menu.paused,
      rooms,
      tables,
      currency: outlet.property.baseCurrency,
    };
  }
  @Post('review')
  @HttpCode(200)
  review(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(AssistedDraftSchema)) body: AssistedDraft,
  ) {
    return this.orders.assistedOrder(actor, body);
  }
  @Post()
  place(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(AssistedPlacementSchema)) body: AssistedPlacement,
  ) {
    return this.orders.assistedOrder(actor, body);
  }
}
