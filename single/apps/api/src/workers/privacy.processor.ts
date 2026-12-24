import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PhoneRetentionService } from '../privacy/phone-retention.service.js';
import { DeliveryProofService } from '../staff/delivery-proof.service.js';
import { currentCorrelationId, runCorrelatedJob } from '../telemetry/correlation.js';
import { RetentionPolicyService } from '../privacy/retention-policy.service.js';
import { FinancialArchiveService } from '../privacy/financial-archive.service.js';

@Processor('privacy')
export class PrivacyProcessor extends WorkerHost {
  private readonly logger = new Logger(PrivacyProcessor.name);

  constructor(
    private readonly retention: PhoneRetentionService,
    private readonly deliveryProofs: DeliveryProofService,
    private readonly policies: RetentionPolicyService,
    private readonly archives: FinancialArchiveService,
  ) {
    super();
  }

  async process(job: Job<unknown, unknown, string>) {
    return runCorrelatedJob(job, () => this.processCorrelated(job));
  }

  private async processCorrelated(job: Job<unknown, unknown, string>) {
    if (job.name === 'archive-prior-year-financial-records') {
      const archived = await this.archives.archivePreviousYear();
      return { archived: archived.length };
    }
    if (job.name === 'purge-expired-operational-data') {
      const purged = {
        ...(await this.policies.purgeOperationalData()),
        aiActivity: await this.policies.purgeAiActivity(),
      };
      if (purged.abandonedCarts + purged.pushSubscriptions + purged.aiActivity > 0) {
        this.logger.log({
          event: 'privacy.operational_data_purged',
          ...purged,
          correlationId: currentCorrelationId(),
        });
      }
      return purged;
    }
    if (job.name === 'purge-expired-delivery-proofs') {
      let total = 0;
      let count: number;
      do {
        count = await this.deliveryProofs.purgeExpired();
        total += count;
      } while (count === 100);
      if (total > 0)
        this.logger.log({
          event: 'privacy.delivery_proofs_purged',
          count: total,
          correlationId: currentCorrelationId(),
        });
      return { purged: total };
    }
    if (job.name !== 'purge-expired-phones') {
      throw new Error(`Unsupported privacy job: ${job.name}`);
    }
    let total = 0;
    let count: number;
    do {
      count = await this.retention.purgeExpiredPhones();
      total += count;
    } while (count === 500);
    if (total > 0)
      this.logger.log({
        event: 'privacy.phone_data_purged',
        count: total,
        correlationId: currentCorrelationId(),
      });
    return { purged: total };
  }
}
