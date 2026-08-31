import { Module } from '@nestjs/common';
import { PaymentController } from './payment.controller.js';
import { configuredPspAdapter, PaymentService, PSP_ADAPTER } from './payment.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConfigService } from '@nestjs/config';

@Module({
  imports: [AuthModule],
  controllers: [PaymentController],
  providers: [
    { provide: PSP_ADAPTER, useFactory: configuredPspAdapter, inject: [ConfigService] },
    PaymentService,
  ],
  exports: [PaymentService],
})
export class PaymentModule {}
