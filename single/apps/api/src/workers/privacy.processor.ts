import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PhoneRetentionService } from '../privacy/phone-retention.service.js';

@Processor('privacy')
export class PrivacyProcessor extends WorkerHost {
  private readonly logger = new Logger(PrivacyProcessor.name);

  constructor(private readonly retention: PhoneRetentionService) {
    super();
  }

  async process(job: Job<unknown, unknown, string>) {
    if (job.name !== 'purge-expired-phones') {
      throw new Error(`Unsupported privacy job: ${job.name}`);
    }
    let total = 0;
    let count: number;
    do {
      count = await this.retention.purgeExpiredPhones();
      total += count;
    } while (count === 500);
    if (total > 0) this.logger.log(`Purged expired phone data for ${total} guest sessions`);
    return { purged: total };
  }
}
