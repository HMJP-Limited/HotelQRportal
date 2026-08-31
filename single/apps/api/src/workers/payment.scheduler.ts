import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class PaymentScheduler implements OnModuleInit {
  constructor(@InjectQueue('payment') private readonly queue: Queue) {}

  async onModuleInit() {
    await this.queue.add(
      'reconcile-pending',
      {},
      {
        jobId: 'pending-payment-reconciliation',
        repeat: { every: 15 * 60 * 1_000, immediately: true },
        removeOnComplete: 96,
        removeOnFail: 100,
      },
    );
  }
}
