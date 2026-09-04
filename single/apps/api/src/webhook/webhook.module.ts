import { Module } from '@nestjs/common';
import { WebhookController } from './webhook.controller.js';
import { WebhookSecretService } from './webhook-secret.service.js';
import { WebhookService } from './webhook.service.js';

@Module({
  controllers: [WebhookController],
  providers: [WebhookSecretService, WebhookService],
  exports: [WebhookService],
})
export class WebhookModule {}
