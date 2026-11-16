import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Queue, Job } from 'bullmq';
import { NotificationEngine } from './notification-engine.service.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
@Injectable()
export class NotificationScheduler implements OnModuleInit {
  constructor(
    @InjectQueue('notification-centre') private readonly queue: Queue,
    private readonly engine: NotificationEngine,
  ) {}
  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'notification-dispatch-v1',
      { every: 5000 },
      { name: 'dispatch', data: {}, opts: { removeOnComplete: 5, removeOnFail: 20 } },
    );
    await this.queue.upsertJobScheduler(
      'notification-retention-v1',
      { every: 3600000 },
      { name: 'retention', data: {}, opts: { removeOnComplete: 2, removeOnFail: 10 } },
    );
  }
  async dispatch() {
    const db = this.engine.db,
      now = new Date();
    await db.notificationDelivery.updateMany({
      where: { status: 'sending', leaseUntil: { lt: now } },
      data: {
        status: 'unknown',
        leaseToken: null,
        leaseUntil: null,
        lastError:
          'Worker acknowledgement was lost. The message may have arrived; review before retrying.',
      },
    });
    await db.notificationAttempt.updateMany({
      where: { status: 'sending', createdAt: { lt: new Date(now.getTime() - 120000) } },
      data: { status: 'unknown', error: 'Worker acknowledgement was lost', completedAt: now },
    });
    await db.notificationDelivery.updateMany({
      where: { status: 'queued', expiresAt: { lte: now } },
      data: { status: 'cancelled', lastError: 'Notification expired before delivery' },
    });
    const events = await db.notificationEvent.findMany({
      where: {
        status: 'pending',
        nextAttemptAt: { lte: now },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });
    for (const event of events)
      await runWithTenantScope([event.propertyId], () => this.engine.materialize(event.id));
    const rows = await db.notificationDelivery.findMany({
      where: { status: 'queued', nextAttemptAt: { lte: now } },
      take: 50,
      orderBy: { createdAt: 'asc' },
      select: { id: true, propertyId: true, attempts: true },
    });
    for (const row of rows)
      await this.queue.add(
        'deliver',
        { id: row.id, propertyId: row.propertyId },
        {
          jobId: `notification-${row.id}-${row.attempts}`,
          removeOnComplete: true,
          removeOnFail: 20,
        },
      );
    return { queued: rows.length, events: events.length };
  }
  async purge() {
    const db = this.engine.db,
      now = new Date();
    await db.notificationDelivery.updateMany({
      where: { contentExpiresAt: { lte: now }, payloadEnc: { not: null } },
      data: { payloadEnc: null },
    });
    await db.reportDelivery.updateMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - 7 * 86400000) },
        notificationPayloadEnc: { not: null },
      },
      data: { notificationPayloadEnc: null },
    });
    await db.notificationDelivery.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 90 * 86400000) } },
    });
    await db.notificationEvent.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 90 * 86400000) } },
    });
    return { purged: true };
  }
}
@Processor('notification-centre', { concurrency: 2 })
export class NotificationProcessor extends WorkerHost {
  constructor(
    private readonly scheduler: NotificationScheduler,
    private readonly engine: NotificationEngine,
  ) {
    super();
  }
  async process(job: Job) {
    if (job.name === 'dispatch') return this.scheduler.dispatch();
    if (job.name === 'retention') return this.scheduler.purge();
    if (job.name === 'deliver' && typeof job.data.propertyId === 'string')
      return runWithTenantScope([job.data.propertyId], () => this.engine.deliver(job.data.id));
    throw new Error('Unknown notification job');
  }
}
