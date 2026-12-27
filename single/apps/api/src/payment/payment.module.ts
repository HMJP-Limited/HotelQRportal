import { PaystackLab, TestWebhook } from './paystack-lab.controller.js';
import { PaystackOperations } from './paystack-operations.controller.js';
import { DistributionController } from './distribution.controller.js';
import { CollectionsService } from './collections.service.js';
import {
  CollectionAdmin,
  CollectionEvents,
  GuestCollections,
  StaffCollections,
  GuestWallet,
} from './collections.controller.js';
import { MobileLoyaltyGuard } from '../loyalty/mobile-loyalty.guard.js';
import { Module } from '@nestjs/common';
import { PaymentController } from './payment.controller.js';
import { configuredPspAdapter, PaymentService, PSP_ADAPTER } from './payment.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConfigService } from '@nestjs/config';

@Module({
  imports: [AuthModule],
  controllers: [
    PaystackLab,
    TestWebhook,
    PaystackOperations,
    DistributionController,
    PaymentController,
    CollectionAdmin,
    CollectionEvents,
    GuestCollections,
    StaffCollections,
    GuestWallet,
  ],
  providers: [
    CollectionsService,
    MobileLoyaltyGuard,
    { provide: PSP_ADAPTER, useFactory: configuredPspAdapter, inject: [ConfigService] },
    PaymentService,
  ],
  exports: [PaymentService, CollectionsService],
})
export class PaymentModule {}
