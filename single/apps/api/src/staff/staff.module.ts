import { CloudflareController } from './cloudflare.controller.js';
import { ChannelController } from '../foundation/channel.controller.js';
import { DirectController } from '../foundation/direct.controller.js';
import { NightScheduler } from '../foundation/night-scheduler.js';
import { ClockBridge } from '../foundation/time-bridge.js';
import { HoldExpiry } from '../foundation/hold-expiry.js';
import { DeskController } from './desk.controller.js';
import { FoundationController } from '../foundation/foundation.controller.js';
import { ResourcesController } from './resources.controller.js';
import { BackupSettingsController } from './backup-settings.controller.js';
import { UpdateAdmin, UpdateClient } from './pos-updates.controller.js';
import { MobileInboxController } from './mobile-inbox.controller.js';
import { EquipmentController } from './equipment.controller.js';
import { MobileController, MobileAdminController } from './mobile.controller.js';
import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';
import { OrderModule } from '../order/order.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { PaymentModule } from '../payment/payment.module.js';
import { PmsModule } from '../pms/pms.module.js';
import {
  DELIVERY_PROOF_STORE,
  DeliveryProofService,
  S3ProofObjectStore,
} from './delivery-proof.service.js';
import { ConfigService } from '@nestjs/config';

@Module({
  imports: [OrderModule, AuthModule, NotificationModule, PaymentModule, PmsModule],
  controllers: [
    ClockBridge,
    FoundationController,
    DirectController,
    ChannelController,
    DeskController,
    BackupSettingsController,
    CloudflareController,
    ResourcesController,
    UpdateAdmin,
    UpdateClient,
    MobileInboxController,
    EquipmentController,
    StaffController,
    MobileController,
    MobileAdminController,
  ],
  providers: [
    HoldExpiry,
    NightScheduler,
    StaffService,
    DeliveryProofService,
    {
      provide: DELIVERY_PROOF_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new S3ProofObjectStore(config),
    },
  ],
  exports: [StaffService, DeliveryProofService],
})
export class StaffModule {}
