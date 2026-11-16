import { Injectable, ForbiddenException, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { NotificationChannel, NotificationEvent } from '@hotelqr/contracts';
import { NOTIFICATION_EVENTS } from '@hotelqr/contracts';
import { NotificationPolicyService } from './notification-policy.service.js';
import {
  NotificationLedgerService,
  maskNotificationRecipient,
} from './notification-ledger.service.js';
import { notificationLocale, renderNotificationTemplate } from './notification-catalogue.js';
import { NotificationService } from './notification.service.js';
import { SmsSettingsService } from './sms-settings.service.js';
import { ReportMail, ReportEmailError, tokenHash } from '../reports/report-mail.js';
import type { NotificationTransportResult } from './notification-delivery.types.js';
const eligible = (event: string, status: string) =>
  event === 'order.accepted'
    ? ['accepted', 'preparing'].includes(status)
    : event === 'order.cancelled'
      ? status === 'cancelled'
      : event === 'order.ready'
        ? ['ready', 'out_for_delivery'].includes(status)
        : event === 'runner.at_door'
          ? status === 'out_for_delivery'
          : event === 'order.delivered'
            ? ['delivered', 'completed', 'completed_with_comp'].includes(status)
            : !['cancelled', 'voided'].includes(status);
@Injectable()
export class NotificationEngine {
  private readonly logger = new Logger(NotificationEngine.name);
  constructor(
    readonly db: PrismaClient,
    private readonly policy: NotificationPolicyService,
    private readonly ledger: NotificationLedgerService,
    private readonly notifications: NotificationService,
    private readonly sms: SmsSettingsService,
    private readonly mail: ReportMail,
  ) {}
  async materialize(id: string) {
    const token = randomUUID(),
      now = new Date();
    const claim = await this.db.notificationEvent.updateMany({
      where: {
        id,
        status: 'pending',
        nextAttemptAt: { lte: now },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      },
      data: {
        leaseUntil: new Date(now.getTime() + 120000),
        leaseToken: token,
        attempts: { increment: 1 },
      },
    });
    if (!claim.count) return;
    const event = await this.db.notificationEvent.findUniqueOrThrow({ where: { id } });
    try {
      const order = await this.db.order.findFirst({
        where: { id: event.orderId, propertyId: event.propertyId },
        include: {
          property: { select: { name: true, locale: true } },
          outlet: { select: { nameI18n: true } },
          guestSession: { select: { deviceLanguage: true } },
        },
      });
      if (!order || order.isSynthetic) {
        await this.finishEvent(id, token);
        return;
      }
      const definition = NOTIFICATION_EVENTS.find((e) => e.id === event.event);
      if (!definition || event.event === 'report.ready')
        throw Error('Event definition unavailable');
      const rule = await this.policy.rule(event.propertyId, event.event as NotificationEvent),
        live = event.expiresAt > now && eligible(event.event, order.status),
        locale = notificationLocale(order.guestSession?.deviceLanguage);
      const names = order.outlet.nameI18n as Record<string, string>;
      const variables = {
        hotel_name: order.property.name,
        outlet_name: names[locale] ?? names.en ?? 'Outlet',
        order_number: order.number,
        eta_minutes: String(Math.ceil((order.deliveryEtaSeconds ?? 0) / 60)),
      };
      const channels = (
        rule.enabled
          ? rule.channels
          : rule.channels.length
            ? rule.channels
            : [...definition.defaults]
      ) as NotificationChannel[];
      for (const channel of channels) {
        const template = await this.policy.template(
            event.propertyId,
            event.event as NotificationEvent,
            channel,
            channel === 'email' ? notificationLocale(order.property.locale) : locale,
          ),
          message = renderNotificationTemplate(template, variables, channel);
        const targets: Array<{
          kind: string;
          recipientId: string | null;
          subscriptionId: string | null;
        }> =
          channel === 'email'
            ? rule.emailRecipientIds.map((recipientId) => ({
                kind: 'staff',
                recipientId,
                subscriptionId: null as string | null,
              }))
            : channel === 'sms'
              ? [
                  {
                    kind: 'guest',
                    recipientId: order.guestSessionId,
                    subscriptionId: null as string | null,
                  },
                ]
              : (order.guestSessionId
                  ? await this.db.pushSubscription.findMany({
                      where: {
                        guestSessionId: order.guestSessionId,
                        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                      },
                      take: 20,
                      select: { id: true },
                    })
                  : []
                ).map((subscription) => ({
                  kind: 'guest',
                  recipientId: order.guestSessionId,
                  subscriptionId: subscription.id,
                }));
        if (!targets.length)
          targets.push({
            kind: channel === 'email' ? 'staff' : 'guest',
            recipientId: order.guestSessionId,
            subscriptionId: null,
          });
        for (const target of targets) {
          const deliveryId = randomUUID(),
            skip = !rule.enabled
              ? 'Event rule is disabled'
              : !live
                ? 'Notification expired or order has advanced'
                : channel !== 'email' && !order.guestSessionId
                  ? 'Guest session is unavailable'
                  : channel === 'push' && !target.subscriptionId
                    ? 'No active push subscription'
                    : channel === 'email' && !rule.emailRecipientIds.length
                      ? 'No staff email recipients'
                      : null;
          const payload = {
            ...message,
            ...(channel === 'push' ? { url: `/orders/${order.id}` } : {}),
          };
          if (channel === 'email')
            payload.body += `\n\n${variables.hotel_name} · ${variables.outlet_name}\nOrder ${order.number}\nSign in to the staff portal to review this order.`;
          await this.db.notificationDelivery.createMany({
            data: {
              id: deliveryId,
              propertyId: event.propertyId,
              eventId: id,
              dedupKey: `${event.sourceKey}:${channel}:${target.recipientId}:${target.subscriptionId ?? ''}`,
              event: event.event,
              channel,
              recipientKind: target.kind,
              recipientId: target.recipientId,
              recipientLabel:
                channel === 'push'
                  ? 'Guest browser'
                  : channel === 'sms'
                    ? 'Guest phone'
                    : 'Staff email',
              guestSessionId: order.guestSessionId,
              orderId: order.id,
              outletId: order.outletId,
              subscriptionId: target.subscriptionId,
              templateRevision: template.revision,
              templateLocale: template.locale,
              payloadEnc: this.ledger.seal(event.propertyId, deliveryId, payload),
              status: skip ? 'skipped' : 'queued',
              lastError: skip,
              expiresAt: event.expiresAt,
              contentExpiresAt: new Date(now.getTime() + 7 * 86400000),
            },
            skipDuplicates: true,
          });
        }
      }
      await this.finishEvent(id, token);
    } catch {
      this.logger.warn(
        `Notification event ${id} could not be prepared (attempt ${event.attempts})`,
      );
      if (event.attempts >= 5) {
        await this.db.notificationDelivery.createMany({
          data: {
            propertyId: event.propertyId,
            eventId: event.id,
            dedupKey: `${event.sourceKey}:materialization-failed`,
            event: event.event,
            channel: 'email',
            recipientKind: 'system',
            recipientLabel: 'Event processing',
            status: 'failed',
            lastError:
              'Event processing failed before recipients were resolved. Inspect server diagnostics.',
            expiresAt: event.expiresAt,
            contentExpiresAt: now,
          },
          skipDuplicates: true,
        });
      }
      await this.db.notificationEvent.updateMany({
        where: { id, leaseToken: token },
        data: {
          status: event.attempts >= 5 ? 'failed' : 'pending',
          nextAttemptAt: new Date(Date.now() + 60000),
          leaseToken: null,
          leaseUntil: null,
        },
      });
    }
  }
  private finishEvent(id: string, token: string) {
    return this.db.notificationEvent.updateMany({
      where: { id, leaseToken: token },
      data: { status: 'materialized', leaseToken: null, leaseUntil: null },
    });
  }
  async deliver(id: string) {
    const now = new Date(),
      token = randomUUID();
    const claimed = await this.db.notificationDelivery.updateMany({
      where: { id, status: 'queued', nextAttemptAt: { lte: now } },
      data: {
        status: 'sending',
        attempts: { increment: 1 },
        leaseToken: token,
        leaseUntil: new Date(now.getTime() + 120000),
      },
    });
    if (!claimed.count) return;
    const row = await this.db.notificationDelivery.findUniqueOrThrow({ where: { id } });
    await this.db.notificationAttempt.create({
      data: { propertyId: row.propertyId, deliveryId: id, number: row.attempts, status: 'sending' },
    });
    let outcome: NotificationTransportResult = {
      status: 'skipped',
      provider: 'none',
      error: 'Notification is unavailable',
    };
    try {
      if (row.expiresAt <= now || !row.payloadEnc) throw Error('Notification expired');
      const rule = await this.policy.rule(row.propertyId, row.event as NotificationEvent);
      if (!rule.enabled || !rule.channels.includes(row.channel as NotificationChannel))
        throw Error('Event rule is disabled for this channel');
      const order = await this.db.order.findFirst({
        where: { id: row.orderId!, propertyId: row.propertyId, isSynthetic: false },
      });
      if (!order || !eligible(row.event, order.status))
        throw Error('The order has advanced beyond this notification');
      const payload = this.ledger.open(row.propertyId, id, row.payloadEnc);
      if (row.channel === 'sms') {
        const session = await this.db.guestSession.findFirst({
          where: { id: row.guestSessionId!, outlet: { propertyId: row.propertyId } },
          include: {
            consentRecords: {
              where: { scope: 'sms' },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
            },
          },
        });
        const consent = session?.consentRecords[0];
        if (!session?.notifyPhoneEnc || !consent?.granted || consent.withdrawnAt)
          throw Error('Guest SMS consent or phone is unavailable');
        const phone = this.notificationsPhone(session.notifyPhoneEnc);
        await this.db.notificationDelivery.updateMany({
          where: { id, leaseToken: token },
          data: { recipientLabel: maskNotificationRecipient(phone) },
        });
        outcome = await this.sms.sendDetailedForOutlet(order.outletId, phone, payload.body);
      } else if (row.channel === 'push') {
        if (!row.subscriptionId) throw Error('Push subscription is unavailable');
        const subscription = await this.db.pushSubscription.findFirst({
          where: { id: row.subscriptionId, guestSessionId: row.guestSessionId! },
        });
        if (!subscription) throw Error('Push permission was withdrawn');
        outcome = await this.notifications.sendPushSubscription(row.subscriptionId, {
          title: payload.subject,
          body: payload.body,
          url: payload.url,
          orderId: row.orderId,
          type: row.event,
          tag: id,
        });
      } else {
        if (!row.recipientId || !rule.emailRecipientIds.includes(row.recipientId))
          throw Error('Recipient removed from the rule');
        const recipient = await this.db.reportRecipient.findFirst({
          where: { id: row.recipientId, propertyId: row.propertyId, revokedAt: null },
        });
        if (
          !recipient ||
          !recipient.emailEnabled ||
          !recipient.emailVerifiedAt ||
          recipient.suppressedReason
        )
          throw Error('Staff email recipient is unavailable');
        const person = await this.policy.permissions.actor(recipient.userId);
        await this.policy.permissions.recipientScope(person, recipient, 'operations', [
          order.outletId,
        ]);
        if (recipient.verifiedEmail !== person.email)
          throw Error('Staff email address needs verification');
        const channel = await this.db.reportEmailChannel.findUnique({
          where: { propertyId: row.propertyId },
        });
        if (!channel?.enabled || !channel.testedAt || channel.testedRevision !== channel.revision)
          throw Error('Email channel is disabled or unverified');
        await this.db.notificationDelivery.updateMany({
          where: { id, leaseToken: token },
          data: {
            recipientLabel: maskNotificationRecipient(person.email),
            recipientAddressHash: tokenHash(person.email.trim().toLowerCase()),
            provider: channel.provider,
          },
        });
        try {
          const messageId = await this.mail.send(
            channel,
            person.email,
            payload.subject,
            payload.body,
            `<hotelqr-notification-${id}@${channel.fromEmail.split('@')[1]}>`,
          );
          outcome = {
            status: 'accepted',
            provider: channel.provider,
            providerMessageId: messageId,
          };
        } catch (e) {
          outcome = this.emailFailure(e, channel.provider);
        }
      }
    } catch (error) {
      const denied = error instanceof ForbiddenException || error instanceof NotFoundException;
      const expected =
        error instanceof Error &&
        [
          'Notification expired',
          'Event rule is disabled for this channel',
          'The order has advanced beyond this notification',
          'Guest SMS consent or phone is unavailable',
          'Push subscription is unavailable',
          'Push permission was withdrawn',
          'Recipient removed from the rule',
          'Staff email recipient is unavailable',
          'Staff email address needs verification',
          'Email channel is disabled or unverified',
        ].includes(error.message);
      outcome = {
        status: denied || expected ? 'skipped' : 'queued',
        provider: row.channel === 'push' ? 'web_push' : row.channel,
        error:
          error instanceof Error &&
          [
            'Notification expired',
            'Event rule is disabled for this channel',
            'The order has advanced beyond this notification',
            'Guest SMS consent or phone is unavailable',
            'Push subscription is unavailable',
            'Push permission was withdrawn',
            'Recipient removed from the rule',
            'Staff email recipient is unavailable',
            'Staff email address needs verification',
            'Email channel is disabled or unverified',
          ].includes(error.message)
            ? error.message
            : denied
              ? 'Recipient or permission is unavailable'
              : 'Pre-delivery validation was unavailable; retry scheduled',
      };
    }
    const status = outcome.status === 'queued' && row.attempts >= 3 ? 'failed' : outcome.status;
    await this.db.$transaction(async (tx) => {
      const changed = await tx.notificationDelivery.updateMany({
        where: { id, status: 'sending', leaseToken: token },
        data: {
          status,
          provider: outcome.provider,
          providerMessageId: outcome.providerMessageId,
          lastError: outcome.error ?? null,
          nextAttemptAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** row.attempts) * 1000),
          leaseToken: null,
          leaseUntil: null,
        },
      });
      if (!changed.count) return;
      await tx.notificationAttempt.updateMany({
        where: { deliveryId: id, propertyId: row.propertyId, number: row.attempts },
        data: {
          status,
          provider: outcome.provider,
          providerMessageId: outcome.providerMessageId,
          error: outcome.error ?? null,
          completedAt: new Date(),
        },
      });
    });
  }
  private notificationsPhone(value: string) {
    return this.ledger.decryptDestination(value);
  }
  private emailFailure(error: unknown, provider: string): NotificationTransportResult {
    if (error instanceof ReportEmailError)
      return {
        status: error.deliveryState === 'pending' ? 'queued' : error.deliveryState,
        provider,
        error: 'Email provider could not confirm acceptance; review before retrying',
      };
    const e = error as { responseCode?: number; command?: string };
    return {
      status: e.responseCode ? (e.responseCode >= 500 ? 'failed' : 'queued') : 'unknown',
      provider,
      error: e.responseCode
        ? 'Email provider rejected this attempt'
        : 'Email acknowledgement was lost. Review before retrying.',
    };
  }
}
