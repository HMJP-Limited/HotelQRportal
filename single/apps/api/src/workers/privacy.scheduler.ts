import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class PrivacyScheduler implements OnModuleInit {
  constructor(@InjectQueue('privacy') private readonly queue: Queue) {}

  async onModuleInit() {
    await Promise.all([
      this.queue.add(
        'purge-expired-phones',
        {},
        {
          jobId: 'phone-retention-sweep',
          repeat: { every: 60 * 60 * 1_000, immediately: true },
          removeOnComplete: 24,
          removeOnFail: 100,
        },
      ),
      this.queue.add(
        'purge-expired-delivery-proofs',
        {},
        {
          jobId: 'delivery-proof-retention-sweep',
          repeat: { every: 60 * 60 * 1_000, immediately: true },
          removeOnComplete: 24,
          removeOnFail: 100,
        },
      ),
    ]);
  }
}
