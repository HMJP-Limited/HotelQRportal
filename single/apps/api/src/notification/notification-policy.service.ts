import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import {
  NOTIFICATION_EVENTS,
  NotificationEventSchema,
  type NotificationEvent,
  type NotificationChannel,
  type NotificationLocale,
  type SaveNotificationRule,
  type SaveNotificationTemplate,
  type NotificationTemplateView,
  type NotificationRuleView,
} from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import {
  defaultNotificationTemplate,
  validateNotificationTemplate,
  renderNotificationTemplate,
} from './notification-catalogue.js';
@Injectable()
export class NotificationPolicyService {
  constructor(
    readonly db: PrismaClient,
    private readonly audit: AuditService,
    readonly permissions: ReportPermissions,
  ) {}
  async authorize(propertyId: string, actor: StaffUserData) {
    await this.permissions.owner(actor, propertyId);
  }
  async templates(propertyId: string) {
    const rows = await this.db.notificationTemplate.findMany({ where: { propertyId } });
    return NOTIFICATION_EVENTS.flatMap((e) =>
      e.channels.flatMap((channel) =>
        (['en', 'pcm', 'fr'] as const).map((locale) => {
          const row = rows.find(
            (r) => r.event === e.id && r.channel === channel && r.locale === locale,
          );
          return row
            ? {
                ...defaultNotificationTemplate(e.id, channel, locale),
                ...(!row.useDefault ? { subject: row.subject, body: row.body } : {}),
                revision: row.revision,
                custom: !row.useDefault,
                updatedAt: row.updatedAt.toISOString(),
              }
            : defaultNotificationTemplate(e.id, channel, locale);
        }),
      ),
    );
  }
  async template(
    propertyId: string,
    event: NotificationEvent,
    channel: NotificationChannel,
    locale: NotificationLocale,
  ): Promise<NotificationTemplateView> {
    const row = await this.db.notificationTemplate.findUnique({
      where: { propertyId_event_channel_locale: { propertyId, event, channel, locale } },
    });
    const fallback = defaultNotificationTemplate(event, channel, locale);
    return row
      ? {
          ...fallback,
          ...(!row.useDefault ? { subject: row.subject, body: row.body } : {}),
          revision: row.revision,
          custom: !row.useDefault,
          updatedAt: row.updatedAt.toISOString(),
        }
      : fallback;
  }
  preview(input: Omit<SaveNotificationTemplate, 'revision'>) {
    validateNotificationTemplate(input);
    const event = NOTIFICATION_EVENTS.find((e) => e.id === input.event)!;
    return {
      ...renderNotificationTemplate(input, event.sample, input.channel),
      variables: event.variables,
      sample: true,
    };
  }
  async saveTemplate(
    propertyId: string,
    input: SaveNotificationTemplate,
    actor: StaffUserData,
    reset = false,
  ) {
    validateNotificationTemplate(input);
    const key = { propertyId, event: input.event, channel: input.channel, locale: input.locale };
    try {
      await this.db.$transaction(async (tx) => {
        const before = await tx.notificationTemplate.findUnique({
          where: { propertyId_event_channel_locale: key },
        });
        if ((before?.revision ?? 0) !== input.revision)
          throw new ConflictException('Template changed. Reload before publishing.');
        const data = {
          subject: input.subject,
          body: input.body,
          useDefault: reset,
          revision: input.revision + 1,
        };
        if (before) {
          const result = await tx.notificationTemplate.updateMany({
            where: { id: before.id, propertyId, revision: input.revision },
            data,
          });
          if (!result.count)
            throw new ConflictException('Template changed. Reload before publishing.');
        } else await tx.notificationTemplate.create({ data: { ...key, ...data } });
        await tx.auditLog.create({
          data: {
            propertyId,
            actorType: 'staff',
            actorId: actor.id,
            action: reset ? 'notification_template.reset' : 'notification_template.published',
            targetType: 'notification_template',
            targetId: before?.id,
            after: {
              event: input.event,
              channel: input.channel,
              locale: input.locale,
              revision: data.revision,
            },
          },
        });
      });
      return this.template(propertyId, input.event, input.channel, input.locale);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException('Template changed. Reload before publishing.');
      throw e;
    }
  }
  async rules(propertyId: string): Promise<NotificationRuleView[]> {
    const rows = await this.db.notificationRule.findMany({ where: { propertyId } });
    return NOTIFICATION_EVENTS.map((event) => {
      const row = rows.find((r) => r.event === event.id);
      return {
        event: event.id,
        enabled: row?.enabled ?? true,
        channels: (row?.channels ?? [...event.defaults]) as NotificationChannel[],
        emailRecipientIds: row?.emailRecipientIds ?? [],
        revision: row?.revision ?? 0,
        custom: Boolean(row),
        updatedAt: row?.updatedAt.toISOString() ?? null,
      };
    });
  }
  async rule(propertyId: string, event: NotificationEvent) {
    return (await this.rules(propertyId)).find((r) => r.event === event)!;
  }
  async recipients(propertyId: string) {
    const rows = await this.db.reportRecipient.findMany({
      where: {
        propertyId,
        revokedAt: null,
        emailEnabled: true,
        emailVerifiedAt: { not: null },
        suppressedReason: null,
        user: { status: 'active' },
        packs: { has: 'operations' },
      },
      select: {
        id: true,
        verifiedEmail: true,
        user: { select: { name: true, email: true } },
        outletIds: true,
      },
    });
    return rows
      .filter((row) => row.verifiedEmail === row.user.email)
      .map(({ verifiedEmail: _verified, ...row }) => row);
  }
  async saveRule(propertyId: string, input: SaveNotificationRule, actor: StaffUserData) {
    if (input.event === 'report.ready' && input.emailRecipientIds.length)
      throw new BadRequestException('Report recipients are controlled by report schedules');
    if (input.emailRecipientIds.length) {
      const rows = await this.recipients(propertyId);
      if (input.emailRecipientIds.some((id) => !rows.some((r) => r.id === id)))
        throw new BadRequestException('Select verified email recipients with operations access');
    }
    try {
      await this.db.$transaction(async (tx) => {
        const before = await tx.notificationRule.findUnique({
          where: { propertyId_event: { propertyId, event: input.event } },
        });
        if ((before?.revision ?? 0) !== input.revision)
          throw new ConflictException('Rule changed. Reload before saving.');
        const data = {
          enabled: input.enabled,
          channels: input.channels,
          emailRecipientIds: input.emailRecipientIds,
          revision: input.revision + 1,
        };
        if (before) {
          const changed = await tx.notificationRule.updateMany({
            where: { id: before.id, propertyId, revision: input.revision },
            data,
          });
          if (!changed.count) throw new ConflictException('Rule changed. Reload before saving.');
        } else
          await tx.notificationRule.create({ data: { propertyId, event: input.event, ...data } });
        await tx.auditLog.create({
          data: {
            propertyId,
            actorId: actor.id,
            actorType: 'staff',
            action: 'notification_rule.updated',
            targetType: 'notification_rule',
            targetId: before?.id,
            after: { event: input.event, ...data },
          },
        });
      });
      return this.rule(propertyId, input.event);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException('Rule changed. Reload before saving.');
      throw e;
    }
  }
  async requireEvent(event: string) {
    const parsed = NotificationEventSchema.safeParse(event);
    if (!parsed.success) throw new NotFoundException('Notification event not found');
    return parsed.data;
  }
}
