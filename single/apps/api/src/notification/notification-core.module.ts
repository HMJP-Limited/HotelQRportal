import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import { NotificationPolicyService } from './notification-policy.service.js';
import { NotificationLedgerService } from './notification-ledger.service.js';
@Module({
  imports: [PrismaModule, PrivacyModule, AuditModule],
  providers: [ReportPermissions, NotificationPolicyService, NotificationLedgerService],
  exports: [NotificationPolicyService, NotificationLedgerService],
})
export class NotificationCoreModule {}
