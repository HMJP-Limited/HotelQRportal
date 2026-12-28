import { GreetingsService } from '../greetings/greetings.service.js';
import { GreetingsController } from '../greetings/greetings.controller.js';
import { GreetingsJobs } from '../greetings/greetings.jobs.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { BrevoTracking } from './brevo-tracking.js';
import { BrevoTrackingJobs } from './brevo-tracking.jobs.js';
import { NotificationCoreModule } from '../notification/notification-core.module.js';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { ReportPermissions } from './report-permissions.js';
import { ReportStorage, ReportCrypto } from './report-storage.js';
import { ReportMail } from './report-mail.js';
import { ReportRenderer } from './report-renderer.js';
import {
  ReportJobs,
  ReportTickProcessor,
  ReportGenerationProcessor,
  ReportDeliveryProcessor,
} from './report-jobs.js';
@Module({
  imports: [
    LoyaltyModule,
    NotificationCoreModule,
    AuthModule,
    AuditModule,
    BullModule.registerQueue(
      { name: 'staff-greetings' },
      { name: 'reports-tick' },
      { name: 'brevo-tracking' },
      { name: 'report-generation' },
      { name: 'report-delivery' },
    ),
  ],
  controllers: [ReportsController, GreetingsController],
  exports: [ReportsService],
  providers: [
    GreetingsService,
    GreetingsJobs,
    BrevoTracking,
    BrevoTrackingJobs,
    ReportsService,
    ReportPermissions,
    ReportCrypto,
    ReportStorage,
    ReportMail,
    ReportRenderer,
    ReportJobs,
    ReportTickProcessor,
    ReportGenerationProcessor,
    ReportDeliveryProcessor,
  ],
})
export class ReportsModule {}
