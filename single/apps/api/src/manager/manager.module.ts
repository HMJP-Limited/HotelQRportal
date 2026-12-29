import { HotelOperations } from './hotel-operations.js';
import { SalesRetirementController } from './sales-retirement.controller.js';
import { DirectorController } from './director.controller.js';
import { StaffAiService } from '../support/staff-ai.service.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { FirsModule } from '../firs/firs.module.js';
import { OversightController } from './oversight.controller.js';
import { ShiftDutyController } from './shift-duty.controller.js';
import { ShiftPlanController } from './shift-plan.controller.js';
import { PosOperationsController } from './pos-operations.controller.js';
import { TransactionsController } from './transactions.controller.js';
import { Module } from '@nestjs/common';
import { ManagerController } from './manager.controller.js';
import { ManagerService } from './manager.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentModule } from '../payment/payment.module.js';
import { PmsModule } from '../pms/pms.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';

@Module({
  imports: [
    FirsModule,
    PrismaModule,
    AuditModule,
    AuthModule,
    PaymentModule,
    PmsModule,
    LoyaltyModule,
  ],
  controllers: [
    HotelOperations,
    SalesRetirementController,
    DirectorController,
    OversightController,
    ShiftPlanController,
    ShiftDutyController,
    PosOperationsController,
    ManagerController,
    TransactionsController,
  ],
  providers: [ManagerService, StaffAiService, ReportCrypto],
  exports: [ManagerService],
})
export class ManagerModule {}
