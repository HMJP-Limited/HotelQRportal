import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PmsService } from '../pms/pms.service.js';

@Processor('pms')
export class PmsProcessor extends WorkerHost {
  private readonly logger = new Logger(PmsProcessor.name);

  constructor(private readonly pmsService: PmsService) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.debug(`Processing PMS job ${job.id} of type ${job.name} with data`, job.data);
    if (job.name === 'reconcile-pending') return this.pmsService.reconcilePending();
    const { orderId } = job.data;

    this.logger.log(`Posting order ${orderId} to PMS...`);

    return this.pmsService.postFolio(orderId);
  }
}
