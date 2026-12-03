import { FolioController } from './folio.controller.js';
import { Module } from '@nestjs/common';
import { PmsService } from './pms.service.js';
import { RoomChargeService } from './room-charge.service.js';
import { RoomStayController } from './room-stay.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { ReservationHandoffController } from './reservation-handoff.controller.js';
import { ReservationHandoffService } from './reservation-handoff.service.js';

@Module({
  imports: [AuthModule, AuditModule, PrivacyModule],
  controllers: [FolioController, RoomStayController, ReservationHandoffController],
  providers: [PmsService, RoomChargeService, ReservationHandoffService],
  exports: [PmsService, RoomChargeService, ReservationHandoffService],
})
export class PmsModule {}
