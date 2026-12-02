import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { NotificationPolicyService } from './notification-policy.service.js';
import { NotificationLedgerService } from './notification-ledger.service.js';
import { NotificationEngine } from './notification-engine.service.js';
import { NotificationScheduler } from './notification-scheduler.js';
import { enqueueOrderNotification } from './notification-outbox.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import { tokenHash } from '../reports/report-mail.js';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const db = new PrismaClient(),
  tenant = new TenantPrismaClient();
const vault = new PhoneEncryptionService(new ConfigService({ nodeEnv: 'test' }));
const audit = new AuditService(db),
  permissions = new ReportPermissions(db);
const policy = new NotificationPolicyService(db, audit, permissions),
  ledger = new NotificationLedgerService(db, vault, audit);
const sms = {
  sendDetailedForOutlet: vi.fn(async () => ({
    status: 'accepted',
    provider: 'termii',
    providerMessageId: 'sms-id',
  })),
};
const push = {
  sendPushSubscription: vi.fn(async () => ({ status: 'accepted', provider: 'web_push' })),
};
const mail = { send: vi.fn(async (..._args: any[]) => 'email-id') };
const engine = new NotificationEngine(db, policy, ledger, push as any, sms as any, mail as any);
let propertyId: string,
  foreignId: string,
  outletId: string,
  guestId: string,
  owner: StaffUserData,
  recipientId: string;
