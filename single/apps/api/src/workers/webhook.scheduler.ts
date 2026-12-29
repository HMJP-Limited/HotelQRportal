import { PayrollDispatcher } from '../foundation/pay-dispatch.js';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { WebhookService } from '../webhook/webhook.service.js';
import { correlatedJobData } from '../telemetry/correlation.js';

@Injectable()
export class WebhookScheduler implements OnModuleInit {
  constructor(
    @InjectQueue('webhook') private readonly queue: Queue,
    private readonly webhooks: WebhookService,
    private readonly payroll: PayrollDispatcher,
  ) {}

  async onModuleInit() {
    await this.queue.add(
      'dispatch-pending',
      {},
      {
        jobId: 'pending-webhook-dispatch',
        repeat: { every: 5_000, immediately: true },
        removeOnComplete: 20,
        removeOnFail: 20,
      },
    );
  }

  async dispatch() {
    const pending = await this.webhooks.materializeDeliveries();
    await Promise.all(
      pending.map(({ id }) =>
        this.queue.add('deliver', correlatedJobData({ deliveryId: id }), {
          jobId: `wh-${id}`,
          attempts: 8,
          backoff: { type: 'exponential', delay: 30_000 },
          removeOnComplete: true,
          removeOnFail: true,
        }),
      ),
    );
    await this.payroll.tick();
    return { queued: pending.length };
  }
}
