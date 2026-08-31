import { Module } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { TermiiAdapter } from './termii.adapter.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationController } from './notification.controller.js';

@Module({
  imports: [PrismaModule, PrivacyModule, AuthModule],
  controllers: [NotificationController],
  providers: [NotificationService, TermiiAdapter],
  exports: [NotificationService],
})
export class NotificationModule {}
