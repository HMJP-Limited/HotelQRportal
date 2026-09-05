import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class PrinterScheduler implements OnModuleInit {
  constructor(@InjectQueue('printer') private readonly queue: Queue) {}

  async onModuleInit() {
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
