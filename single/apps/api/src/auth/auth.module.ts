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

@Module({
  imports: [AuditModule],
  controllers: [AuthController, ScimController],
  providers: [
    AuthService,
    SsoService,
    ScimService,
    ScimBearerGuard,
    GuestSessionGuard,
    JwtAuthGuard,
    RolesGuard,
    MfaService,
  ],
  exports: [AuthService, GuestSessionGuard, JwtAuthGuard, RolesGuard, MfaService],
})
export class AuthModule {}
