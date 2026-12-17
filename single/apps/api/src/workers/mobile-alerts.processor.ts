import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { notifyMobile } from '../realtime/mobile-push.js';

// Group overdue tickets into a single reminder per outlet and minute.
@Processor('mobile-alerts')
export class MobileAlerts extends WorkerHost {
  constructor(
    private db: PrismaClient,
    @InjectQueue('mobile-alerts') private queue: Queue,
  ) {
    super();
  }
  async onModuleInit() {
    await this.queue.add(
      'review',
      {},
      {
        repeat: { every: 60000 },
        jobId: 'mobile-attention',
        removeOnComplete: 60,
        removeOnFail: 100,
      },
    );
  }
  async process(job: Job) {
    const when = Number(job.id?.split(':').at(-1));
    const at = Number.isFinite(when) && when > 0 ? when : job.timestamp + job.delay;
    const cutoff = Math.floor(at / 60000) * 60000 - 300000;
    if (Date.now() - cutoff > 600000) return;
    const outlets = await this.db.order.findMany({
      where: {
        status: 'placed',
        isSynthetic: false,
        kdsNotifiedAt: { gte: new Date(cutoff - 60000), lt: new Date(cutoff) },
        outlet: { status: 'active' },
      },
      select: { outletId: true },
      distinct: ['outletId'],
    });
    const results = await Promise.allSettled(
      outlets.map(({ outletId }) =>
        notifyMobile(this.db, outletId, 'placed', undefined, undefined, true),
      ),
    );
    if (results.some((r) => r.status === 'rejected')) throw Error('Escalation delivery incomplete');
  }
}
