import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PaymentService } from '../payment/payment.service.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('payment')
export class PaymentProcessor extends WorkerHost {
  constructor(private readonly payments: PaymentService) {
    super();
  }

  process(job: Job<unknown, unknown, string>) {
    return runCorrelatedJob(job, () => {
      if (job.name !== 'reconcile-pending') {
        throw new Error(`Unsupported payment job: ${job.name}`);
      }
      return this.payments.reconcilePending();
    });
  }
}
