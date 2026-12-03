import { PaymentModule } from '../payment/payment.module.js';
import { PmsModule } from '../pms/pms.module.js';
import { AssistedPaymentPolicy } from '../order/assisted-payment-policy.js';
import { HandoverController } from './handover.controller.js';
import { CheckController } from './check.controller.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantAdminController, RestaurantStaffController } from './restaurant.controller.js';
import { MenuCategoryService } from './menu-category.service.js';
import { TableOperationsService } from './table-operations.service.js';

@Module({
  imports: [AuthModule, PaymentModule, PmsModule],
  controllers: [
    RestaurantAdminController,
    RestaurantStaffController,
    CheckController,
    HandoverController,
  ],
  providers: [AssistedPaymentPolicy, MenuCategoryService, TableOperationsService],
  exports: [MenuCategoryService, TableOperationsService],
})
export class RestaurantModule {}
