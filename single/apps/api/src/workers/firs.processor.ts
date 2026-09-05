import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { FirsService } from '../firs/firs.service.js';
import { currentCorrelationId, runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('firs')
export class FirsProcessor extends WorkerHost {
  private readonly logger = new Logger(FirsProcessor.name);

  constructor(private readonly firsService: FirsService) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    return runCorrelatedJob(job, () => this.processCorrelated(job));
  }

  private async processCorrelated(job: Job<any, any, string>): Promise<any> {
    this.logger.debug({
      event: 'worker.job_started',
      queue: 'firs',
      jobId: job.id,
      jobName: job.name,
      correlationId: currentCorrelationId(),
    });
    if (job.name === 'reconcile-pending') return this.firsService.reconcilePending();
    const { orderId, type } = job.data;

    this.logger.log({
      event: 'firs.transmit_started',
      orderId,
      invoiceType: type,
      correlationId: currentCorrelationId(),
    });

    if (type === 'b2c') {
      return this.firsService.transmitB2C(orderId);
    }

    return this.firsService.transmitB2B(
      orderId,
      String(job.data.buyerTin ?? ''),
      String(job.data.buyerName ?? ''),
    );
  }
}
