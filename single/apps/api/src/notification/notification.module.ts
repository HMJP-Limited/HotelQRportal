import { BullModule } from '@nestjs/bullmq';
import { NotificationCoreModule } from './notification-core.module.js';
import { NotificationEngine } from './notification-engine.service.js';
import { NotificationScheduler, NotificationProcessor } from './notification-scheduler.js';
import { NotificationCentreController } from './notification-centre.controller.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ReportMail } from '../reports/report-mail.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { SmsSettingsService } from './sms-settings.service.js';
import { SmsSettingsController } from './sms-settings.controller.js';
import { Module } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { TermiiAdapter } from './termii.adapter.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationController } from './notification.controller.js';

@Module({
  imports: [
    PrismaModule,
    PrivacyModule,
    AuthModule,
    NotificationCoreModule,
    ReportsModule,
    BullModule.registerQueue({ name: 'notification-centre' }),
  ],
  controllers: [NotificationController, SmsSettingsController, NotificationCentreController],
  providers: [
    NotificationService,
    TermiiAdapter,
    SmsSettingsService,
    NotificationEngine,
    NotificationScheduler,
    NotificationProcessor,
    ReportMail,
    ReportCrypto,
  ],
  exports: [NotificationService],
})
export class NotificationModule {}
