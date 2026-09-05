import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PmsService } from '../pms/pms.service.js';
import { currentCorrelationId, runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('pms')
export class PmsProcessor extends WorkerHost {
  private readonly logger = new Logger(PmsProcessor.name);

  constructor(private readonly pmsService: PmsService) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    return runCorrelatedJob(job, () => this.processCorrelated(job));
  }

  private async processCorrelated(job: Job<any, any, string>): Promise<any> {
    this.logger.debug({
      event: 'worker.job_started',
      queue: 'pms',
      jobId: job.id,
      jobName: job.name,
      correlationId: currentCorrelationId(),
    });
    if (job.name === 'reconcile-pending') return this.pmsService.reconcilePending();
    const { orderId } = job.data;

    this.logger.log({
      event: 'pms.post_started',
      orderId,
      correlationId: currentCorrelationId(),
    });

    return this.pmsService.postFolio(orderId);
  }
}
