import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';
import { OrderModule } from '../order/order.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [OrderModule, AuthModule],
  controllers: [StaffController],
  providers: [StaffService],
  exports: [StaffService],
})
export class StaffModule {}
