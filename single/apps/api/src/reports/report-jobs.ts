import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { shiftDigests } from './shift-reports.js';
import { checkTargets } from '../manager/outlet-targets.js';
import { directorDigests } from './director-digest.js';
import { addStatement } from '../hotel-view/statement.js';
import { NotificationPolicyService } from '../notification/notification-policy.service.js';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import {
  notificationLocale,
  renderNotificationTemplate,
} from '../notification/notification-catalogue.js';
import { ReportEmailError, tokenHash } from './report-mail.js';
import { withReportComparison } from './report-comparison.js';
import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Prisma } from '@prisma/client';
import { Queue, type Job } from 'bullmq';
import { randomUUID, createHash } from 'node:crypto';
import { ReportScheduleSchema, ReportPackSchema, ReportFormatSchema } from '@hotelqr/contracts';
import { ReportsService, asJson, reportSafeError } from './reports.service.js';
import { ReportRenderer } from './report-renderer.js';
import { collectReportSnapshot } from './report-snapshot.js';
import { dueOccurrences } from './report-calendar.js';
import { runCorrelatedJob } from '../telemetry/correlation.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
const digest = (body: Buffer) => createHash('sha256').update(body).digest('hex');
@Injectable()
export class ReportJobs implements OnModuleInit {
  private readonly logger = new Logger(ReportJobs.name);
  constructor(
    private readonly reports: ReportsService,
    private readonly renderer: ReportRenderer,
    @InjectQueue('reports-tick') private readonly tick: Queue,
    @InjectQueue('report-generation') private readonly generation: Queue,
    @InjectQueue('report-delivery') private readonly delivery: Queue,
    @Optional() private readonly notificationPolicy?: NotificationPolicyService,
    @Optional() private readonly notificationLedger?: NotificationLedgerService,
    @Optional() private readonly loyalty?: LoyaltyService,
  ) {}
  async onModuleInit() {
    await this.tick.upsertJobScheduler(
      'reports-dispatch-v1',
      { every: 60_000 },
      { name: 'dispatch', data: {}, opts: { removeOnComplete: 5, removeOnFail: 20 } },
    );
  }
  async dispatch(now = new Date()) {
    await checkTargets(this.reports.db, now).catch(() =>
      this.logger.warn('Outlet target check unavailable'),
    );
    await shiftDigests(this.reports.db, this.reports.mail, now, this.loyalty).catch(() =>
      this.logger.warn('Shift report dispatch unavailable'),
    );
    await directorDigests(this.reports.db, this.reports.mail, now).catch(() =>
      this.logger.warn('Director digest dispatch unavailable'),
    );
    const db = this.reports.db;
    const schedules = await db.reportSchedule.findMany({
      where: { status: 'active', nextRunAt: { lte: now } },
      orderBy: { nextRunAt: 'asc' },
      take: 25,
    });
    for (const schedule of schedules) {
      try {
        const actor = await this.reports.permissions.actor(schedule.ownerId);
        await this.reports.assertScope(actor, schedule);
        const parsed = ReportScheduleSchema.strip().parse(schedule);
        const recipientIds = await this.reports.validateRecipients(actor, parsed);
        const due = dueOccurrences(parsed, schedule.nextRunAt, now);
        await db.$transaction(async (tx) => {
          const changed = await tx.reportSchedule.updateMany({
            where: {
              id: schedule.id,
              status: 'active',
              revision: schedule.revision,
              nextRunAt: schedule.nextRunAt,
            },
            data: {
              nextRunAt: due.nextRunAt,
              lastRunAt: now,
              lastError: due.omitted
                ? `${due.omitted} older missed periods were omitted; the latest three periods were queued. Generate older periods on demand.`
                : null,
            },
          });
          if (!changed.count) return;
          for (const occurrence of due.occurrences) {
            const scopeKey = createHash('sha256')
              .update(
                JSON.stringify([schedule.pack, [...schedule.outletIds].sort(), schedule.timeZone]),
              )
              .digest('hex')
              .slice(0, 16);
            const sourceKey = `scheduled-${schedule.id}-${occurrence.start}-${occurrence.endExclusive}-${scopeKey}`;
            await tx.reportRun.upsert({
              where: { sourceKey },
              create: {
                propertyId: schedule.propertyId,
                ownerId: schedule.ownerId,
                scheduleId: schedule.id,
                sourceKey,
                title: schedule.title,
                pack: schedule.pack,
                frequency: schedule.frequency,
                timeZone: schedule.timeZone,
                localFrom: occurrence.from,
                localTo: occurrence.to,
                periodStart: new Date(occurrence.start),
                periodEnd: new Date(occurrence.endExclusive),
                outletIds: schedule.outletIds,
                formats: schedule.formats,
                recipientIds,
                channels: schedule.channels,
                expiresAt: new Date(now.getTime() + schedule.retentionDays * 86400000),
              },
              update: {},
            });
          }
          await tx.auditLog.create({
            data: {
              propertyId: schedule.propertyId,
              actorType: 'system',
              action: 'report_schedule.dispatched',
              targetType: 'report_schedule',
              targetId: schedule.id,
              after: { periods: due.occurrences.length, omitted: due.omitted },
            },
          });
        });
      } catch (error) {
        await db.reportSchedule.updateMany({
          where: { id: schedule.id, revision: schedule.revision },
          data: { status: 'paused', lastError: reportSafeError(error) },
        });
        await this.reports.audit.log({
          actorType: 'system',
          propertyId: schedule.propertyId,
          action: 'report_schedule.paused_error',
          targetType: 'report_schedule',
          targetId: schedule.id,
        });
      }
    }
    // Durable rows are the outbox. Publishing is retried on every tick; a Redis
    // restart cannot lose a queued run or a pending delivery.
    const waiting = await db.reportRun.findMany({
      where: {
        expiresAt: { gt: now },
        nextAttemptAt: { lte: now },
        OR: [{ status: 'queued' }, { status: 'processing', leaseUntil: { lt: now } }],
      },
      select: { id: true, attempts: true },
      take: 20,
      orderBy: { createdAt: 'asc' },
    });
    for (const run of waiting)
      await this.generation.add(
        'generate',
        { id: run.id },
        { jobId: `report-${run.id}-${run.attempts}`, removeOnComplete: true, removeOnFail: 30 },
      );
    await db.reportDelivery.updateMany({
      where: { channel: 'email', status: 'sending', leaseUntil: { lt: now } },
      data: {
        status: 'unknown',
        lastError:
          'The worker stopped during SMTP delivery. This message may already have arrived; review before retrying.',
        leaseToken: null,
      },
    });
    const deliveries = await db.reportDelivery.findMany({
      where: {
        nextAttemptAt: { lte: now },
        OR: [
          { status: 'pending' },
          { channel: 'in_app', status: 'sending', leaseUntil: { lt: now } },
        ],
      },
      select: { id: true, attempts: true },
      take: 100,
      orderBy: { createdAt: 'asc' },
    });
    for (const row of deliveries)
      await this.delivery.add(
        'deliver',
        { id: row.id },
        { jobId: `delivery-${row.id}-${row.attempts}`, removeOnComplete: true, removeOnFail: 100 },
      );
    await this.expire(now);
    return { scheduled: schedules.length, queued: waiting.length, deliveries: deliveries.length };
  }
  async generate(id: string) {
    const { db } = this.reports,
      token = randomUUID(),
      now = new Date();
    const claimed = await db.reportRun.updateMany({
      where: {
        id,
        nextAttemptAt: { lte: now },
        expiresAt: { gt: now },
        OR: [{ status: 'queued' }, { status: 'processing', leaseUntil: { lt: now } }],
      },
      data: {
        status: 'processing',
        attempts: { increment: 1 },
        leaseToken: token,
        leaseUntil: new Date(now.getTime() + 15 * 60_000),
        error: null,
      },
    });
    if (!claimed.count) return { skipped: true };
    const run = await db.reportRun.findUniqueOrThrow({ where: { id } });
    const keys: string[] = [];
    try {
      const actor = await this.reports.permissions.actor(run.ownerId);
      await this.reports.assertScope(actor, run);
      if (run.scheduleId) {
        const schedule = await db.reportSchedule.findUnique({ where: { id: run.scheduleId } });
        if (schedule?.status === 'paused') throw Error('Schedule is paused');
      }
      const pack = ReportPackSchema.parse(run.pack);
      const snapshot = await runWithTenantScope([run.propertyId], () =>
        db.$transaction(
          async (tx) =>
            addStatement(
              tx,
              run,
              await withReportComparison(
                tx,
                { ...run, pack },
                await collectReportSnapshot(tx, { ...run, pack }, now),
              ),
            ),
          {
            isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
            timeout: 45_000,
          },
        ),
      );
      const snapshotKey = `reports/${run.propertyId}/${run.id}/snapshot-${token}.json.enc`,
        body = Buffer.from(JSON.stringify(snapshot));
      keys.push(snapshotKey);
      const track = async (key: string) => {
        const result = await db.reportRun.updateMany({
          where: { id, status: 'processing', leaseToken: token },
          data: { cleanupKeys: { push: key } },
        });
        if (!result.count) throw Error('Report generation lease lost');
      };
      await track(snapshotKey);
      await this.reports.storage.put(snapshotKey, body);
      const logo = await db.brandAsset
        .findFirst({ where: { propertyId: run.propertyId, kind: 'logo' }, select: { data: true } })
        .catch(() => null);
      const formats = run.formats.map((value) => ReportFormatSchema.parse(value));
      const files = await this.renderer.render(
        snapshot,
        formats,
        logo?.data ? Buffer.from(logo.data) : undefined,
      );
      const artifacts: Prisma.ReportArtifactCreateManyInput[] = [];
      for (const [format, file] of files) {
        const objectKey = `reports/${run.propertyId}/${run.id}/${token}.${format}.enc`;
        keys.push(objectKey);
        await track(objectKey);
        await this.reports.storage.put(objectKey, file);
        artifacts.push({
          propertyId: run.propertyId,
          runId: run.id,
          format,
          objectKey,
          sizeBytes: file.byteLength,
          sha256: digest(file),
        });
      }
      const preview = {
        summary: snapshot.summary,
        currencies: [
          ...new Set(
            snapshot.tables.flatMap((t) =>
              t.rows.map((r) => r.currency).filter((v) => typeof v === 'string'),
            ),
          ),
        ],
        tables: snapshot.tables.map((t) => ({
          ...t,
          rows: t.rows.slice(0, 30),
          rowCount: t.rows.length,
        })),
        definitions: snapshot.definitions,
        scope: snapshot.scope,
      };
      await db.$transaction(async (tx) => {
        const updated = await tx.reportRun.updateMany({
          where: { id, status: 'processing', leaseToken: token },
          data: {
            status: 'ready',
            snapshotKey,
            snapshotHash: digest(body),
            generatedAt: now,
            quality: snapshot.quality,
            preview: asJson(preview),
            warnings: snapshot.warnings,
            leaseToken: null,
            leaseUntil: null,
            cleanupKeys: run.cleanupKeys.filter((key) => !keys.includes(key)),
          },
        });
        if (!updated.count) throw Error('Report publication lease was lost');
        await tx.reportArtifact.deleteMany({ where: { runId: id } });
        await tx.reportArtifact.createMany({ data: artifacts });
        for (const recipientId of run.recipientIds)
          for (const channel of run.channels)
            await tx.reportDelivery.upsert({
              where: { runId_recipientId_channel: { runId: id, recipientId, channel } },
              create: { propertyId: run.propertyId, runId: id, recipientId, channel },
              update: {},
            });
        await tx.auditLog.create({
          data: {
            actorId: run.ownerId,
            actorType: 'system',
            propertyId: run.propertyId,
            action: 'report.ready',
            targetType: 'report_run',
            targetId: id,
            after: {
              revision: run.revision,
              quality: snapshot.quality,
              files: artifacts.map((a) => ({
                format: a.format,
                sha256: a.sha256,
                sizeBytes: a.sizeBytes,
              })),
            },
          },
        });
      });
      return { ready: true };
    } catch (error) {
      for (const key of keys) await this.reports.storage.remove(key).catch(() => undefined);
      const current = await db.reportRun.findUnique({ where: { id } });
      const retry = current && current.attempts < 3;
      await db.reportRun.updateMany({
        where: { id, status: 'processing', leaseToken: token },
        data: {
          status: retry ? 'queued' : 'failed',
          leaseToken: null,
          leaseUntil: null,
          error: reportSafeError(error),
          nextAttemptAt: new Date(Date.now() + Math.min(3600, 60 * 2 ** run.attempts) * 1000),
        },
      });
      this.logger.warn(`Report ${id} generation did not complete (attempt ${run.attempts})`);
      return { failed: true };
    }
  }
  async deliver(id: string) {
    const db = this.reports.db,
      now = new Date(),
      token = randomUUID();
    const claimed = await db.reportDelivery.updateMany({
      where: {
        id,
        nextAttemptAt: { lte: now },
        OR: [
          { status: 'pending' },
          { channel: 'in_app', status: 'sending', leaseUntil: { lt: now } },
        ],
      },
      data: {
        status: 'sending',
        attempts: { increment: 1 },
        leaseToken: token,
        leaseUntil: new Date(now.getTime() + 2 * 60_000),
      },
    });
    if (!claimed.count) return { skipped: true };
    const delivery = await db.reportDelivery.findUniqueOrThrow({
      where: { id },
      include: { run: true, recipient: true },
    });
    const notificationAttempt =
      delivery.channel === 'email'
        ? await this.notificationLedger?.beginReportAttempt(delivery)
        : null;
    try {
      const { run, recipient } = delivery;
      if (run.status !== 'ready' || run.expiresAt <= now)
        throw new Error('Report is unavailable or expired');
      const owner = await this.reports.permissions.actor(run.ownerId);
      await this.reports.permissions.owner(owner, run.propertyId);
      if (run.scheduleId) {
        const schedule = await db.reportSchedule.findUnique({ where: { id: run.scheduleId } });
        if (schedule?.status === 'paused') throw new Error('Schedule is paused');
      }
      const person = await this.reports.permissions.actor(recipient.userId);
      await this.reports.permissions.recipientScope(person, recipient, run.pack, run.outletIds);
      if (delivery.channel === 'in_app') {
        if (!recipient.inAppEnabled) throw Error('In-app delivery is disabled');
        await db.$transaction(async (tx) => {
          const active = await tx.reportDelivery.updateMany({
            where: { id, status: 'sending', leaseToken: token },
            data: {
              status: 'delivered',
              deliveredAt: now,
              leaseToken: null,
              leaseUntil: null,
              lastError: null,
            },
          });
          if (!active.count) return;
          await tx.reportNotification.upsert({
            where: { deliveryId: id },
            create: {
              propertyId: run.propertyId,
              userId: person.id,
              runId: run.id,
              deliveryId: id,
              title: run.title,
              body: `${run.localFrom} – ${run.localTo} · ${run.quality} · Version ${run.revision}`,
            },
            update: {},
          });
        });
        return { delivered: true };
      }
      const channel = await db.reportEmailChannel.findUnique({
        where: { propertyId: run.propertyId },
      });
      if (!channel?.enabled || channel.testedRevision !== channel.revision)
        throw Error('Email channel is disabled or unverified');
      if (
        !recipient.emailEnabled ||
        !recipient.emailVerifiedAt ||
        recipient.verifiedEmail !== person.email ||
        recipient.suppressedReason
      )
        throw Error('Email recipient is unverified, disabled or suppressed');
      const isOwner = await this.reports.permissions.ownerFor(person, run.propertyId);
      const link = `${this.reports.publicOrigin(isOwner)}/${isOwner ? 'reports/library' : 'reports'}?report=${run.id}`;
      const messageId = `<hotelqr-report-${delivery.id}@${channel.fromEmail.split('@')[1]}>`;
      await db.reportDelivery.updateMany({
        where: { id, leaseToken: token },
        data: {
          messageId,
          provider: channel.provider,
          recipientAddressHash: tokenHash(person.email.trim().toLowerCase()),
        },
      });
      let rendered: { subject: string; body: string } | undefined;
      if (this.notificationPolicy) {
        const rule = await this.notificationPolicy.rule(run.propertyId, 'report.ready');
        if (!rule.enabled || !rule.channels.includes('email'))
          throw Error('Email event rule is disabled');
        const property = await db.property.findUniqueOrThrow({
          where: { id: run.propertyId },
          select: { name: true, locale: true },
        });
        const template = await this.notificationPolicy.template(
          run.propertyId,
          'report.ready',
          'email',
          notificationLocale(property.locale),
        );
        rendered =
          delivery.notificationPayloadEnc && this.notificationLedger
            ? this.notificationLedger.open(run.propertyId, id, delivery.notificationPayloadEnc)
            : renderNotificationTemplate(
                template,
                {
                  hotel_name: property.name,
                  report_title: run.title,
                  period: `${run.localFrom} to ${run.localTo} (${run.timeZone})`,
                  quality: run.quality,
                  version: String(run.revision),
                  report_url: link,
                },
                'email',
              );
        if (!rendered.body.includes(link))
          rendered.body += '\n\nSign in to view the report: ' + link;
        await db.reportDelivery.updateMany({
          where: { id, leaseToken: token },
          data: {
            notificationTemplateRevision: delivery.notificationPayloadEnc
              ? (delivery.notificationTemplateRevision ?? template.revision)
              : template.revision,
            notificationTemplateLocale: delivery.notificationPayloadEnc
              ? (delivery.notificationTemplateLocale ?? template.locale)
              : template.locale,
            ...(this.notificationLedger
              ? {
                  notificationPayloadEnc: this.notificationLedger.seal(
                    run.propertyId,
                    id,
                    rendered,
                  ),
                }
              : {}),
          },
        });
      }
      let acceptedByProvider = false;
      let providerMessageId: string | undefined;
      try {
        providerMessageId = await this.reports.mail.send(
          channel,
          person.email,
          rendered?.subject ?? `${run.title} · ${run.localFrom} to ${run.localTo}`,
          rendered?.body ??
            `${run.title}\nPeriod: ${run.localFrom} to ${run.localTo} (${run.timeZone})\n${run.quality.toUpperCase()} · Version ${run.revision}\n\nYour report is available in HotelQR. Sign in to view and download it:\n${link}\n\nAccess is checked each time you open the report. This email contains no financial or staff detail. Manage notification preferences on your Reports page.`,
          messageId,
        );
        acceptedByProvider = true;
        await db.reportDelivery.updateMany({
          where: { id, leaseToken: token },
          data: { providerMessageId },
        });
      } catch (error) {
        const detail = error as { code?: string; responseCode?: number; command?: string };
        const ambiguous =
          !detail.responseCode &&
          (detail.command === 'DATA' ||
            (['ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'ESOCKET'].includes(detail.code ?? '') &&
              (!detail.command || detail.command === 'CONN')));
        const permanent = Boolean(detail.responseCode && detail.responseCode >= 500);
        const status = acceptedByProvider
          ? 'unknown'
          : error instanceof ReportEmailError
            ? error.deliveryState === 'pending' && delivery.attempts >= 5
              ? 'failed'
              : error.deliveryState
            : ambiguous
              ? 'unknown'
              : permanent || delivery.attempts >= 5
                ? 'failed'
                : 'pending';
        await db.reportDelivery.updateMany({
          where: { id, status: 'sending', leaseToken: token },
          data: {
            status,
            lastError:
              status === 'unknown'
                ? 'Email provider acknowledgement was lost. The message may have arrived; review before retrying.'
                : status === 'failed'
                  ? 'The email provider rejected the recipient or sender. Correct the channel or recipient before retrying.'
                  : 'Email delivery was deferred; check the channel if retries fail.',
            nextAttemptAt: new Date(
              Date.now() +
                Math.max(
                  Math.min(3600, 60 * 2 ** delivery.attempts),
                  error instanceof ReportEmailError ? error.retryAfterSeconds : 0,
                ) *
                  1000,
            ),
            leaseToken: null,
            leaseUntil: null,
          },
        });
        if (notificationAttempt)
          await this.notificationLedger!.finishReportAttempt(
            notificationAttempt.id,
            status === 'pending' ? 'queued' : status,
            channel.provider,
            providerMessageId,
            'Email provider did not confirm delivery',
          );
        return { deferred: true };
      }
      await db.reportDelivery.updateMany({
        where: { id, status: 'sending', leaseToken: token },
        data: { status: 'accepted', lastError: null, leaseToken: null, leaseUntil: null },
      });
      await this.reports.audit.log({
        actorType: 'system',
        propertyId: run.propertyId,
        action: 'report_delivery.accepted',
        after: { provider: channel.provider, providerMessageId: providerMessageId ?? null },
        targetType: 'report_delivery',
        targetId: id,
      });
      if (notificationAttempt)
        await this.notificationLedger!.finishReportAttempt(
          notificationAttempt.id,
          'accepted',
          channel.provider,
          providerMessageId,
        );
      return { accepted: true };
    } catch {
      await db.reportDelivery.updateMany({
        where: { id, status: 'sending', leaseToken: token },
        data: {
          status: 'cancelled',
          lastError:
            'Delivery stopped because account, permission, schedule, report or channel access changed.',
          leaseToken: null,
          leaseUntil: null,
        },
      });
      if (notificationAttempt)
        await this.notificationLedger!.finishReportAttempt(
          notificationAttempt.id,
          'cancelled',
          undefined,
          undefined,
          'Account, permissions, event rule or channel access changed',
        );
      return { cancelled: true };
    }
  }
  async expire(now = new Date()) {
    const db = this.reports.db;
    // Remove abandoned generation objects only after the generation lease ends.
    const abandoned = await db.reportRun.findMany({
      where: {
        cleanupKeys: { isEmpty: false },
        OR: [{ status: { not: 'processing' } }, { status: 'processing', leaseUntil: { lt: now } }],
      },
      take: 20,
    });
    for (const run of abandoned) {
      const removed: string[] = [];
      for (const key of run.cleanupKeys) {
        try {
          await this.reports.storage.remove(key);
          removed.push(key);
        } catch {
          /* Retry on the next dispatcher tick. */
        }
      }
      if (removed.length)
        await db.reportRun.updateMany({
          where: {
            id: run.id,
            cleanupKeys: { equals: run.cleanupKeys },
            leaseToken: run.leaseToken,
          },
          data: { cleanupKeys: run.cleanupKeys.filter((k) => !removed.includes(k)) },
        });
    }
    const runs = await db.reportRun.findMany({
      where: { hold: false, expiresAt: { lt: now }, cleanedAt: null },
      include: { artifacts: true },
      take: 10,
    });
    for (const run of runs) {
      const claimed = await db.reportRun.updateMany({
        where: { id: run.id, hold: false, expiresAt: { lt: now } },
        data: { status: 'expired', preview: Prisma.JsonNull, leaseToken: null, leaseUntil: null },
      });
      if (!claimed.count) continue;
      await db.reportDelivery.updateMany({
        where: { runId: run.id, status: { in: ['pending', 'sending'] } },
        data: { status: 'cancelled', lastError: 'Report retention period ended' },
      });
      try {
        for (const key of [
          ...run.artifacts.map((a) => a.objectKey),
          ...(run.snapshotKey ? [run.snapshotKey] : []),
          ...run.cleanupKeys,
        ])
          await this.reports.storage.remove(key);
        await db.reportRun.updateMany({
          where: { id: run.id, status: 'expired' },
          data: { cleanedAt: now, cleanupKeys: [] },
        });
      } catch {
        this.logger.warn(`Report ${run.id} retention cleanup will be retried`);
      }
    }
  }
}
@Processor('reports-tick', { concurrency: 1 })
export class ReportTickProcessor extends WorkerHost {
  constructor(private readonly jobs: ReportJobs) {
    super();
  }
  process(job: Job) {
    return runCorrelatedJob(job, () => this.jobs.dispatch());
  }
}
@Processor('report-generation', { concurrency: 1, lockDuration: 120_000 })
export class ReportGenerationProcessor extends WorkerHost {
  constructor(private readonly jobs: ReportJobs) {
    super();
  }
  process(job: Job<{ id: string }>) {
    return runCorrelatedJob(job, () => this.jobs.generate(job.data.id));
  }
}
@Processor('report-delivery', { concurrency: 2 })
export class ReportDeliveryProcessor extends WorkerHost {
  constructor(private readonly jobs: ReportJobs) {
    super();
  }
  process(job: Job<{ id: string }>) {
    return runCorrelatedJob(job, () => this.jobs.deliver(job.data.id));
  }
}
