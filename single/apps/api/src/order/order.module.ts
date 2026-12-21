import { OwnerOrdersController } from './owner-orders.js';
import { BreakfastController } from './breakfast.controller.js';
import { DepartmentDispatch } from '../service/dispatch.js';
import { PosMenusController } from './pos-menu.js';
import { ServiceModule } from '../service/service.module.js';
import { AssistedPaymentPolicy } from './assisted-payment-policy.js';
import { AssistedOrderController } from './assisted.controller.js';
import { MenuModule } from '../menu/menu.module.js';
import { Module } from '@nestjs/common';
import { OrderController } from './order.controller.js';
import { OrderService } from './order.service.js';
import { CartModule } from '../cart/cart.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { PmsModule } from '../pms/pms.module.js';
import { FirsModule } from '../firs/firs.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { PaymentModule } from '../payment/payment.module.js';

@Module({
  imports: [
    CartModule,
    MenuModule,
    ServiceModule,
    AuthModule,
    ConsentModule,
    PmsModule,
    FirsModule,
    LoyaltyModule,
    PaymentModule,
  ],
  controllers: [
    OwnerOrdersController,
    BreakfastController,
    PosMenusController,
    OrderController,
    AssistedOrderController,
  ],
  providers: [DepartmentDispatch, OrderService, AssistedPaymentPolicy],
  exports: [OrderService],
})
export class OrderModule {}
