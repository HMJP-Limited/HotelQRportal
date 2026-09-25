import { Global, Module } from '@nestjs/common';
import { IntegrationConfigController } from './integration-config.controller.js';
import { IntegrationConfigService } from './integration-config.service.js';

@Global()
@Module({
  controllers: [IntegrationConfigController],
  providers: [IntegrationConfigService],
  exports: [IntegrationConfigService],
})
export class IntegrationConfigModule {}
