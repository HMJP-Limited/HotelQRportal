import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnModuleInit } from '@nestjs/common';
import { type Job, type Queue } from 'bullmq';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { BrevoTracking } from './brevo-tracking.js';

@Processor('brevo-tracking', { concurrency: 2 })
export class BrevoTrackingJobs extends WorkerHost implements OnModuleInit {
  constructor(
    @InjectQueue('brevo-tracking') private readonly queue: Queue,
    private readonly tracking: BrevoTracking,
  ) {
    super();
  }
  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'brevo-tracking-v1',
      { every: 180000 },
      { name: 'dispatch', data: {}, opts: { removeOnComplete: 2, removeOnFail: 10 } },
    );
  }
  async process(job: Job<{ propertyId?: string }>) {
    if (job.name === 'dispatch') {
      for (const { propertyId } of await this.tracking.properties()) {
        await this.queue.add(
          'sync',
          { propertyId },
          { jobId: 'brevo-sync-' + propertyId, removeOnComplete: true, removeOnFail: true },
        );
      }
    } else if (job.name === 'sync' && job.data.propertyId) {
      const propertyId = job.data.propertyId;
      await runWithTenantScope([propertyId], () => this.tracking.sync(propertyId));
    }
  }
}
