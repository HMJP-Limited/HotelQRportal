import { Module } from '@nestjs/common';
import { SessionController } from './session.controller.js';
import { SessionService } from './session.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { QrRateLimitService } from './qr-rate-limit.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SessionController],
  providers: [SessionService, QrRateLimitService],
  exports: [SessionService],
})
export class SessionModule {}
