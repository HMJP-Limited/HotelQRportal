import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PrinterService } from '../printer/printer.service.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('printer')
export class PrinterProcessor extends WorkerHost {
  constructor(private readonly printers: PrinterService) {
    super();
  }

  process(job: Job<unknown, unknown, string>) {
    return runCorrelatedJob(job, async () => {
      if (job.name !== 'dispatch-thermal-tickets') {
        throw new Error(`Unsupported printer job: ${job.name}`);
      }
      const queued = await this.printers.enqueueEligible();
      return { queued, ...(await this.printers.dispatchPending()) };
    });
  }
}
