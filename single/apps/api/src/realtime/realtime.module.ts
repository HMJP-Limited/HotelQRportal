import { Module, Global } from '@nestjs/common';
import { RealtimeGateway } from './realtime.gateway.js';
import { AuthModule } from '../auth/auth.module.js';
import { StaffRevocationService } from './staff-revocation.service.js';

@Global()
@Module({
  imports: [AuthModule],
  providers: [StaffRevocationService, RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
