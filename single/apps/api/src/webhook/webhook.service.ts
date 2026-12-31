import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { CreateWebhookSubscription, UpdateWebhookSubscription } from '@hotelqr/contracts';
import { createHmac, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { WebhookSecretService } from './webhook-secret.service.js';
import { assertSafeWebhookUrl, postSafeWebhook } from './webhook-security.js';

@Injectable()
export class WebhookService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly vault: WebhookSecretService,
    private readonly audit: AuditService,
  ) {}

  list(propertyId: string) {
    return this.prisma.webhookSubscription.findMany({
      where: { propertyId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        propertyId: true,
        name: true,
        url: true,
        events: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async create(propertyId: string, input: CreateWebhookSubscription, actor: StaffUserData) {
    await this.validateUrl(input.url);
    const secret = this.vault.generate();
    const subscription = await this.prisma.webhookSubscription.create({
      data: {
        propertyId,
        name: input.name,
        status: input.status ?? 'active',
        url: input.url,
        events: input.events,
        secretEncrypted: this.vault.encrypt(secret),
      },
    });
    await this.log(
      actor,
      propertyId,
      'webhook.subscription_created',
      subscription.id,
      undefined,
      this.publicView(subscription),
    );
    return { ...this.publicView(subscription), secret };
  }

  async update(
    propertyId: string,
    id: string,
    input: UpdateWebhookSubscription,
    actor: StaffUserData,
  ) {
    const before = await this.requireSubscription(propertyId, id);
    if (input.url) await this.validateUrl(input.url);
    const after = await this.prisma.webhookSubscription.update({ where: { id }, data: input });
    if (input.status === 'disabled') {
      await this.prisma.webhookDelivery.updateMany({
        where: { subscriptionId: id, status: 'pending' },
        data: { status: 'cancelled', nextAttemptAt: null, lastError: 'Subscription disabled' },
      });
    }
    await this.log(
      actor,
      propertyId,
      'webhook.subscription_updated',
      id,
      this.publicView(before),
      this.publicView(after),
    );
    return this.publicView(after);
  }

  async remove(propertyId: string, id: string, actor: StaffUserData) {
    const before = await this.requireSubscription(propertyId, id);
    await this.prisma.webhookSubscription.delete({ where: { id } });
    await this.log(actor, propertyId, 'webhook.subscription_deleted', id, this.publicView(before));
    return { deleted: true };
  }

  async rotate(propertyId: string, id: string, actor: StaffUserData) {
    const before = await this.requireSubscription(propertyId, id);
    const secret = this.vault.generate();
    const after = await this.prisma.webhookSubscription.update({
      where: { id },
      data: { secretEncrypted: this.vault.encrypt(secret) },
    });
    await this.log(
      actor,
      propertyId,
      'webhook.secret_rotated',
      id,
      this.publicView(before),
      this.publicView(after),
    );
    return { ...this.publicView(after), secret };
  }

  async deliveries(propertyId: string, subscriptionId: string, status?: string) {
    await this.requireSubscription(propertyId, subscriptionId);
    return this.prisma.webhookDelivery.findMany({
      where: { subscriptionId, ...(status ? { status } : {}) },
      include: { event: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async test(propertyId: string, id: string, actor: StaffUserData) {
    const sub = await this.requireSubscription(propertyId, id);
    if (sub.status !== 'active') throw new BadRequestException('Enable this endpoint first');
    await this.validateUrl(sub.url);
    const event = await this.prisma.webhookEvent.create({
      data: {
        propertyId,
        type: 'webhook.test',
        aggregateType: 'subscription',
        aggregateId: id,
        sourceKey: 'test:' + randomUUID(),
        occurredAt: new Date(),
        payload: { test: true },
        deliveries: { create: { subscriptionId: id, status: 'pending' } },
      },
    });
    await this.log(actor, propertyId, 'webhook.test_queued', id, undefined, { eventId: event.id });
    return { eventId: event.id };
  }
  async replay(propertyId: string, deliveryId: string, actor: StaffUserData) {
    const delivery = await this.prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, subscription: { propertyId } },
    });
    if (!delivery) throw new NotFoundException('Webhook delivery not found');
    const updated = await this.prisma.webhookDelivery.update({
      where: { id: deliveryId },
      data: { status: 'pending', attempts: 0, lastError: null, nextAttemptAt: null },
    });
    await this.log(actor, propertyId, 'webhook.delivery_replayed', deliveryId, delivery, updated);
    return updated;
  }

  async materializeDeliveries() {
    await this.prisma.$executeRaw`
      INSERT INTO "webhook_deliveries" ("id", "subscriptionId", "eventId", "status", "createdAt", "updatedAt")
      SELECT gen_random_uuid()::text, s."id", e."id", 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM "webhook_subscriptions" s JOIN "webhook_events" e ON e."propertyId" = s."propertyId"
      WHERE s."status" = 'active' AND e."type" = ANY(s."events") AND e."createdAt" >= s."createdAt"
      ON CONFLICT ("subscriptionId", "eventId") DO NOTHING
    `;
    return this.prisma.webhookDelivery.findMany({
      where: {
        status: 'pending',
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  }

  async deliver(deliveryId: string, attempt: number, maxAttempts: number) {
    const delivery = await this.prisma.webhookDelivery.findUnique({
      where: { id: deliveryId },
      include: { subscription: true, event: true },
    });
    if (!delivery || delivery.status === 'delivered') return;
    if (delivery.status === 'cancelled') return;
    if (
      delivery.subscription.status !== 'active' ||
      (delivery.event.type === 'webhook.test'
        ? delivery.event.aggregateId !== delivery.subscriptionId
        : !delivery.subscription.events.includes(delivery.event.type))
    ) {
      await this.prisma.webhookDelivery.updateMany({
        where: { id: deliveryId, status: 'pending' },
        data: { status: 'cancelled' },
      });
      return;
    }
    try {
      const body = JSON.stringify({
        version: '2026-09-01',
        id: delivery.event.id,
        type: delivery.event.type,
        occurredAt: delivery.event.occurredAt.toISOString(),
        propertyId: delivery.event.propertyId,
        data: delivery.event.payload,
      });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const secret = this.vault.decrypt(delivery.subscription.secretEncrypted);
      const signature = createHmac('sha256', secret)
        .update(`${delivery.event.id}.${timestamp}.${body}`)
        .digest('base64url');
      const statusCode = await postSafeWebhook(delivery.subscription.url, body, {
        'content-type': 'application/json',
        'user-agent': 'HotelQR-Webhooks/1.0',
        'webhook-id': delivery.event.id,
        'webhook-timestamp': timestamp,
        'webhook-signature': `v1=${signature}`,
      });
      if (statusCode < 200 || statusCode >= 300)
        throw Object.assign(new Error(`Subscriber returned HTTP ${statusCode}`), { statusCode });
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: {
          status: 'delivered',
          attempts: attempt,
          lastStatusCode: statusCode,
          lastError: null,
          deliveredAt: new Date(),
          nextAttemptAt: null,
        },
      });
    } catch (error) {
      const terminal = attempt >= maxAttempts;
      const delay = Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 3_600_000);
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: {
          status: terminal ? 'dead_letter' : 'pending',
          attempts: attempt,
          lastStatusCode:
            typeof (error as any)?.statusCode === 'number' ? (error as any).statusCode : null,
          lastError: String((error as Error)?.message ?? error).slice(0, 500),
          nextAttemptAt: terminal ? null : new Date(Date.now() + delay),
        },
      });
      throw error;
    }
  }

  private async validateUrl(url: string) {
    try {
      await assertSafeWebhookUrl(url);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  private async requireSubscription(propertyId: string, id: string) {
    const row = await this.prisma.webhookSubscription.findFirst({ where: { id, propertyId } });
    if (!row) throw new NotFoundException('Webhook subscription not found');
    return row;
  }

  private publicView<T extends { secretEncrypted: string }>(row: T) {
    const { secretEncrypted: _secret, ...publicRow } = row;
    return publicRow;
  }

  private log(
    actor: StaffUserData,
    propertyId: string,
    action: string,
    targetId: string,
    before?: unknown,
    after?: unknown,
  ) {
    return this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action,
      targetType: 'webhook_subscription',
      targetId,
      before: before as Prisma.InputJsonValue | undefined,
      after: after as Prisma.InputJsonValue | undefined,
    });
  }
}
