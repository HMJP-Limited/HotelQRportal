import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import type { NotificationHistoryQuery, NotificationHistoryItem } from '@hotelqr/contracts';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
export const maskNotificationRecipient = (value: string) => {
  const separator = value.lastIndexOf('@');
  if (separator >= 0) {
    // Indexing keeps masking linear even for malformed provider/user input with many @ signs.
    if (separator === 0 || separator === value.length - 1) return 'Private recipient';
    return value[0] + '***' + value.slice(separator);
  }
  return value.startsWith('+') ? '••••' + value.slice(-4) : 'Private recipient';
};
export interface NotificationPayload {
  propertyId: string;
  deliveryId: string;
  subject: string;
  body: string;
  url?: string;
}
@Injectable()
export class NotificationLedgerService {
  constructor(
    readonly db: PrismaClient,
    private readonly vault: PhoneEncryptionService,
    private readonly audit: AuditService,
  ) {}
  decryptDestination(value: string) {
    return this.vault.decrypt(value);
  }
  seal(propertyId: string, id: string, data: { subject: string; body: string; url?: string }) {
    return this.vault.encrypt(JSON.stringify({ propertyId, deliveryId: id, ...data }));
  }
  open(propertyId: string, id: string, value: string): NotificationPayload {
    const data = JSON.parse(this.vault.decrypt(value)) as NotificationPayload;
    if (data.propertyId !== propertyId || data.deliveryId !== id)
      throw new Error('Notification payload binding is invalid');
    return data;
  }
  async observeStart(
    propertyId: string,
    event: string,
    channel: string,
    provider: string,
    recipient: string,
    invitationId?: string,
  ) {
    const now = new Date();
    return this.db.notificationDelivery.create({
      data: {
        propertyId,
        event,
        channel,
        provider,
        dedupKey: invitationId
          ? 'system:' +
            (event === 'staff.welcome' ? event : 'staff.invitation') +
            ':' +
            invitationId
          : 'system:' + randomUUID(),
        recipientKind: 'system',
        recipientLabel: maskNotificationRecipient(recipient),
        ...(channel === 'email'
          ? {
              recipientAddressHash: createHash('sha256')
                .update(recipient.trim().toLowerCase())
                .digest('hex'),
            }
          : {}),
        status: 'sending',
        attempts: 1,
        leaseUntil: new Date(now.getTime() + 120000),
        expiresAt: new Date(now.getTime() + 900000),
        contentExpiresAt: now,
        history: { create: { propertyId, number: 1, status: 'sending', provider } },
      },
    });
  }
  async observeFinish(
    id: string,
    propertyId: string,
    status: string,
    providerMessageId?: string,
    error?: string,
  ) {
    await this.db.$transaction(async (tx) => {
      await tx.notificationDelivery.updateMany({
        where: { id, propertyId, status: 'sending' },
        data: { status, providerMessageId, lastError: error ?? null, leaseUntil: null },
      });
      await tx.notificationAttempt.updateMany({
        where: { deliveryId: id, propertyId, number: 1 },
        data: { status, providerMessageId, error: error ?? null, completedAt: new Date() },
      });
    });
  }
  async emailEvent(
    propertyId: string,
    eventId: string,
    deliveryId: string | undefined,
    provider: string,
    variants: string[],
    status: string,
    addressHash?: string,
    smtpDetail?: string,
  ) {
    const row = await this.db.notificationDelivery.findFirst({
      where: {
        propertyId,
        channel: 'email',
        provider,
        OR: [
          ...(deliveryId ? [{ id: deliveryId }] : []),
          ...(variants.length ? [{ providerMessageId: { in: variants } }] : []),
        ],
      },
    });
    if (
      !row ||
      (row.providerMessageId && variants.length && !variants.includes(row.providerMessageId))
    )
      return { received: true, ignored: true };
    try {
      await this.db.$transaction(async (tx) => {
        await tx.reportWebhookReceipt.create({ data: { propertyId, eventId } });
        const states =
          status === 'delivered'
            ? ['sending', 'accepted', 'unknown']
            : ['sending', 'accepted', 'unknown', 'delivered'];
        await tx.notificationDelivery.updateMany({
          where: { id: row.id, propertyId, status: { in: states } },
          data: {
            status,
            lastError:
              status === 'delivered'
                ? null
                : 'The email provider reported ' + (smtpDetail ?? status),
            leaseToken: null,
            leaseUntil: null,
          },
        });
        await tx.notificationAttempt.updateMany({
          where: { deliveryId: row.id, propertyId, number: row.attempts },
          data: { status, completedAt: new Date() },
        });
        if (
          ['bounced', 'complained'].includes(status) &&
          row.recipientKind === 'staff' &&
          row.recipientId
        ) {
          const recipient = await tx.reportRecipient.findFirst({
            where: { id: row.recipientId, propertyId },
          });
          if (recipient?.verifiedEmail) {
            const current = createHash('sha256')
              .update(recipient.verifiedEmail.trim().toLowerCase())
              .digest('hex');
            if (row.recipientAddressHash === current && (!addressHash || addressHash === current)) {
              await tx.reportRecipient.updateMany({
                where: { id: recipient.id, propertyId, verifiedEmail: recipient.verifiedEmail },
                data: {
                  suppressedReason: status,
                  emailVerifiedAt: null,
                  revision: { increment: 1 },
                },
              });
              await tx.notificationDelivery.updateMany({
                where: {
                  propertyId,
                  recipientId: recipient.id,
                  channel: 'email',
                  status: 'queued',
                },
                data: {
                  status: 'cancelled',
                  lastError: 'Email recipient was suppressed by a provider event',
                },
              });
              await tx.reportDelivery.updateMany({
                where: {
                  propertyId,
                  recipientId: recipient.id,
                  channel: 'email',
                  status: 'pending',
                },
                data: {
                  status: 'cancelled',
                  lastError: 'Email recipient was suppressed by a provider event',
                },
              });
            }
          }
        }
        await tx.auditLog.create({
          data: {
            propertyId,
            actorType: 'system',
            action: 'notification_delivery.email_event',
            targetType: 'notification_delivery',
            targetId: row.id,
            after: { provider, status, eventId },
          },
        });
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    return { received: true };
  }
  async beginReportAttempt(row: { id: string; propertyId: string; provider: string | null }) {
    const last = await this.db.notificationAttempt.findFirst({
      where: { propertyId: row.propertyId, reportDeliveryId: row.id },
      orderBy: { number: 'desc' },
    });
    return this.db.notificationAttempt.create({
      data: {
        propertyId: row.propertyId,
        reportDeliveryId: row.id,
        number: (last?.number ?? 0) + 1,
        status: 'sending',
        provider: row.provider,
      },
    });
  }
  async finishReportAttempt(
    id: string,
    status: string,
    provider?: string,
    providerMessageId?: string,
    error?: string,
  ) {
    await this.db.notificationAttempt.updateMany({
      where: { id, status: 'sending' },
      data: { status, provider, providerMessageId, error: error ?? null, completedAt: new Date() },
    });
  }
  async reportEmailReceipt(propertyId: string, id: string, status: string) {
    const last = await this.db.notificationAttempt.findFirst({
      where: { propertyId, reportDeliveryId: id },
      orderBy: { number: 'desc' },
    });
    if (last)
      await this.db.notificationAttempt.updateMany({
        where: {
          id: last.id,
          propertyId,
          status: {
            in:
              status === 'delivered'
                ? ['sending', 'accepted', 'unknown']
                : ['sending', 'accepted', 'unknown', 'delivered'],
          },
        },
        data: { status, completedAt: new Date() },
      });
  }
  private async pageIds(propertyId: string, q: NotificationHistoryQuery) {
    const filter: Prisma.Sql[] = [
      Prisma.sql`"propertyId"=${propertyId}`,
      Prisma.sql`"createdAt">=${q.from ? new Date(q.from) : new Date(Date.now() - 90 * 86400000)}`,
    ];
    if (q.to) filter.push(Prisma.sql`"createdAt"<=${new Date(q.to)}`);
    if (q.channel) filter.push(Prisma.sql`channel=${q.channel}`);
    if (q.status) filter.push(Prisma.sql`status=${q.status}`);
    if (q.event) filter.push(Prisma.sql`event=${q.event}`);
    if (q.cursor) {
      let c: { date: string; id: string };
      try {
        c = JSON.parse(Buffer.from(q.cursor, 'base64url').toString());
        if (!/^([nr]):[a-f0-9-]{36}$/.test(c.id) || !Number.isFinite(Date.parse(c.date)))
          throw Error();
      } catch {
        throw new BadRequestException('Delivery cursor is invalid');
      }
      filter.push(Prisma.sql`("createdAt",id)<(${new Date(c.date)},${c.id})`);
    }
    return this.db.$queryRaw<Array<{ id: string; createdAt: Date }>>(
      Prisma.sql`WITH items AS (SELECT 'n:'||id AS id,"propertyId",event,channel,status,"createdAt" FROM notification_deliveries WHERE "propertyId"=${propertyId} UNION ALL SELECT 'r:'||id AS id,"propertyId",'report.ready' AS event,channel,CASE WHEN status='pending' THEN 'queued' ELSE status END AS status,"createdAt" FROM report_deliveries WHERE "propertyId"=${propertyId} AND channel='email') SELECT id,"createdAt" FROM items WHERE ${Prisma.join(filter, ' AND ')} ORDER BY "createdAt" DESC,id DESC LIMIT ${q.limit + 1}`,
    );
  }
  async history(propertyId: string, q: NotificationHistoryQuery) {
    const selected = await this.pageIds(propertyId, q),
      hasNext = selected.length > q.limit,
      ids = selected.slice(0, q.limit);
    const [normal, reports] = await Promise.all([
      this.db.notificationDelivery.findMany({
        where: {
          propertyId,
          id: { in: ids.filter((r) => r.id.startsWith('n:')).map((r) => r.id.slice(2)) },
        },
      }),
      this.db.reportDelivery.findMany({
        where: {
          propertyId,
          id: { in: ids.filter((r) => r.id.startsWith('r:')).map((r) => r.id.slice(2)) },
        },
        include: {
          recipient: { include: { user: { select: { email: true } } } },
          run: { select: { expiresAt: true, status: true } },
        },
      }),
    ]);
    const mapped = new Map<string, NotificationHistoryItem>();
    for (const row of normal)
      mapped.set('n:' + row.id, {
        id: 'n:' + row.id,
        event: row.event,
        channel: row.channel,
        status: row.status,
        recipient: row.recipientLabel,
        provider: row.provider,
        attempts: row.attempts,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        lastError: row.lastError,
        source: 'notification',
        canRetry:
          row.recipientKind !== 'system' &&
          ['failed', 'unknown'].includes(row.status) &&
          row.expiresAt > new Date() &&
          Boolean(row.payloadEnc) &&
          row.attempts < 10,
      });
    for (const row of reports)
      mapped.set('r:' + row.id, {
        id: 'r:' + row.id,
        event: 'report.ready',
        channel: 'email',
        status: row.status === 'pending' ? 'queued' : row.status,
        recipient: maskNotificationRecipient(row.recipient.user.email),
        provider: row.provider,
        attempts: row.attempts,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        lastError: row.lastError,
        source: 'report',
        canRetry:
          ['failed', 'unknown', 'cancelled'].includes(row.status) &&
          row.run.status === 'ready' &&
          row.run.expiresAt > new Date(),
      });
    const last = ids[ids.length - 1];
    return {
      items: ids.map((r) => mapped.get(r.id)!).filter(Boolean),
      nextCursor:
        hasNext && last
          ? Buffer.from(
              JSON.stringify({ date: last.createdAt.toISOString(), id: last.id }),
            ).toString('base64url')
          : null,
    };
  }
  async detail(propertyId: string, sourceId: string) {
    const { source, id } = this.parseId(sourceId);
    if (source === 'r') {
      const row = await this.requireReport(propertyId, id);
      const { notificationPayloadEnc, ...meta } = row;
      return {
        delivery: meta,
        attempts: await this.db.notificationAttempt.findMany({
          where: { propertyId, reportDeliveryId: row.id },
          orderBy: { number: 'desc' },
        }),
        payload:
          notificationPayloadEnc && row.createdAt > new Date(Date.now() - 7 * 86400000)
            ? this.open(propertyId, row.id, notificationPayloadEnc)
            : null,
        source: 'report',
      };
    }
    const row = await this.db.notificationDelivery.findFirst({
      where: { id, propertyId },
      include: { history: { orderBy: { number: 'desc' } } },
    });
    if (!row) throw new NotFoundException('Delivery not found');
    const { payloadEnc, history, ...meta } = row;
    return {
      delivery: meta,
      attempts: history,
      payload:
        payloadEnc && row.contentExpiresAt > new Date()
          ? this.open(propertyId, id, payloadEnc)
          : null,
      source: 'notification',
    };
  }
  async requireReport(propertyId: string, id: string) {
    const row = await this.db.reportDelivery.findFirst({
      where: { id, propertyId },
      select: {
        id: true,
        propertyId: true,
        status: true,
        provider: true,
        attempts: true,
        lastError: true,
        createdAt: true,
        updatedAt: true,
        notificationPayloadEnc: true,
        notificationTemplateRevision: true,
        notificationTemplateLocale: true,
      },
    });
    if (!row) throw new NotFoundException('Delivery not found');
    return row;
  }
  parseId(value: string) {
    if (!/^[nr]:[a-f0-9-]{36}$/.test(value))
      throw new BadRequestException('Delivery identifier is invalid');
    return { source: value[0], id: value.slice(2) };
  }
  async retry(propertyId: string, id: string, actor: StaffUserData, ack: boolean) {
    const row = await this.db.notificationDelivery.findFirst({ where: { id, propertyId } });
    if (!row) throw new NotFoundException('Delivery not found');
    if (
      row.recipientKind === 'system' ||
      !['failed', 'unknown'].includes(row.status) ||
      row.attempts >= 10 ||
      row.expiresAt <= new Date() ||
      !row.payloadEnc
    )
      throw new ConflictException('This delivery cannot be retried');
    if (row.status === 'unknown' && !ack)
      throw new ConflictException(
        'This message may already have arrived. Acknowledge possible duplication before retrying.',
      );
    await this.db.$transaction(async (tx) => {
      const changed = await tx.notificationDelivery.updateMany({
        where: { id, propertyId, status: row.status, attempts: row.attempts },
        data: {
          status: 'queued',
          nextAttemptAt: new Date(),
          lastError: null,
          leaseToken: null,
          leaseUntil: null,
        },
      });
      if (!changed.count) throw new ConflictException('Delivery changed. Refresh before retrying.');
      await tx.auditLog.create({
        data: {
          propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'notification_delivery.retried',
          targetType: 'notification_delivery',
          targetId: id,
          after: { acknowledgedDuplicateRisk: ack },
        },
      });
    });
    return { queued: true };
  }
}
