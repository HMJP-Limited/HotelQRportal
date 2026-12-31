import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { nativeEmailEvent, type NativeEmailEvent } from './report-provider-events.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient, type ReportRun, type ReportRecipient } from '@prisma/client';
import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import {
  REPORT_PACKS,
  type ReportGenerate,
  type ReportQuery,
  type ReportScheduleInput,
  type ReportSnapshot,
  type ReportFormat,
  ReportRecipientSchema,
  ReportEmailSchema,
  ReportWebhookSchema,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ReportPermissions } from './report-permissions.js';
import { ReportStorage, ReportCrypto } from './report-storage.js';
import {
  ReportMail,
  verificationCode,
  tokenHash,
  equalHash,
  encryptedProviderMap,
} from './report-mail.js';
import { nextOccurrences, dateWindow, localToday } from './report-calendar.js';
import { reportMime } from './report-renderer.js';
import { AuditService } from '../audit/audit.service.js';
import {
  defaultEmailDesign,
  EmailDesignSchema,
  emailDesigns,
  renderEmail,
  staffBadgeNotice,
  staffWelcome,
  staffWelcomeVersion,
  type EmailDesign,
} from './email-template.js';
const hashBuffer = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const asJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const reportSafeError = (error: unknown) =>
  error instanceof BadRequestException
    ? error.message
    : error instanceof Error &&
        [
          'Report file exceeds the 30 MB export limit',
          'Report exceeds the PDF page limit',
        ].includes(error.message)
      ? `${error.message}. Select a narrower period or fewer outlets and generate a new report.`
      : 'Report processing failed. Check report storage and channel configuration, then retry.';