const future = () => new Date(Date.now() + 3600000);
async function order(status = 'ready', guest = true) {
  return db.order.create({
    data: {
      propertyId,
      outletId,
      guestSessionId: guest ? guestId : null,
      number: randomUUID(),
      status: status as any,
      subtotalMinor: 100,
      taxMinor: 0,
      serviceChargeMinor: 0,
      totalMinor: 100,
      currency: 'NGN',
      paymentMethod: 'card',
    },
  });
}
async function materialized(status = 'ready', guest = true) {
  const o = await order(status, guest);
  await enqueueOrderNotification(db as any, o);
  const e = await db.notificationEvent.findFirstOrThrow({ where: { orderId: o.id } });
  await engine.materialize(e.id);
  return { o, e, rows: await db.notificationDelivery.findMany({ where: { eventId: e.id } }) };
}
async function rule(event = 'order.ready', channels = ['sms', 'push'], ids: string[] = []) {
  const old = await policy.rule(propertyId, event as any);
  return policy.saveRule(
    propertyId,
    {
      event: event as any,
      enabled: true,
      channels: channels as any,
      emailRecipientIds: ids,
      revision: old.revision,
    },
    owner,
  );
}
describe.sequential('notification centre persistence, permissions and delivery safety', () => {
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL ?? '').pathname.endsWith('_test'))
      throw Error('Isolated test database required');
    propertyId = (await db.property.create({ data: { name: 'Notification acceptance' } })).id;
    foreignId = (await db.property.create({ data: { name: 'Other property' } })).id;
    outletId = (
      await db.outlet.create({
        data: { propertyId, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
      })
    ).id;
    guestId = (
      await db.guestSession.create({
        data: {
          outletId,
          qrToken: 'test',
          signedTokenHash: randomUUID(),
          notifyPhoneEnc: vault.encrypt('+2348012345678'),
        },
      })
    ).id;
    await db.consentRecord.create({
      data: { guestSessionId: guestId, scope: 'sms', version: 'v1', granted: true },
    });
    const user = await db.user.create({
      data: {
        propertyId,
        name: 'Owner',
        email: randomUUID() + '@example.test',
        roleAssignments: { create: { propertyId, role: 'group_admin' } },
      },
    });
    owner = await permissions.actor(user.id);
    recipientId = (
      await db.reportRecipient.create({
        data: {
          propertyId,
          userId: user.id,
          createdBy: user.id,
          packs: ['operations'],
          emailEnabled: true,
          verifiedEmail: user.email,
          emailVerifiedAt: new Date(),
        },
      })
    ).id;
    await db.reportEmailChannel.create({
      data: {
        propertyId,
        provider: 'smtp',
        enabled: true,
        fromName: 'Hotel',
        fromEmail: 'sender@example.test',
        host: 'smtp.example.test',
        port: 587,
        secure: false,
        username: 'user',
        passwordEnc: 'unused',
        revision: 1,
        testedRevision: 1,
        testedAt: new Date(),
      },
    });
  });
  afterAll(async () => {
    await Promise.all([db.$disconnect(), tenant.$disconnect()]);
  });
  it('owner authorization and tenant model guards deny foreign properties', async () => {
    await policy.authorize(propertyId, owner);
    await expect(policy.authorize(foreignId, owner)).rejects.toMatchObject({ status: 404 });
    const scoped = new NotificationPolicyService(tenant, audit, permissions);
    await runWithTenantScope([propertyId], async () => {
      expect((await scoped.templates(foreignId)).every((t) => !t.custom)).toBe(true);
      expect(
        await tenant.notificationDelivery.findMany({ where: { propertyId: foreignId } }),
      ).toEqual([]);
    });
  });
  it('template updates use optimistic versions and reset keeps a monotonic revision', async () => {
    const input = {
      event: 'order.ready' as const,
      channel: 'sms' as const,
      locale: 'en' as const,
      subject: '',
      body: 'Ready: {{order_number}}',
      revision: 0,
    };
    const results = await Promise.allSettled([
      policy.saveTemplate(propertyId, input, owner),
      policy.saveTemplate(propertyId, input, owner),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await policy.template(propertyId, input.event, input.channel, input.locale);
    expect(row.revision).toBe(1);
    const reset = await policy.saveTemplate(propertyId, { ...input, revision: 1 }, owner, true);
    expect(reset).toMatchObject({ revision: 2, custom: false });
    expect(reset.body).not.toEqual(input.body);
    expect(
      await db.auditLog.count({
        where: { propertyId, action: { startsWith: 'notification_template.' } },
      }),
    ).toBe(2);
  });
  it('rules reject foreign or no-longer-verified staff recipients', async () => {
    await expect(rule('order.ready', ['email'], [randomUUID()])).rejects.toMatchObject({
      status: 400,
    });
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { verifiedEmail: 'old@example.test' },
    });
    expect(await policy.recipients(propertyId)).toHaveLength(0);
    await expect(rule('order.ready', ['email'], [recipientId])).rejects.toMatchObject({
      status: 400,
    });
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { verifiedEmail: owner.email },
    });
  });
  it('outbox rolls back with its order transaction and deduplicates repeated transitions', async () => {
    const o = await order();
    await expect(
      db.$transaction(async (tx) => {
        await enqueueOrderNotification(tx, o);
        throw Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await db.notificationEvent.count({ where: { orderId: o.id } })).toBe(0);
    await Promise.all([
      enqueueOrderNotification(db as any, o),
      enqueueOrderNotification(db as any, o),
    ]);
    expect(await db.notificationEvent.count({ where: { orderId: o.id } })).toBe(1);
    await enqueueOrderNotification(db as any, { ...o, isSynthetic: true }, 'synthetic');
    expect(await db.notificationEvent.count({ where: { sourceKey: 'synthetic' } })).toBe(0);
  });
  it('materializes each browser separately and concurrent workers do not duplicate messages', async () => {
    for (let i = 0; i < 2; i++)
      await db.pushSubscription.create({
        data: {
          guestSessionId: guestId,
          endpoint: 'https://push.example.test/' + randomUUID(),
          p256dh: 'test',
          auth: 'test',
        },
      });
    const { e, rows } = await materialized();
    await Promise.all([engine.materialize(e.id), engine.materialize(e.id)]);
    expect(rows.filter((r) => r.channel === 'push')).toHaveLength(2);
    expect(await db.notificationDelivery.count({ where: { eventId: e.id } })).toBe(3);
  });
  it('queues immutable encrypted template content even after a new template is published', async () => {
    const { rows } = await materialized();
    const row = rows.find((r) => r.channel === 'sms')!;
    const before = ledger.open(propertyId, row.id, row.payloadEnc!);
    const t = await policy.template(propertyId, 'order.ready', 'sms', 'en');
    await policy.saveTemplate(propertyId, { ...t, body: 'Changed {{order_number}}' }, owner);
    expect(ledger.open(propertyId, row.id, row.payloadEnc!).body).toBe(before.body);
    expect(row.payloadEnc).not.toContain(before.body);
    expect(() => ledger.open(foreignId, row.id, row.payloadEnc!)).toThrow('binding');
  });
  it('rechecks withdrawn SMS consent and never sends or reveals the phone', async () => {
    const { rows } = await materialized();
    const row = rows.find((r) => r.channel === 'sms')!;
    await db.consentRecord.create({
      data: { guestSessionId: guestId, scope: 'sms', version: 'v1', granted: false },
    });
    sms.sendDetailedForOutlet.mockClear();
    await engine.deliver(row.id);
    expect(sms.sendDetailedForOutlet).not.toHaveBeenCalled();
    expect(
      (await db.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status,
    ).toBe('skipped');
    await db.consentRecord.create({
      data: { guestSessionId: guestId, scope: 'sms', version: 'v1', granted: true },
    });
  });
  it('concurrent delivery claims make only one provider request and record one attempt', async () => {
    const { rows } = await materialized();
    const row = rows.find((r) => r.channel === 'sms')!;
    sms.sendDetailedForOutlet.mockClear();
    await Promise.all([engine.deliver(row.id), engine.deliver(row.id)]);
    expect(sms.sendDetailedForOutlet).toHaveBeenCalledTimes(1);
    expect(await db.notificationAttempt.count({ where: { deliveryId: row.id } })).toBe(1);
    expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({
      status: 'accepted',
      recipientLabel: '••••5678',
    });
  });
  it('superseded orders and removed push subscriptions are skipped at send time', async () => {
    const { rows, o } = await materialized();
    await db.order.update({ where: { id: o.id }, data: { status: 'cancelled' } });
    await engine.deliver(rows[0].id);
    expect(await db.notificationDelivery.findUnique({ where: { id: rows[0].id } })).toMatchObject({
      status: 'skipped',
    });
    const second = await materialized();
    const p = second.rows.find((r) => r.channel === 'push')!;
    await db.pushSubscription.delete({ where: { id: p.subscriptionId! } });
    push.sendPushSubscription.mockClear();
    await engine.deliver(p.id);
    expect(push.sendPushSubscription).not.toHaveBeenCalled();
  });
  it('routes operational email only to selected staff, including staff-created orders', async () => {
    await rule('order.ready', ['email'], [recipientId]);
    const { rows } = await materialized('ready', false);
    expect(rows).toHaveLength(1);
    mail.send.mockClear();
    await engine.deliver(rows[0].id);
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][1]).toBe(owner.email);
    expect(await db.notificationDelivery.findUnique({ where: { id: rows[0].id } })).toMatchObject({
      status: 'accepted',
      recipientKind: 'staff',
      recipientAddressHash: tokenHash(owner.email),
    });
  });
  it('revoked staff permission prevents an already queued email', async () => {
    const { rows } = await materialized();
    await db.user.update({ where: { id: owner.id }, data: { status: 'inactive' } });
    mail.send.mockClear();
    await engine.deliver(rows[0].id);
    expect(mail.send).not.toHaveBeenCalled();
    expect(await db.notificationDelivery.findUnique({ where: { id: rows[0].id } })).toMatchObject({
      status: 'skipped',
    });
    await db.user.update({ where: { id: owner.id }, data: { status: 'active' } });
  });
  it('signed email receipts are idempotent and suppress the current bounced address', async () => {
    const { rows } = await materialized();
    await engine.deliver(rows[0].id);
    const receipt = randomUUID();
    await ledger.emailEvent(
      propertyId,
      receipt,
      rows[0].id,
      'smtp',
      ['email-id'],
      'bounced',
      tokenHash(owner.email),
    );
    await ledger.emailEvent(
      propertyId,
      receipt,
      rows[0].id,
      'smtp',
      ['email-id'],
      'bounced',
      tokenHash(owner.email),
    );
    expect(await db.reportWebhookReceipt.count({ where: { eventId: receipt } })).toBe(1);
    expect(await db.reportRecipient.findUnique({ where: { id: recipientId } })).toMatchObject({
      suppressedReason: 'bounced',
      emailVerifiedAt: null,
    });
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { suppressedReason: null, emailVerifiedAt: new Date() },
    });
  });
  it('late bounces from a former address never suppress a newly verified address', async () => {
    const { rows } = await materialized();
    await engine.deliver(rows[0].id);
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { verifiedEmail: 'new@example.test' },
    });
    await ledger.emailEvent(propertyId, randomUUID(), rows[0].id, 'smtp', ['email-id'], 'bounced');
    expect(await db.reportRecipient.findUnique({ where: { id: recipientId } })).toMatchObject({
      suppressedReason: null,
    });
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { verifiedEmail: owner.email },
    });
  });
  it('uncertain sends are not automatically retried and manual retries require acknowledgement', async () => {
    await rule('order.ready', ['sms']);
    const { rows } = await materialized();
    const row = rows[0];
    sms.sendDetailedForOutlet.mockResolvedValueOnce({
      status: 'unknown',
      provider: 'termii',
      providerMessageId: 'uncertain',
    });
    await engine.deliver(row.id);
    await expect(ledger.retry(propertyId, row.id, owner, false)).rejects.toMatchObject({
      status: 409,
    });
    await engine.deliver(row.id);
    expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({
      attempts: 1,
      status: 'unknown',
    });
    await ledger.retry(propertyId, row.id, owner, true);
    expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({
      status: 'queued',
    });
  });
  it('provider rate limits retry with a strict bound', async () => {
    const { rows } = await materialized();
    const row = rows[0];
    for (let i = 0; i < 3; i++) {
      sms.sendDetailedForOutlet.mockResolvedValueOnce({
        status: 'queued',
        provider: 'termii',
        providerMessageId: '',
      });
      await db.notificationDelivery.update({
        where: { id: row.id },
        data: { nextAttemptAt: new Date(0) },
      });
      await engine.deliver(row.id);
    }
    expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({
      status: 'failed',
      attempts: 3,
    });
  });
  it('history merges report email and operational messages with stable keyset pagination and masking', async () => {
    const run = await db.reportRun.create({
      data: {
        propertyId,
        ownerId: owner.id,
        sourceKey: randomUUID(),
        title: 'Test report',
        pack: 'operations',
        timeZone: 'UTC',
        localFrom: '2026-11-01',
        localTo: '2026-11-02',
        periodStart: new Date('2026-11-01'),
        periodEnd: new Date('2026-11-02'),
        status: 'ready',
        expiresAt: future(),
      },
    });
    const report = await db.reportDelivery.create({
      data: { propertyId, runId: run.id, recipientId, channel: 'email', status: 'accepted' },
    });
    const attempt = await ledger.beginReportAttempt(report);
    await ledger.finishReportAttempt(attempt.id, 'accepted', 'smtp', 'report-message');
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await ledger.history(propertyId, { limit: 3, cursor });
      ids.push(...page.items.map((r) => r.id));
      cursor = page.nextCursor ?? undefined;
      expect(page.items.every((r) => !r.recipient.includes(owner.email))).toBe(true);
    } while (cursor);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('r:' + report.id);
    expect((await ledger.detail(propertyId, 'r:' + report.id)).attempts).toHaveLength(1);
    await expect(ledger.detail(foreignId, 'r:' + report.id)).rejects.toMatchObject({ status: 404 });
    expect(
      (await ledger.history(propertyId, { channel: 'email', event: 'report.ready', limit: 100 }))
        .items,
    ).toHaveLength(1);
    await expect(
      ledger.history(propertyId, { limit: 10, cursor: 'malformed' }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('verification logging retains no security codes and is never manually retryable', async () => {
    const row = await ledger.observeStart(
      propertyId,
      'system.email_verification',
      'email',
      'smtp',
      owner.email,
    );
    await ledger.observeFinish(row.id, propertyId, 'accepted', 'test-id');
    expect(row.payloadEnc).toBeNull();
    expect(row.recipientLabel).not.toContain(owner.email);
    await expect(ledger.retry(propertyId, row.id, owner, true)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('expired leases become uncertain, expired queues cancel, and content retention removes encrypted bodies', async () => {
    const { rows } = await materialized();
    const row = rows[0];
    await db.notificationDelivery.update({
      where: { id: row.id },
      data: { status: 'sending', leaseUntil: new Date(0), contentExpiresAt: new Date(0) },
    });
    const old = await db.notificationDelivery.create({
      data: {
        propertyId,
        dedupKey: randomUUID(),
        event: 'order.ready',
        channel: 'sms',
        recipientKind: 'guest',
        expiresAt: new Date(0),
        contentExpiresAt: future(),
      },
    });
    const queue = { add: vi.fn(), upsertJobScheduler: vi.fn() };
    const scheduler = new NotificationScheduler(queue as any, engine);
    await scheduler.dispatch();
    await scheduler.purge();
    expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({
      status: 'unknown',
      payloadEnc: null,
    });
    expect(await db.notificationDelivery.findUnique({ where: { id: old.id } })).toMatchObject({
      status: 'cancelled',
    });
  });
});
