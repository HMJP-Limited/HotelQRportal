import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { GuestSessionGuard } from './guards/guest-session.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, GuestSessionGuard, JwtAuthGuard, RolesGuard],
  exports: [AuthService, GuestSessionGuard, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
