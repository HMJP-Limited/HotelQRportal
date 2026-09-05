import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  AdminLoyaltyController,
  GuestLoyaltyController,
  MobileLoyaltyController,
} from './loyalty.controller.js';
import { MobileLoyaltyGuard } from './mobile-loyalty.guard.js';
import { PmsModule } from '../pms/pms.module.js';
import { LoyaltyService } from './loyalty.service.js';

@Module({
  imports: [AuthModule, PmsModule],
  controllers: [GuestLoyaltyController, MobileLoyaltyController, AdminLoyaltyController],
  providers: [LoyaltyService, MobileLoyaltyGuard],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
