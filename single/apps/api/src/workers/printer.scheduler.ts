import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class PrinterScheduler implements OnModuleInit {
  constructor(@InjectQueue('printer') private readonly queue: Queue) {}

  async onModuleInit() {
    // Check the indexed payment outbox without scanning the whole preparation queue.
    await this.queue.add(
      'accept-paid-kitchen',
      {},
      {
        jobId: 'kitchen-payments',
        repeat: { every: 500 },
        removeOnComplete: 10,
        removeOnFail: 50,
      },
    );
    await this.queue.add(
      'dispatch-thermal-tickets',
      {},
      {
        jobId: 'thermal-printer-dispatch',
        repeat: { every: 5_000, immediately: true },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
  }
}
