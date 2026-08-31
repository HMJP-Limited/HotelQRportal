import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import {
  AdminPropertyService,
  AdminOutletService,
  AdminMenuItemService,
  AdminOutletMenuService,
  AdminUserService,
  AdminQrService,
  AdminPrivacyService,
  AdminLocationService,
} from './admin.services.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [AdminController],
  providers: [
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
    AdminLocationService,
  ],
  exports: [
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
    AdminLocationService,
  ],
})
export class AdminModule {}
