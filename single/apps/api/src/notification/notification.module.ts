import { Module } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { TermiiAdapter } from './termii.adapter.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  providers: [NotificationService, TermiiAdapter],
  exports: [NotificationService],
})
export class NotificationModule {}
