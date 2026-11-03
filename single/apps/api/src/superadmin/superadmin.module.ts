import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SuperAdminController } from './superadmin.controller.js';
import { SuperAdminService } from './superadmin.service.js';
import { StaffAppearanceController } from './staff-appearance.controller.js';
import { StaffAppearanceService } from './staff-appearance.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SuperAdminController, StaffAppearanceController],
  providers: [SuperAdminService, StaffAppearanceService],
  exports: [SuperAdminService],
})
export class SuperAdminModule {}
