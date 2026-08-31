import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class PmsScheduler implements OnModuleInit {
  constructor(@InjectQueue('pms') private readonly queue: Queue) {}

  async onModuleInit() {
    await this.queue.add(
      'reconcile-pending',
      {},
      {
        jobId: 'pending-pms-reconciliation',
        repeat: { every: 60_000, immediately: true },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
  }
}
