import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { FirsService } from '../firs/firs.service.js';

@Processor('firs')
export class FirsProcessor extends WorkerHost {
  private readonly logger = new Logger(FirsProcessor.name);

  constructor(private readonly firsService: FirsService) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.debug(`Processing FIRS job ${job.id} of type ${job.name} with data`, job.data);
    if (job.name === 'reconcile-pending') return this.firsService.reconcilePending();
    const { orderId, type } = job.data;

    this.logger.log(`Transmitting order ${orderId} as ${type} to FIRS...`);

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
