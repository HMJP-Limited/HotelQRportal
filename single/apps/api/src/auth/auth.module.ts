import { StaffTeamController } from './staff-team.controller.js';
import { StaffInvitationMail } from './staff-invitation-mail.js';
import { NotificationCoreModule } from '../notification/notification-core.module.js';
import { ReportMail } from '../reports/report-mail.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { GuestSessionGuard } from './guards/guest-session.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { SsoService } from './sso.service.js';
import { ScimBearerGuard } from './scim.guard.js';
import { ScimController } from './scim.controller.js';
import { ScimService } from './scim.service.js';
import { AuditModule } from '../audit/audit.module.js';
import { MfaService } from './mfa.service.js';
import { ModernAuthService } from './modern-auth.service.js';
import { StaffManagementService } from './staff-management.service.js';
import { StaffSetupService } from './staff-setup.service.js';
import { StaffAuthThemeService } from './staff-auth-theme.service.js';
import { StaffAuthThemeController } from './staff-auth-theme.controller.js';
import { StaffAccessController } from './staff-access.controller.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { StaffCardsService } from './staff-cards.service.js';
import { AuthBrandingService } from './auth-branding.service.js';

@Module({
  imports: [AuditModule, NotificationCoreModule],
  controllers: [
    StaffTeamController,
    AuthController,
    ScimController,
    StaffAuthThemeController,
    StaffAccessController,
  ],
  providers: [
    StaffInvitationMail,
    ReportMail,
    ReportCrypto,
    AuthBrandingService,
    StaffAccessConfigService,
    StaffCardsService,
    AuthService,
    SsoService,
    ScimService,
    ScimBearerGuard,
    GuestSessionGuard,
    JwtAuthGuard,
    RolesGuard,
    MfaService,
    ModernAuthService,
    StaffManagementService,
    StaffSetupService,
    StaffAuthThemeService,
  ],
  exports: [
    AuthService,
    GuestSessionGuard,
    JwtAuthGuard,
    RolesGuard,
    MfaService,
    ModernAuthService,
    StaffManagementService,
    StaffSetupService,
  ],
})
export class AuthModule {}
