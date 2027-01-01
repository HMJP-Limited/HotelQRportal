import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PrinterService } from '../printer/printer.service.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';

@Processor('printer')
export class PrinterProcessor extends WorkerHost {
  constructor(
    private readonly printers: PrinterService,
    private readonly realtime: RealtimeGateway,
  ) {
    super();
  }

  process(job: Job<unknown, unknown, string>) {
    return runCorrelatedJob(job, async () => {
      const notify = (outletId: string, id: string) =>
        this.realtime.emitOrderUpdated(outletId, { outletId, id });
      if (job.name === 'accept-paid-kitchen') {
        let accepted = false;
        await this.printers.acceptPayments((outlet, id) => {
          accepted = true;
          notify(outlet, id);
        });
        // Dispatch gateway copies immediately too, but leave idle ticks lightweight.
        if (!accepted) {
          if (await this.printers.hasPendingPrint()) return this.printers.dispatchPending();
          return;
        }
      } else if (job.name !== 'dispatch-thermal-tickets') {
        throw new Error(`Unsupported printer job: ${job.name}`);
      }
      const queued = await this.printers.enqueueEligible(100, notify);
      return { queued, ...(await this.printers.dispatchPending()) };
    });
  }
}
