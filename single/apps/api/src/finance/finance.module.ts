import { CartModule } from '../cart/cart.module.js';
import { ServiceChargesController } from './service-charges.controller.js';
import { CheckoutMethodsController } from './checkout-methods.controller.js';
import { ManualPaymentsController } from './manual-payments.controller.js';
import { SettlementController } from './settlement.controller.js';
import { TillController } from './till.controller.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

@Module({
  imports: [AuthModule, CartModule],
  controllers: [
    ServiceChargesController,
    CheckoutMethodsController,
    ManualPaymentsController,
    FinanceController,
    TillController,
    SettlementController,
  ],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
