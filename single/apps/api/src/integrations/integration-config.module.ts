import { AuthModule } from '../auth/auth.module.js';
import { IntegrationKeys } from './integration-keys.js';
import { Global, Module } from '@nestjs/common';
import { IntegrationConfigController } from './integration-config.controller.js';
import { IntegrationConfigService } from './integration-config.service.js';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [IntegrationConfigController],
  providers: [IntegrationConfigService, IntegrationKeys],
  exports: [IntegrationConfigService, IntegrationKeys],
})
export class IntegrationConfigModule {}
