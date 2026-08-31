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
} from './admin.services.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [AdminController],
  providers: [
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
  ],
  exports: [
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
  ],
})
export class AdminModule {}
