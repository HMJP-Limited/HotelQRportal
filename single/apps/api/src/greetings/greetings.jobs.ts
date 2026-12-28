import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { GreetingsService, mode } from './greetings.service.js';
@Processor('staff-greetings')
export class GreetingsJobs extends WorkerHost implements OnModuleInit {
  constructor(
    @InjectQueue('staff-greetings') private queue: Queue,
    private service: GreetingsService,
  ) {
    super();
  }
  async onModuleInit() {
    if (process.env.GREETINGS_MODE === 'live')
      await this.queue.upsertJobScheduler(
        'greetings-v1',
        { every: 60000 },
        { name: 'dispatch', data: {}, opts: { removeOnComplete: 3, removeOnFail: 20 } },
      );
  }
  async process() {
    const propertyId = process.env.GREETINGS_PROPERTY_ID;
    if (!propertyId || mode(propertyId) !== 'live') return;
    await runWithTenantScope([propertyId], async () => {
      const due = await this.service.db.greetingCampaign.findMany({
        where: { propertyId, status: 'scheduled', scheduledAt: { lte: new Date() } },
      });
      let errors = 0;
      for (const c of due)
        try {
          await this.service.dispatch(c);
        } catch {
          errors++;
          Logger.warn('Greeting dispatch held for campaign ' + c.id, 'Greetings');
        }
      if (errors) throw Error('Check tracking, sender and greeting approval before retrying.');
    });
  }
}