@Injectable()
export class ReportsService {
  constructor(
    readonly db: PrismaClient,
    readonly permissions: ReportPermissions,
    readonly storage: ReportStorage,
    private readonly crypto: ReportCrypto,
    readonly mail: ReportMail,
    readonly audit: AuditService,
    private readonly config: ConfigService,
    @Optional() private readonly notificationLedger?: NotificationLedgerService,
  ) {}
  async meta(actor: StaffUserData) {
    const ids = await this.permissions.ownerProperties(actor);
    const properties = await this.db.property.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        timeZone: true,
        baseCurrency: true,
        outlets: { select: { id: true, nameI18n: true } },
      },
    });
    return { properties, packs: REPORT_PACKS, storageConfigured: this.storage.configured() };
  }
  async assertScope(
    actor: StaffUserData,
    input: { propertyId: string; outletIds: string[]; pack: string },
  ) {
    await this.permissions.owner(actor, input.propertyId);
    await this.permissions.outlets(input.propertyId, input.outletIds);
    if (input.pack === 'access' && input.outletIds.length)
      throw new BadRequestException('Staff/access reports require the complete property scope');
  }
  async selfRecipient(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    return this.db.reportRecipient.upsert({
      where: { propertyId_userId: { propertyId, userId: actor.id } },
      create: {
        propertyId,
        userId: actor.id,
        createdBy: actor.id,
        packs: REPORT_PACKS.map((p) => p.id),
      },
      update: {},
    });
  }
  async validateRecipients(
    actor: StaffUserData,
    input: {
      propertyId: string;
      pack: string;
      outletIds: string[];
      recipientIds: string[];
      channels: string[];
    },
    allowNone = false,
  ) {
    const ids = input.recipientIds.length
      ? input.recipientIds
      : allowNone
        ? []
        : [(await this.selfRecipient(actor, input.propertyId)).id];
    const recipients = await this.db.reportRecipient.findMany({
      where: { propertyId: input.propertyId, id: { in: ids } },
    });
    if (recipients.length !== ids.length)
      throw new BadRequestException('A selected recipient is not available in this property');
    for (const recipient of recipients) {
      const person = await this.permissions.actor(recipient.userId);
      await this.permissions.recipientScope(person, recipient, input.pack, input.outletIds);
      for (const channel of input.channels) {
        if (
          channel === 'email' &&
          (!recipient.emailEnabled ||
            !recipient.emailVerifiedAt ||
            recipient.verifiedEmail !== person.email ||
            recipient.suppressedReason)
        )
          throw new BadRequestException(
            'Every email recipient must have a verified, enabled and unsuppressed email address',
          );
        if (channel === 'in_app' && !recipient.inAppEnabled)
          throw new BadRequestException('In-app delivery is disabled for a selected recipient');
      }
    }
    if (input.channels.includes('email') && ids.length) {
      const channel = await this.db.reportEmailChannel.findUnique({
        where: { propertyId: input.propertyId },
      });
      if (!channel?.enabled || channel.testedRevision !== channel.revision)
        throw new ConflictException(
          'Configure and verify the email channel before scheduling email delivery',
        );
    }
    return ids;
  }
  async create(actor: StaffUserData, input: ReportGenerate, idempotencyKey: string) {
    await this.assertScope(actor, input);
    if (!this.storage.configured())
      throw new ConflictException('Configure private report storage before generating a report');
    const window = dateWindow(input.from, input.to, input.timeZone);
    if (input.from > localToday(input.timeZone))
      throw new BadRequestException('A report cannot start in the future');
    if (!/^[a-zA-Z0-9_-]{16,120}$/.test(idempotencyKey))
      throw new BadRequestException('Provide an idempotency-key of 16 to 120 URL-safe characters');
    const requestHash = hash(input);
    const sourceKey = `manual-${actor.id}-${idempotencyKey}`;
    const existing = await this.db.reportRun.findUnique({ where: { sourceKey } });
    if (existing) {
      await this.permissions.view(actor, existing);
      if (existing.requestHash !== requestHash)
        throw new ConflictException('This idempotency key was already used for a different report');
      return this.viewRun(existing);
    }
    const recipientIds = await this.validateRecipients(actor, input);
    try {
      const run = await this.db.$transaction(async (tx) => {
        const result = await tx.reportRun.create({
          data: {
            propertyId: input.propertyId,
            ownerId: actor.id,
            sourceKey,
            requestHash,
            title: input.title,
            pack: input.pack,
            timeZone: input.timeZone,
            localFrom: input.from,
            localTo: input.to,
            periodStart: window.start,
            periodEnd: window.end,
            outletIds: input.outletIds,
            formats: input.formats,
            recipientIds,
            channels: input.channels,
            expiresAt: new Date(Date.now() + input.retentionDays * 86400000),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId: input.propertyId,
            action: 'report.requested',
            targetType: 'report_run',
            targetId: result.id,
            after: asJson({
              pack: input.pack,
              from: input.from,
              to: input.to,
              formats: input.formats,
            }),
          },
        });
        return result;
      });
      return this.viewRun(run);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const winner = await this.db.reportRun.findUniqueOrThrow({ where: { sourceKey } });
        if (winner.requestHash !== requestHash)
          throw new ConflictException(
            'This idempotency key was already used for a different report',
          );
        await this.permissions.view(actor, winner);
        return this.viewRun(winner);
      }
      throw e;
    }
  }
  viewRun(run: ReportRun & { artifacts?: unknown[] }) {
    const {
      sourceKey: _sourceKey,
      requestHash: _requestHash,
      cleanupKeys: _cleanupKeys,
      cleanedAt: _cleanedAt,
      ownerId: _ownerId,
      recipientIds: _recipientIds,
      channels: _channels,
      snapshotKey: _snapshotKey,
      snapshotHash: _snapshotHash,
      leaseToken: _leaseToken,
      leaseUntil: _leaseUntil,
      attempts: _attempts,
      nextAttemptAt: _nextAttemptAt,
      ...view
    } = run;
    return {
      ...view,
      preview: run.expiresAt <= new Date() ? null : view.preview,
      artifacts: run.artifacts ?? [],
    };
  }
  async list(actor: StaffUserData, q: ReportQuery, staff = false) {
    let ids: string[];
    if (staff) {
      const grants = await this.db.reportRecipient.findMany({
        where: { userId: actor.id, revokedAt: null },
        select: { propertyId: true },
      });
      ids = grants.map((g) => g.propertyId);
    } else ids = await this.permissions.ownerProperties(actor);
    if (q.propertyId && !ids.includes(q.propertyId))
      throw new NotFoundException('Report property not found');
    const where: Prisma.ReportRunWhereInput = {
      propertyId: q.propertyId ?? { in: ids },
      ...(q.outletId
        ? { OR: [{ outletIds: { isEmpty: true } }, { outletIds: { has: q.outletId } }] }
        : {}),
      ...(q.pack ? { pack: q.pack } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.frequency ? { frequency: q.frequency } : {}),
      ...(q.search ? { title: { contains: q.search, mode: 'insensitive' } } : {}),
      ...(q.from ? { localTo: { gte: q.from } } : {}),
      ...(q.to ? { localFrom: { lte: q.to } } : {}),
      ...(q.currency ? { preview: { path: ['currencies'], array_contains: [q.currency] } } : {}),
    };
    if (staff) where.status = 'ready';
    if (
      q.cursor &&
      !(await this.db.reportRun.findFirst({
        where: { ...where, id: q.cursor },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Report cursor not found');
    const rows = await this.db.reportRun.findMany({
      where,
      include: { artifacts: { select: { id: true, format: true, sizeBytes: true, sha256: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const permitted = [];
    for (const run of rows.slice(0, q.limit)) {
      try {
        await this.permissions.view(actor, run);
        permitted.push(this.viewRun(run));
      } catch {
        if (!staff) throw new ForbiddenException('Report is outside your permitted scope');
      }
    }
    return { items: permitted, nextCursor: rows.length > q.limit ? rows[q.limit - 1].id : null };
  }
  async get(actor: StaffUserData, id: string) {
    const run = await this.db.reportRun.findUnique({
      where: { id },
      include: { artifacts: { select: { id: true, format: true, sizeBytes: true, sha256: true } } },
    });
    if (!run) throw new NotFoundException('Report not found');
    await this.permissions.view(actor, run);
    return this.viewRun(run);
  }
  async download(actor: StaffUserData, id: string, format: ReportFormat, dataset?: string) {
    const run = await this.db.reportRun.findUnique({ where: { id }, include: { artifacts: true } });
    if (!run) throw new NotFoundException('Report not found');
    await this.permissions.view(actor, run);
    if (run.status !== 'ready' || run.expiresAt <= new Date())
      throw new ConflictException('This report is not ready or has expired');
    const artifact = run.artifacts.find((a) => a.format === format);
    if (!artifact) throw new NotFoundException('This format was not generated for this version');
    let bytes: Buffer;
    try {
      bytes = await this.storage.get(artifact.objectKey);
    } catch {
      throw new ServiceUnavailableException(
        'The report file is temporarily unavailable. Retry later.',
      );
    }
    if (createHash('sha256').update(bytes).digest('hex') !== artifact.sha256)
      throw new ServiceUnavailableException('Report integrity check failed');
    if (dataset && format === 'csv') {
      if (!run.snapshotKey) throw new NotFoundException('Report snapshot is unavailable');
      let canonical: Buffer;
      try {
        canonical = await this.storage.get(run.snapshotKey);
      } catch {
        throw new ServiceUnavailableException('The report snapshot is temporarily unavailable');
      }
      if (hashBuffer(canonical) !== run.snapshotHash)
        throw new ServiceUnavailableException('Report snapshot integrity check failed');
      const snapshot = JSON.parse(canonical.toString()) as ReportSnapshot;
      const table = snapshot.tables.find((t) => t.id === dataset);
      if (!table) throw new NotFoundException('Report dataset not found');
      const cell = (value: unknown) =>
        '"' +
        String(value ?? '')
          .replace(/^[\s]*[=+\-@＝＋－＠]/u, (m) => "'" + m)
          .replaceAll('"', '""') +
        '"';
      bytes = Buffer.from(
        '\ufeff' +
          [
            table.columns.map((c) => c.label + (c.type === 'minor' ? ' (minor units)' : '')),
            ...table.rows.map((row) => table.columns.map((c) => row[c.key])),
          ]
            .map((row) => row.map(cell).join(','))
            .join('\r\n'),
      );
    }
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: run.propertyId,
      action: 'report.downloaded',
      targetType: 'report_run',
      targetId: id,
      after: { format, revision: run.revision, dataset: dataset ?? null },
    });
    return {
      body: bytes,
      mime: reportMime[format],
      name: `hotelqr-${run.pack}-${run.localFrom}-${run.localTo}-v${run.revision}${dataset ? '-' + dataset : ''}.${format}`,
    };
  }
  async regenerate(actor: StaffUserData, id: string, reason: string, key: string) {
    const original = await this.db.reportRun.findUnique({ where: { id } });
    if (!original) throw new NotFoundException('Report not found');
    await this.permissions.owner(actor, original.propertyId);
    if (!/^[a-zA-Z0-9_-]{16,120}$/.test(key))
      throw new BadRequestException('Provide a valid idempotency-key');
    const sourceKey = `correction-${actor.id}-${key}`;
    const requestHash = hash([id, reason]);
    const previous = await this.db.reportRun.findUnique({ where: { sourceKey } });
    if (previous) {
      if (previous.requestHash !== requestHash)
        throw new ConflictException('This idempotency key was used for a different correction');
      return this.viewRun(previous);
    }
    const root = original.supersedesId ?? original.id;
    const latest = await this.db.reportRun.findFirstOrThrow({
      where: { propertyId: original.propertyId, OR: [{ id: root }, { supersedesId: root }] },
      orderBy: { revision: 'desc' },
    });
    if (['queued', 'processing'].includes(latest.status))
      throw new ConflictException('A report revision is already being generated');
    const recipients = await this.validateRecipients(actor, original);
    try {
      const next = await this.db.$transaction(async (tx) => {
        const run = await tx.reportRun.create({
          data: {
            propertyId: original.propertyId,
            ownerId: actor.id,
            sourceKey,
            requestHash,
            title: original.title,
            pack: original.pack,
            frequency: 'on_demand',
            timeZone: original.timeZone,
            localFrom: original.localFrom,
            localTo: original.localTo,
            periodStart: original.periodStart,
            periodEnd: original.periodEnd,
            outletIds: original.outletIds,
            formats: original.formats,
            recipientIds: recipients,
            channels: original.channels,
            revision: latest.revision + 1,
            supersedesId: root,
            expiresAt: new Date(Date.now() + 90 * 86400000),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId: original.propertyId,
            action: 'report.corrected_requested',
            targetType: 'report_run',
            targetId: run.id,
            reason,
            after: { supersedesId: root, revision: run.revision },
          },
        });
        return run;
      });
      return this.viewRun(next);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException(
          'Another correction was already requested. Refresh the report.',
        );
      throw e;
    }
  }
  async setHold(actor: StaffUserData, id: string, hold: boolean, reason: string) {
    const run = await this.db.reportRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Report not found');
    await this.permissions.owner(actor, run.propertyId);
    if (run.status === 'expired')
      throw new ConflictException('Expired report files cannot be restored by a hold');
    const changed = await this.db.reportRun.updateMany({
      where: { id, status: { not: 'expired' } },
      data: { hold },
    });
    if (!changed.count)
      throw new ConflictException('This report expired before the hold was saved');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: run.propertyId,
      action: hold ? 'report.hold_set' : 'report.hold_released',
      targetType: 'report_run',
      targetId: id,
      reason,
    });
    return { hold };
  }
  async cancel(actor: StaffUserData, id: string) {
    const run = await this.db.reportRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Report not found');
    await this.permissions.owner(actor, run.propertyId);
    if (!['queued', 'processing', 'failed'].includes(run.status))
      throw new ConflictException('Only queued, processing or failed reports can be cancelled');
    await this.db.$transaction(async (tx) => {
      const result = await tx.reportRun.updateMany({
        where: { id, status: { in: ['queued', 'processing', 'failed'] } },
        data: { status: 'cancelled', leaseToken: null, leaseUntil: null },
      });
      if (!result.count)
        throw new ConflictException(
          'Report generation finished before cancellation. Refresh the report.',
        );
      await tx.reportDelivery.updateMany({
        where: { runId: id, status: { in: ['pending', 'failed'] } },
        data: { status: 'cancelled' },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: run.propertyId,
      action: 'report.cancelled',
      targetType: 'report_run',
      targetId: id,
    });
    return { cancelled: true };
  }
  async retryRun(actor: StaffUserData, id: string) {
    const run = await this.db.reportRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Report not found');
    await this.permissions.owner(actor, run.propertyId);
    if (run.status !== 'failed') throw new ConflictException('Only failed reports can be retried');
    if (run.expiresAt <= new Date())
      throw new ConflictException('This report has expired; generate a new version');
    const changed = await this.db.reportRun.updateMany({
      where: { id, status: 'failed' },
      data: { status: 'queued', attempts: 0, nextAttemptAt: new Date(), error: null },
    });
    if (!changed.count) throw new ConflictException('This report has already been retried');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: run.propertyId,
      action: 'report.retried',
      targetType: 'report_run',
      targetId: id,
    });
    return { queued: true };
  }
  async previewSchedule(actor: StaffUserData, input: ReportScheduleInput) {
    await this.assertScope(actor, input);
    return { occurrences: nextOccurrences(input) };
  }
  async schedules(actor: StaffUserData, propertyId?: string) {
    const ids = await this.permissions.ownerProperties(actor);
    if (propertyId && !ids.includes(propertyId)) throw new NotFoundException('Property not found');
    return this.db.reportSchedule.findMany({
      where: { propertyId: propertyId ?? { in: ids } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
  async saveSchedule(
    actor: StaffUserData,
    input: ReportScheduleInput,
    id?: string,
    revision?: number,
  ) {
    await this.assertScope(actor, input);
    const occurrences = nextOccurrences(input);
    const recipientIds = await this.validateRecipients(
      actor,
      { ...input, channels: input.status === 'paused' ? [] : input.channels },
      input.status === 'paused' && !input.recipientIds.length,
    );
    if (input.status === 'active' && !recipientIds.length)
      throw new BadRequestException('Active schedules require recipients');
    if (input.status === 'active' && !this.storage.configured())
      throw new ConflictException('Configure private report storage before activating a schedule');
    const data = {
      ...input,
      recipientIds,
      nextRunAt: new Date(occurrences[0].runAt),
      lastError: null,
    };
    if (id) {
      const existing = await this.db.reportSchedule.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Schedule not found');
      await this.permissions.owner(actor, existing.propertyId);
      if (existing.propertyId !== input.propertyId)
        throw new ConflictException('A schedule cannot move between properties');
      const changed = await this.db.reportSchedule.updateMany({
        where: { id, revision },
        data: { ...data, ownerId: actor.id, revision: { increment: 1 } },
      });
      if (!changed.count)
        throw new ConflictException('This schedule changed. Reload before saving.');
    } else {
      if ((await this.db.reportSchedule.count({ where: { propertyId: input.propertyId } })) >= 200)
        throw new BadRequestException('This property has reached the 200-schedule limit');
      id = (await this.db.reportSchedule.create({ data: { ...data, ownerId: actor.id } })).id;
    }
    if (input.status === 'paused')
      await this.db.reportDelivery.updateMany({
        where: { run: { scheduleId: id }, status: 'pending' },
        data: { status: 'cancelled', lastError: 'Schedule was paused before delivery' },
      });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: input.propertyId,
      action: 'report_schedule.saved',
      targetType: 'report_schedule',
      targetId: id,
      after: {
        frequency: input.frequency,
        status: input.status,
        recipientCount: recipientIds.length,
      },
    });
    return this.db.reportSchedule.findUniqueOrThrow({ where: { id } });
  }
  async pauseSchedule(actor: StaffUserData, id: string, revision: number) {
    const row = await this.db.reportSchedule.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Schedule not found');
    await this.permissions.owner(actor, row.propertyId);
    await this.db.$transaction(async (tx) => {
      const result = await tx.reportSchedule.updateMany({
        where: { id, revision },
        data: { status: 'paused', revision: { increment: 1 } },
      });
      if (!result.count)
        throw new ConflictException('The schedule changed. Reload before pausing.');
      await tx.reportDelivery.updateMany({
        where: { run: { scheduleId: id }, status: 'pending' },
        data: { status: 'cancelled', lastError: 'Schedule was paused before delivery' },
      });
      await tx.auditLog.create({
        data: {
          propertyId: row.propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'report_schedule.paused',
          targetType: 'report_schedule',
          targetId: id,
        },
      });
    });
    return this.db.reportSchedule.findUniqueOrThrow({ where: { id } });
  }
  async removeSchedule(actor: StaffUserData, id: string, revision: number) {
    const row = await this.db.reportSchedule.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Schedule not found');
    await this.permissions.owner(actor, row.propertyId);
    if (row.status !== 'paused')
      throw new ConflictException('Pause the schedule before deleting it');
    const result = await this.db.reportSchedule.deleteMany({
      where: { id, revision, status: 'paused' },
    });
    if (!result.count) throw new ConflictException('The schedule changed; reload it');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: row.propertyId,
      action: 'report_schedule.deleted',
      targetType: 'report_schedule',
      targetId: id,
    });
    return { deleted: true };
  }
  async recipients(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    const [recipients, users, grants] = await Promise.all([
      this.db.reportRecipient.findMany({
        where: { propertyId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              status: true,
              roleAssignments: { select: { propertyId: true, role: true, outletId: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.user.findMany({
        where: {
          status: 'active',
          OR: [{ propertyId }, { roleAssignments: { some: { propertyId } } }],
        },
        select: {
          id: true,
          name: true,
          email: true,
          propertyId: true,
          roleAssignments: { select: { role: true, propertyId: true, outletId: true } },
        },
        take: 500,
      }),
      this.db.$queryRaw<{ userId: string; tasks: import('@hotelqr/contracts').StaffTask[] }[]>`
       SELECT g.user_id AS "userId",g.tasks FROM staff_effective_grants g
       JOIN role_assignments a ON a.id=g.assignment_id AND a."userId"=g.user_id AND a."propertyId"=g.property_id AND a.role=g.role
       WHERE g.property_id=${propertyId} AND a."outletId" IS NULL AND g.outlet_id IS NULL AND cardinality(g.tasks)>0
       UNION ALL SELECT "userId",ARRAY['reports.operations','reports.finance']::text[] FROM role_assignments
       WHERE "propertyId"=${propertyId} AND role='hotel_manager' AND "outletId" IS NULL AND coalesce(scope,'')<>'unassigned'`,
    ]);
    return {
      recipients: recipients.map(
        ({
          verificationHash: _verificationHash,
          verificationExpiresAt: _verificationExpiresAt,
          verificationAttempts: _verificationAttempts,
          verificationEmail: _verificationEmail,
          ...r
        }) => r,
      ),
      users: await Promise.all(
        users.map(async (user) => ({
          ...user,
          allowedPacks: this.permissions.rolePacks(
            {
              ...user,
              grants: grants
                .filter((g) => g.userId === user.id)
                .map((g) => ({ propertyId, tasks: g.tasks })),
              roles: user.roleAssignments.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
            },
            propertyId,
          ),
        })),
      ),
    };
  }
  async saveRecipient(
    actor: StaffUserData,
    propertyId: string,
    input: z.infer<typeof ReportRecipientSchema>,
  ) {
    await this.permissions.owner(actor, propertyId);
    await this.permissions.outlets(propertyId, input.outletIds);
    const person = await this.permissions.actor(input.userId);
    if (await this.permissions.ownerFor(person, propertyId)) {
      /* owner scope is established by property-group ownership */
    } else {
      const proposed = {
        propertyId,
        packs: input.packs,
        outletIds: input.outletIds,
        revokedAt: null,
      };
      for (const pack of input.packs)
        await this.permissions.recipientScope(person, proposed, pack, input.outletIds);
    }
    if (input.packs.some((pack) => !this.permissions.rolePacks(person, propertyId).includes(pack)))
      throw new BadRequestException('This staff role is not eligible for a selected report pack');
    const where = { propertyId_userId: { propertyId, userId: input.userId } };
    const existing = await this.db.reportRecipient.findUnique({ where });
    let row: ReportRecipient;
    if (existing) {
      if (input.revision === undefined)
        throw new ConflictException(
          'This person already has report permissions. Reload and edit the existing recipient.',
        );
      const changed = await this.db.reportRecipient.updateMany({
        where: { id: existing.id, revision: input.revision },
        data: {
          packs: input.packs,
          outletIds: input.outletIds,
          emailEnabled: input.emailEnabled,
          inAppEnabled: input.inAppEnabled,
          revokedAt: null,
          revision: { increment: 1 },
        },
      });
      if (!changed.count)
        throw new ConflictException('Recipient permissions changed. Reload before saving.');
      row = await this.db.reportRecipient.findUniqueOrThrow({ where });
    } else
      row = await this.db.reportRecipient.create({
        data: {
          propertyId,
          userId: person.id,
          createdBy: actor.id,
          packs: input.packs,
          outletIds: input.outletIds,
          emailEnabled: input.emailEnabled,
          inAppEnabled: input.inAppEnabled,
        },
      });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'report_recipient.saved',
      targetType: 'report_recipient',
      targetId: row.id,
      after: {
        packs: input.packs,
        outletIds: input.outletIds,
        emailEnabled: input.emailEnabled,
        inAppEnabled: input.inAppEnabled,
      },
    });
    return { id: row.id };
  }
  async revokeRecipient(actor: StaffUserData, id: string) {
    const row = await this.db.reportRecipient.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Recipient not found');
    await this.permissions.owner(actor, row.propertyId);
    await this.db.$transaction([
      this.db.reportRecipient.update({
        where: { id },
        data: { revokedAt: new Date(), revision: { increment: 1 }, verificationHash: null },
      }),
      this.db.reportDelivery.updateMany({
        where: { recipientId: id, status: { in: ['pending', 'failed'] } },
        data: { status: 'cancelled', lastError: 'Recipient permission was revoked' },
      }),
    ]);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: row.propertyId,
      action: 'report_recipient.revoked',
      targetType: 'report_recipient',
      targetId: id,
    });
    return { revoked: true };
  }
  async suppressRecipient(actor: StaffUserData, id: string, suppress: boolean, reason: string) {
    const row = await this.db.reportRecipient.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Recipient not found');
    await this.permissions.owner(actor, row.propertyId);
    await this.db.reportRecipient.update({
      where: { id },
      data: { suppressedReason: suppress ? reason : null, revision: { increment: 1 } },
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: row.propertyId,
      action: suppress ? 'report_recipient.suppressed' : 'report_recipient.unsuppressed',
      targetType: 'report_recipient',
      targetId: id,
      reason,
    });
    return { suppressed: suppress };
  }
  async emailTemplate(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    const row = await this.db.propertyEmailTemplate.findUnique({ where: { propertyId } });
    return {
      design: EmailDesignSchema.catch(defaultEmailDesign).parse(row?.design),
      revision: row?.revision ?? 0,
      approvedWelcomeVersion: row?.welcomeVersion === staffWelcomeVersion ? staffWelcomeVersion : 0,
      welcomeVersion: staffWelcomeVersion,
      designs: emailDesigns,
    };
  }

  async saveEmailTemplate(
    actor: StaffUserData,
    propertyId: string,
    input: { design: EmailDesign; approvedWelcomeVersion: number; revision: number },
  ) {
    await this.permissions.owner(actor, propertyId);
    if (input.approvedWelcomeVersion !== 0 && input.approvedWelcomeVersion !== staffWelcomeVersion)
      throw new ConflictException('The welcome message changed. Review the current draft.');
    await this.db.$transaction(async (tx) => {
      await tx.propertyEmailTemplate.createMany({ data: { propertyId }, skipDuplicates: true });
      const updated = await tx.propertyEmailTemplate.updateMany({
        where: { propertyId, revision: input.revision },
        data: {
          design: input.design,
          welcomeVersion: input.approvedWelcomeVersion,
          revision: { increment: 1 },
        },
      });
      if (!updated.count)
        throw new ConflictException('Email designs changed. Reload before saving.');
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'report_email.template_saved',
          targetType: 'property_email_template',
          targetId: propertyId,
          after: { design: input.design, approvedWelcomeVersion: input.approvedWelcomeVersion },
        },
      });
    });
    return this.emailTemplate(actor, propertyId);
  }

  async previewEmailTemplate(
    actor: StaffUserData,
    propertyId: string,
    design: EmailDesign,
    sample: 'welcome' | 'badge',
  ) {
    await this.permissions.owner(actor, propertyId);
    const { brand } = await this.mail.emailPresentation(propertyId);
    const origin = this.publicOrigin(false);
    const message =
      sample === 'welcome'
        ? staffWelcome(brand.name, 'Alex Morgan', origin + '/login')
        : staffBadgeNotice(brand.name, 'Alex Morgan', origin + '/security#security-cards');
    return {
      subject: message.subject,
      html: renderEmail(design, brand, message.subject, message.text),
    };
  }

  async emailChannel(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    const row = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    if (!row)
      return {
        propertyId,
        provider: 'smtp',
        apiKeyConfigured: false,
        configuredApiProviders: [],
        nativeWebhookConfigured: false,
        nativeWebhookUrl: `${this.publicOrigin(true)}/api/v1/reports/provider-events/${propertyId}/smtp`,
        enabled: false,
        host: '',
        port: 587,
        secure: false,
        fromName: '',
        fromEmail: '',
        username: '',
        passwordConfigured: false,
        revision: 0,
        testedAt: null,
        testedRevision: null,
        webhookConfigured: false,
        storageConfigured: this.storage.configured(),
      };
    const {
      passwordEnc,
      apiKeysEnc,
      nativeWebhookSecretsEnc,
      webhookSecretEnc,
      verificationHash: _verificationHash,
      verificationExpiresAt: _verificationExpiresAt,
      verificationUserId: _verificationUserId,
      verificationAttempts: _verificationAttempts,
      ...safe
    } = row;
    return {
      ...safe,
      apiKeyConfigured: Boolean(encryptedProviderMap(apiKeysEnc)[row.provider]),
      configuredApiProviders: Object.keys(encryptedProviderMap(apiKeysEnc)),
      nativeWebhookConfigured: Boolean(encryptedProviderMap(nativeWebhookSecretsEnc)[row.provider]),
      nativeWebhookUrl: `${this.publicOrigin(true)}/api/v1/reports/provider-events/${propertyId}/${row.provider}`,
      passwordConfigured: Boolean(passwordEnc),
      webhookConfigured: Boolean(webhookSecretEnc),
      storageConfigured: this.storage.configured(),
    };
  }
  async saveEmailChannel(
    actor: StaffUserData,
    propertyId: string,
    input: z.infer<typeof ReportEmailSchema>,
  ) {
    await this.permissions.owner(actor, propertyId);
    const previous = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    if (previous && previous.revision !== input.revision)
      throw new ConflictException('Email settings changed. Reload before saving.');
    const provider = input.provider ?? 'smtp';
    const keys = encryptedProviderMap(previous?.apiKeysEnc),
      events = encryptedProviderMap(previous?.nativeWebhookSecretsEnc);
    const changed =
      !previous ||
      previous.provider !== provider ||
      Boolean(provider === 'smtp' ? input.password : input.apiKey) ||
      [
        'fromName',
        'fromEmail',
        ...(provider === 'smtp' ? ['host', 'port', 'secure', 'username'] : []),
      ].some(
        (k) =>
          String(previous[k as keyof typeof previous]) !== String(input[k as keyof typeof input]),
      );
    if (
      input.enabled &&
      (changed || !previous?.testedAt || previous.testedRevision !== previous.revision)
    )
      throw new ConflictException('Save, test and confirm the connection before enabling email');
    if (provider === 'smtp' && !input.password && !previous?.passwordEnc)
      throw new BadRequestException('An SMTP password is required');
    if (provider !== 'smtp' && !input.apiKey && !keys[provider])
      throw new BadRequestException('An API key is required for the selected email provider');
    if (input.apiKey && provider !== 'smtp')
      keys[provider] = this.crypto.encrypt(input.apiKey, `email-api:${propertyId}:${provider}`);
    if (input.nativeWebhookSecret && provider !== 'smtp')
      events[provider] = this.crypto.encrypt(
        input.nativeWebhookSecret,
        `email-event:${propertyId}:${provider}`,
      );
    const revision = input.revision;
    const data = {
      provider,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
      enabled: input.enabled,
      host: provider === 'smtp' ? input.host : (previous?.host ?? ''),
      port: provider === 'smtp' ? input.port : (previous?.port ?? 587),
      secure: provider === 'smtp' ? input.secure : (previous?.secure ?? false),
      username: provider === 'smtp' ? input.username : (previous?.username ?? ''),
      passwordEnc:
        provider === 'smtp' && input.password
          ? this.crypto.encrypt(input.password, `smtp:${propertyId}`)
          : (previous?.passwordEnc ?? ''),
      apiKeysEnc: asJson(keys),
      nativeWebhookSecretsEnc: asJson(events),
      ...(changed ? { testedAt: null, testedRevision: null, verificationHash: null } : {}),
      revision: previous ? { increment: 1 } : 0,
    };
    if (previous) {
      const result = await this.db.reportEmailChannel.updateMany({
        where: { propertyId, revision },
        data: {
          ...data,
          testedRevision: changed
            ? null
            : previous.testedRevision === previous.revision
              ? previous.revision + 1
              : null,
        },
      });
      if (!result.count)
        throw new ConflictException('Email settings changed. Reload before saving.');
    } else await this.db.reportEmailChannel.create({ data: { propertyId, ...data, revision: 0 } });
    if (!input.enabled)
      await this.db.reportDelivery.updateMany({
        where: { propertyId, channel: 'email', status: 'pending' },
        data: { status: 'cancelled', lastError: 'Email channel disabled before delivery' },
      });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'report_email.saved',
      targetType: 'report_email_channel',
      targetId: propertyId,
      after: { enabled: input.enabled, provider, connectionChanged: Boolean(changed) },
    });
    return this.emailChannel(actor, propertyId);
  }
  async testEmail(
    actor: StaffUserData,
    propertyId: string,
    input: { subject?: string; message?: string } = {},
  ) {
    await this.permissions.owner(actor, propertyId);
    const row = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    if (!row) throw new BadRequestException('Save the email provider connection first');
    if (row.verificationSentAt && Date.now() - row.verificationSentAt.getTime() < 60_000)
      throw new BadRequestException('Wait one minute before sending another test');
    const code = verificationCode();
    const claim = await this.db.reportEmailChannel.updateMany({
      where: {
        propertyId,
        revision: row.revision,
        OR: [
          { verificationSentAt: null },
          { verificationSentAt: { lte: new Date(Date.now() - 60_000) } },
        ],
      },
      data: {
        verificationHash: tokenHash(code),
        verificationExpiresAt: new Date(Date.now() + 15 * 60_000),
        verificationUserId: actor.id,
        verificationAttempts: 0,
        verificationSentAt: new Date(),
      },
    });
    if (!claim.count)
      throw new ConflictException('A connection test was already requested or settings changed');
    try {
      await this.mail.send(
        row,
        actor.email,
        input.subject || 'HotelQR email connection test',
        `${input.message ? input.message + '\n\n' : ''}Your HotelQR email verification code is ${code}. It expires in 15 minutes. Enter it in QR Admin Notification Settings → Email Settings. This test contains no hotel financial data.`,
      );
    } catch {
      await this.db.reportEmailChannel.update({
        where: { propertyId },
        data: { verificationHash: null },
      });
      throw new ServiceUnavailableException(
        'The email test could not be accepted. Check the selected provider, credentials and verified sender.',
      );
    }
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'report_email.test_requested',
      targetType: 'report_email_channel',
      targetId: propertyId,
    });
    return {
      message:
        'The test was accepted by the email provider. Enter the code received at your account email to confirm delivery.',
    };
  }
  async confirmEmail(actor: StaffUserData, propertyId: string, code: string) {
    await this.permissions.owner(actor, propertyId);
    const row = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    if (
      !row?.verificationHash ||
      row.verificationUserId !== actor.id ||
      !row.verificationExpiresAt ||
      row.verificationExpiresAt < new Date() ||
      row.verificationAttempts >= 5
    )
      throw new BadRequestException('Request a new email connection test');
    const attempt = await this.db.reportEmailChannel.updateMany({
      where: {
        propertyId,
        verificationHash: row.verificationHash,
        verificationAttempts: { lt: 5 },
      },
      data: { verificationAttempts: { increment: 1 } },
    });
    if (!attempt.count) throw new BadRequestException('Request a new email connection test');
    if (!equalHash(code, row.verificationHash))
      throw new BadRequestException('The verification code is invalid');
    const result = await this.db.reportEmailChannel.updateMany({
      where: { propertyId, revision: row.revision, verificationHash: row.verificationHash },
      data: { testedAt: new Date(), testedRevision: row.revision, verificationHash: null },
    });
    if (!result.count) throw new ConflictException('Connection settings changed; send a new test');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'report_email.verified',
      targetType: 'report_email_channel',
      targetId: propertyId,
    });
    return { verified: true };
  }
  async verifyRecipientSend(actor: StaffUserData, id: string) {
    const recipient = await this.db.reportRecipient.findUnique({ where: { id } });
    if (!recipient || recipient.revokedAt) throw new NotFoundException('Recipient not found');
    if (actor.id !== recipient.userId) await this.permissions.owner(actor, recipient.propertyId);
    const person = await this.permissions.actor(recipient.userId);
    const channel = await this.db.reportEmailChannel.findUnique({
      where: { propertyId: recipient.propertyId },
    });
    if (!channel?.enabled || channel.testedRevision !== channel.revision)
      throw new ConflictException('Enable a verified email connection first');
    if (
      recipient.verificationSentAt &&
      Date.now() - recipient.verificationSentAt.getTime() < 60_000
    )
      throw new BadRequestException('Wait one minute before requesting another code');
    const code = verificationCode();
    const claim = await this.db.reportRecipient.updateMany({
      where: {
        id,
        revokedAt: null,
        OR: [
          { verificationSentAt: null },
          { verificationSentAt: { lte: new Date(Date.now() - 60_000) } },
        ],
      },
      data: {
        verificationHash: tokenHash(code),
        verificationExpiresAt: new Date(Date.now() + 15 * 60_000),
        verificationSentAt: new Date(),
        verificationEmail: person.email,
        verificationAttempts: 0,
      },
    });
    if (!claim.count) throw new ConflictException('A verification code was already requested');
    try {
      await this.mail.send(
        channel,
        person.email,
        'Verify your HotelQR report email',
        `Your report notification verification code is ${code}. It expires in 15 minutes. Enter it while signed in to your HotelQR account on the Reports page. No report data is included in this message.`,
      );
    } catch {
      throw new ServiceUnavailableException(
        'The verification email could not be accepted. Check the email channel.',
      );
    }
    return { sent: true };
  }
  async verifyRecipient(actor: StaffUserData, id: string, code: string) {
    const row = await this.db.reportRecipient.findUnique({ where: { id } });
    if (!row || row.userId !== actor.id || row.revokedAt)
      throw new NotFoundException('Your report recipient record was not found');
    if (
      !row.verificationHash ||
      !row.verificationExpiresAt ||
      row.verificationExpiresAt < new Date() ||
      row.verificationAttempts >= 5
    )
      throw new BadRequestException('Request a new verification code');
    const attempt = await this.db.reportRecipient.updateMany({
      where: {
        id,
        verificationHash: row.verificationHash,
        verificationAttempts: { lt: 5 },
        revokedAt: null,
      },
      data: { verificationAttempts: { increment: 1 } },
    });
    if (!attempt.count) throw new BadRequestException('Request a new verification code');
    if (!equalHash(code, row.verificationHash) || row.verificationEmail !== actor.email)
      throw new BadRequestException(
        'The verification code is invalid or the account email changed',
      );
    const verified = await this.db.reportRecipient.updateMany({
      where: {
        id,
        verificationHash: row.verificationHash,
        verificationEmail: actor.email,
        revokedAt: null,
      },
      data: {
        verifiedEmail: actor.email,
        emailVerifiedAt: new Date(),
        verificationHash: null,
        verificationEmail: null,
      },
    });
    if (!verified.count)
      throw new ConflictException('The verification request changed; request a new code');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: row.propertyId,
      action: 'report_recipient.email_verified',
      targetType: 'report_recipient',
      targetId: id,
    });
    return { verified: true };
  }
  async deliveries(actor: StaffUserData, q: ReportQuery) {
    const ids = await this.permissions.ownerProperties(actor);
    if (q.propertyId && !ids.includes(q.propertyId))
      throw new NotFoundException('Property not found');
    const where = {
      propertyId: q.propertyId ?? { in: ids },
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? { recipient: { user: { name: { contains: q.search, mode: 'insensitive' as const } } } }
        : {}),
    };
    const rows = await this.db.reportDelivery.findMany({
      where,
      select: {
        id: true,
        propertyId: true,
        channel: true,
        status: true,
        attempts: true,
        lastError: true,
        messageId: true,
        provider: true,
        providerMessageId: true,
        createdAt: true,
        deliveredAt: true,
        run: { select: { id: true, title: true, localFrom: true, localTo: true, status: true } },
        recipient: { select: { id: true, user: { select: { name: true, email: true } } } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return {
      items: rows.slice(0, q.limit),
      nextCursor: rows.length > q.limit ? rows[q.limit - 1].id : null,
    };
  }
  async retryDelivery(actor: StaffUserData, id: string, acknowledgeUnknown: boolean) {
    const row = await this.db.reportDelivery.findUnique({
      where: { id },
      include: { run: true, recipient: true },
    });
    if (!row) throw new NotFoundException('Delivery not found');
    await this.permissions.owner(actor, row.propertyId);
    if (!['failed', 'unknown', 'cancelled'].includes(row.status))
      throw new ConflictException('Only failed, unknown or cancelled deliveries can be retried');
    if (row.status === 'unknown' && !acknowledgeUnknown)
      throw new ConflictException(
        'An unknown email may already have arrived. Acknowledge possible duplication before retrying.',
      );
    if (row.run.status !== 'ready' || row.run.expiresAt <= new Date())
      throw new ConflictException('The report is not available for delivery');
    const user = await this.permissions.actor(row.recipient.userId);
    await this.permissions.recipientScope(user, row.recipient, row.run.pack, row.run.outletIds);
    if (
      row.channel === 'email' &&
      (row.recipient.suppressedReason ||
        row.recipient.verifiedEmail !== user.email ||
        !row.recipient.emailEnabled)
    )
      throw new ConflictException('Restore and verify the recipient email before retrying');
    const changed = await this.db.reportDelivery.updateMany({
      where: { id, status: row.status },
      data: {
        status: 'pending',
        attempts: 0,
        lastError: null,
        nextAttemptAt: new Date(),
        leaseToken: null,
        leaseUntil: null,
      },
    });
    if (!changed.count)
      throw new ConflictException('Delivery status changed. Refresh before retrying.');
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: row.propertyId,
      action: 'report_delivery.retried',
      targetType: 'report_delivery',
      targetId: id,
      after: { acknowledgedUnknown: acknowledgeUnknown },
    });
    return { queued: true };
  }
  async inbox(actor: StaffUserData) {
    const records = await this.db.reportNotification.findMany({
      where: { userId: actor.id },
      include: { run: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const items = [];
    for (const row of records) {
      if (row.run.status !== 'ready' || row.run.expiresAt <= new Date()) continue;
      try {
        await this.permissions.view(actor, row.run);
        items.push({
          id: row.id,
          title: row.title,
          body: row.body,
          runId: row.runId,
          propertyId: row.propertyId,
          readAt: row.readAt,
          createdAt: row.createdAt,
        });
      } catch {
        /* Old notifications do not grant access after revocation. */
      }
    }
    const grants = await this.db.reportRecipient.findMany({
      where: { userId: actor.id, revokedAt: null },
      select: {
        id: true,
        propertyId: true,
        emailEnabled: true,
        inAppEnabled: true,
        emailVerifiedAt: true,
        verifiedEmail: true,
        suppressedReason: true,
      },
    });
    return {
      items,
      unread: items.filter((n) => !n.readAt).length,
      capped: records.length === 50,
      recipients: grants,
    };
  }
  async markRead(actor: StaffUserData, id?: string) {
    await this.db.reportNotification.updateMany({
      where: { userId: actor.id, ...(id ? { id } : {}), readAt: null },
      data: { readAt: new Date() },
    });
    return { read: true };
  }
  async preferences(
    actor: StaffUserData,
    id: string,
    input: { emailEnabled: boolean; inAppEnabled: boolean },
  ) {
    const row = await this.db.reportRecipient.findUnique({ where: { id } });
    if (!row || row.userId !== actor.id || row.revokedAt)
      throw new NotFoundException('Recipient not found');
    await this.db.reportRecipient.update({
      where: { id },
      data: { ...input, revision: { increment: 1 } },
    });
    return { saved: true };
  }
  async webhookSecret(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    if (!(await this.db.reportEmailChannel.findUnique({ where: { propertyId } })))
      throw new BadRequestException('Save the email connection before configuring events');
    const secret = this.mail.secret();
    await this.db.reportEmailChannel.update({
      where: { propertyId },
      data: { webhookSecretEnc: this.crypto.encrypt(secret, `mail-webhook:${propertyId}`) },
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'report_email.webhook_secret_rotated',
      targetType: 'report_email_channel',
      targetId: propertyId,
    });
    return {
      secret,
      url: `${this.publicOrigin(true)}/api/v1/reports/email-events/${propertyId}`,
      signature:
        'HMAC-SHA256 of JSON.stringify([timestamp,eventId,deliveryId,event]) in x-hotelqr-report-signature',
    };
  }
  async webhook(propertyId: string, event: z.infer<typeof ReportWebhookSchema>, signature: string) {
    if (Math.abs(Date.now() / 1000 - event.timestamp) > 300)
      throw new ForbiddenException('Expired email event');
    const channel = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    if (!channel?.webhookSecretEnc) throw new ForbiddenException('Email events are not configured');
    const secret = this.crypto.decrypt(channel.webhookSecretEnc, `mail-webhook:${propertyId}`);
    const expected = createHmac('sha256', secret)
      .update(JSON.stringify([event.timestamp, event.eventId, event.deliveryId, event.event]))
      .digest('hex');
    if (!equalHash(signature, tokenHash(expected)))
      throw new ForbiddenException('Invalid email event signature');
    const delivery = await this.db.reportDelivery.findFirst({
      where: { id: event.deliveryId, propertyId, channel: 'email' },
    });
    if (!delivery) {
      if (this.notificationLedger)
        return this.notificationLedger.emailEvent(
          propertyId,
          event.eventId,
          event.deliveryId,
          'smtp',
          [],
          event.event,
        );
      throw new NotFoundException('Email delivery not found');
    }
    try {
      await this.db.$transaction(async (tx) => {
        await tx.reportWebhookReceipt.create({ data: { propertyId, eventId: event.eventId } });
        if (event.event === 'delivered') {
          await tx.reportDelivery.updateMany({
            where: { id: delivery.id, status: { in: ['sending', 'accepted', 'unknown'] } },
            data: { status: 'delivered', deliveredAt: new Date() },
          });
        } else {
          await tx.reportDelivery.update({
            where: { id: delivery.id },
            data: {
              status: event.event,
              lastError:
                event.event === 'bounced'
                  ? 'The recipient email bounced'
                  : 'The recipient reported this message',
            },
          });
          await tx.reportRecipient.update({
            where: { id: delivery.recipientId },
            data: { suppressedReason: event.event, emailVerifiedAt: null },
          });
        }
        await tx.auditLog.create({
          data: {
            actorType: 'system',
            propertyId,
            action: 'report_delivery.email_event',
            targetType: 'report_delivery',
            targetId: delivery.id,
            after: { event: event.event, eventId: event.eventId },
          },
        });
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    await this.notificationLedger?.reportEmailReceipt(propertyId, delivery.id, event.event);
    return { received: true };
  }
  async providerEvent(
    propertyId: string,
    provider: 'resend' | 'brevo',
    raw: Buffer,
    headers: Record<string, unknown>,
  ) {
    const channel = await this.db.reportEmailChannel.findUnique({ where: { propertyId } });
    const encrypted = encryptedProviderMap(channel?.nativeWebhookSecretsEnc)[provider];
    if (!encrypted) throw new ForbiddenException('Provider events are not configured');
    const event = nativeEmailEvent(
      provider,
      this.crypto.decrypt(encrypted, `email-event:${propertyId}:${provider}`),
      raw,
      headers,
    );
    if (!event) return { received: true, ignored: true };
    return this.applyEmailEvent(propertyId, provider, event);
  }
  async applyEmailEvent(
    propertyId: string,
    provider: 'resend' | 'brevo' | 'smtp',
    event: NativeEmailEvent,
  ) {
    const reference = event.providerMessageId;
    const variants = [
      reference,
      reference.replace(/^</, '').replace(/>$/, ''),
      `<${reference.replace(/^</, '').replace(/>$/, '')}>`,
    ];
    const delivery = await this.db.reportDelivery.findFirst({
      include: { recipient: { select: { verifiedEmail: true } } },
      where: {
        propertyId,
        channel: 'email',
        provider,
        OR: [
          { providerMessageId: { in: variants } },
          ...(event.deliveryId ? [{ id: event.deliveryId }] : []),
        ],
      },
    });
    if (!delivery)
      return this.notificationLedger
        ? this.notificationLedger.emailEvent(
            propertyId,
            event.eventId,
            event.deliveryId,
            provider,
            variants,
            event.status,
            event.recipientAddressHash,
            event.smtpDetail,
          )
        : { received: true, ignored: true };
    if (delivery.providerMessageId && !variants.includes(delivery.providerMessageId))
      return { received: true, ignored: true };
    try {
      await this.db.$transaction(async (tx) => {
        await tx.reportWebhookReceipt.create({ data: { propertyId, eventId: event.eventId } });
        const states =
          event.status === 'delivered'
            ? ['sending', 'accepted', 'unknown']
            : ['sending', 'accepted', 'unknown', 'delivered'];
        await tx.reportDelivery.updateMany({
          where: { id: delivery.id, provider, status: { in: states } },
          data: {
            status: event.status,
            leaseToken: null,
            leaseUntil: null,
            providerMessageId: delivery.providerMessageId ?? reference,
            ...(event.status === 'delivered'
              ? { deliveredAt: new Date(), lastError: null }
              : { lastError: `The email provider reported ${event.smtpDetail ?? event.status}` }),
          },
        });
        if (
          ['bounced', 'complained'].includes(event.status) &&
          (!event.recipientAddressHash ||
            event.recipientAddressHash === delivery.recipientAddressHash) &&
          delivery.recipient.verifiedEmail &&
          delivery.recipientAddressHash ===
            tokenHash(delivery.recipient.verifiedEmail.trim().toLowerCase())
        ) {
          const suppression = await tx.reportRecipient.updateMany({
            where: { id: delivery.recipientId, verifiedEmail: delivery.recipient.verifiedEmail },
            data: {
              suppressedReason: event.status,
              emailVerifiedAt: null,
              revision: { increment: 1 },
            },
          });
          if (suppression.count)
            await tx.reportDelivery.updateMany({
              where: { recipientId: delivery.recipientId, channel: 'email', status: 'pending' },
              data: {
                status: 'cancelled',
                lastError: 'Email recipient was suppressed after a provider event',
              },
            });
        }
        await tx.auditLog.create({
          data: {
            actorType: 'system',
            propertyId,
            action: 'report_delivery.provider_event',
            targetType: 'report_delivery',
            targetId: delivery.id,
            after: { provider, event: event.status, eventId: event.eventId },
          },
        });
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    await this.notificationLedger?.reportEmailReceipt(propertyId, delivery.id, event.status);
    return { received: true };
  }
  publicOrigin(owner: boolean) {
    const configured =
      this.config.get<string>(owner ? 'superAdmin.publicOrigin' : 'staff.publicOrigin') ?? '';
    const url = new URL(configured);
    if (url.protocol !== 'https:' && this.config.get('nodeEnv') === 'production')
      throw new ConflictException('The HTTPS report portal origin is not configured');
    return url.origin;
  }
  async testStorage(actor: StaffUserData, propertyId: string) {
    await this.permissions.owner(actor, propertyId);
    try {
      return await this.storage.probe();
    } catch {
      throw new ServiceUnavailableException(
        'Private report storage could not be verified. Check the report bucket, endpoint and credentials.',
      );
    }
  }
}
