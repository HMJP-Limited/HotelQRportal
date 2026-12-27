import { ShiftBalancesController } from './shift-balances.controller.js';
import { OfflineFinanceController } from './offline-finance.controller.js';
import { DayScheduler, DayRulesController } from './pos-day.js';
import { SummaryController } from './pos-summary.js';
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
    ShiftBalancesController,
    OfflineFinanceController,
    DayRulesController,
    SummaryController,
    ServiceChargesController,
    CheckoutMethodsController,
    ManualPaymentsController,
    FinanceController,
    TillController,
    SettlementController,
  ],
  providers: [FinanceService, DayScheduler],
  exports: [FinanceService],
})
export class FinanceModule {}
