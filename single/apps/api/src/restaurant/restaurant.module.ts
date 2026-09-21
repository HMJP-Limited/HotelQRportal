import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantAdminController, RestaurantStaffController } from './restaurant.controller.js';
import { MenuCategoryService } from './menu-category.service.js';
import { TableOperationsService } from './table-operations.service.js';

@Module({
  imports: [AuthModule],
  controllers: [RestaurantAdminController, RestaurantStaffController],
  providers: [MenuCategoryService, TableOperationsService],
  exports: [MenuCategoryService, TableOperationsService],
})
export class RestaurantModule {}
