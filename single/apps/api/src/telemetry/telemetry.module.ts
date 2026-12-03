import { AuthModule } from '../auth/auth.module.js';
import { Module } from '@nestjs/common';
import { TelemetryController } from './telemetry.controller.js';

@Module({ imports: [AuthModule], controllers: [TelemetryController] })
export class TelemetryModule {}
