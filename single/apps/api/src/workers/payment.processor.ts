import { CollectionsService } from '../payment/collections.service.js';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PaymentService } from '../payment/payment.service.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('payment')
export class PaymentProcessor extends WorkerHost {
  constructor(
    private readonly payments: PaymentService,
    private readonly collections: CollectionsService,
  ) {
    super();
  }

  process(job: Job<unknown, unknown, string>) {
    return runCorrelatedJob(job, async () => {
      if (job.name !== 'reconcile-pending') {
        throw new Error(`Unsupported payment job: ${job.name}`);
      }
      const result = await this.payments.reconcilePending();
      await this.collections.reconcile();
      return result;
    });
  }
}
