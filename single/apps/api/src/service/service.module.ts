import { Module } from '@nestjs/common';
import { ServiceController } from './service.controller.js';
import { ServiceCallService } from './service.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [PrismaModule, RealtimeModule, AuthModule],
  controllers: [ServiceController],
  providers: [ServiceCallService],
})
export class ServiceModule {}
