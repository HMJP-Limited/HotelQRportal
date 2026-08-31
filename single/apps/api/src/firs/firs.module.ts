import { Module } from '@nestjs/common';
import { FirsService } from './firs.service.js';
import { configuredFirsAdapter, FIRS_ADAPTER } from './firs.service.js';
import { ConfigService } from '@nestjs/config';
import { FirsController } from './firs.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [FirsController],
  providers: [
    { provide: FIRS_ADAPTER, useFactory: configuredFirsAdapter, inject: [ConfigService] },
    FirsService,
  ],
  exports: [FirsService],
})
export class FirsModule {}
