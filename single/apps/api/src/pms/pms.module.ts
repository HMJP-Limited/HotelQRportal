import { Module } from '@nestjs/common';
import { PmsService } from './pms.service.js';
import { RoomChargeService } from './room-charge.service.js';
import { RoomStayController } from './room-stay.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';

@Module({
  imports: [AuthModule, AuditModule, PrivacyModule],
  controllers: [RoomStayController],
  providers: [PmsService, RoomChargeService],
  exports: [PmsService, RoomChargeService],
})
export class PmsModule {}
