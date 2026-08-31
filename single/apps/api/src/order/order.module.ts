import { Module } from '@nestjs/common';
import { OrderController } from './order.controller.js';
import { OrderService } from './order.service.js';
import { CartModule } from '../cart/cart.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [CartModule, AuthModule],
  controllers: [OrderController],
  providers: [OrderService],
  exports: [OrderService],
})
export class OrderModule {}
