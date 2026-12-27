import { Departments } from './teams.js';
import { CartModule } from '../cart/cart.module.js';
import { Module } from '@nestjs/common';
import {
  DepartmentController,
  ServiceController,
  StaffServiceRequestController,
} from './service.controller.js';
import { ServiceCallService } from './service.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [CartModule, PrismaModule, RealtimeModule, AuthModule],
  controllers: [DepartmentController, ServiceController, StaffServiceRequestController],
  providers: [ServiceCallService, Departments],
  exports: [ServiceCallService],
})
export class ServiceModule {}
