import { ScopedTask } from '../staff/tasks.js';
import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  CreateMenuCategorySchema,
  MergeTablesSchema,
  SplitTablesSchema,
  TransferOrderTableSchema,
  UpdateMenuCategorySchema,
  type CreateMenuCategory,
  type MergeTables,
  type SplitTables,
  type TransferOrderTable,
  type UpdateMenuCategory,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { MenuCategoryService } from './menu-category.service.js';
import { TableOperationsService } from './table-operations.service.js';

@Controller('api/v1/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RestaurantAdminController {
  constructor(
    private readonly categories: MenuCategoryService,
    private readonly tables: TableOperationsService,
  ) {}

  @Get('menu-categories')
  @ScopedTask('manager', 'catalogue.read', 'catalogue.edit', 'restaurant.read')
  @Roles('group_admin', 'property_admin', 'manager')
  listCategories(@Query('propertyId') propertyId: string, @CurrentUser() actor: StaffUserData) {
    return this.categories.list(propertyId, actor);
  }

  @Post('menu-categories')
  @Roles('group_admin', 'property_admin')
  createCategory(
    @Body(new ZodValidationPipe(CreateMenuCategorySchema)) body: CreateMenuCategory,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.categories.create(body, actor);
  }

  @Put('menu-categories/:id')
  @Roles('group_admin', 'property_admin')
  updateCategory(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateMenuCategorySchema)) body: UpdateMenuCategory,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.categories.update(id, body, actor);
  }

  @Get('table-merges')
  @ScopedTask('manager', 'restaurant.read')
  @Roles('group_admin', 'property_admin', 'manager')
  listTableMerges(@Query('outletId') outletId: string, @CurrentUser() actor: StaffUserData) {
    return this.tables.listMerges(outletId, actor);
  }

  @Post('table-merges')
  @Roles('group_admin', 'property_admin')
  mergeTables(
    @Body(new ZodValidationPipe(MergeTablesSchema)) body: MergeTables,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.tables.merge(body, actor);
  }

  @Post('table-merges/:id/split')
  @Roles('group_admin', 'property_admin')
  splitTables(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(SplitTablesSchema)) body: SplitTables,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.tables.split(id, body, actor);
  }
}

@Controller('api/v1/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RestaurantStaffController {
  constructor(private readonly tables: TableOperationsService) {}

  @Post('orders/:id/table-transfer')
  @Roles('cashier', 'waiter', 'front_desk', 'manager', 'property_admin', 'group_admin')
  transferOrder(
    @Param('id') orderId: string,
    @Body(new ZodValidationPipe(TransferOrderTableSchema)) body: TransferOrderTable,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.tables.transferOrder(orderId, body, actor);
  }
}
