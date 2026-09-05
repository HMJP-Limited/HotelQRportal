import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { WebhookService } from '../webhook/webhook.service.js';
import { WebhookScheduler } from './webhook.scheduler.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('webhook')
export class WebhookProcessor extends WorkerHost {
  constructor(
    private readonly webhooks: WebhookService,
    private readonly scheduler: WebhookScheduler,
  ) {
    super();
  }
  process(job: Job<{ deliveryId: string }, unknown, string>) {
    return runCorrelatedJob(job, () => {
      if (job.name === 'dispatch-pending') return this.scheduler.dispatch();
      if (job.name === 'deliver')
        return this.webhooks.deliver(
          job.data.deliveryId,
          job.attemptsMade + 1,
          Number(job.opts.attempts ?? 1),
        );
      throw new Error(`Unsupported webhook job: ${job.name}`);
    });
  }
}
