import { randomUUID, createHmac } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import {
  REPORT_PACKS,
  REPORT_FREQUENCIES,
  ReportGenerateSchema,
  ReportScheduleSchema,
  ReportEmailSchema,
} from '@hotelqr/contracts';
import { ReportsService } from './reports.service.js';
import { ReportPermissions } from './report-permissions.js';
import { ReportCrypto, ReportStorage, type ReportObjectStore } from './report-storage.js';
import { ReportMail } from './report-mail.js';
import { ReportRenderer } from './report-renderer.js';
import { collectAggregateReport } from './report-aggregate.js';
import { ReportJobs } from './report-jobs.js';
import { NotificationPolicyService } from '../notification/notification-policy.service.js';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { AuditService } from '../audit/audit.service.js';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import type { Queue } from 'bullmq';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const db = new PrismaClient(),
  tenant = new TenantPrismaClient();
const config = new ConfigService({
  nodeEnv: 'test',
  privacy: { encryptionKey: Buffer.alloc(32, 8).toString('base64') },
  superAdmin: { publicOrigin: 'https://admin.example.test' },
  staff: { publicOrigin: 'https://staff.example.test' },
});
const crypto = new ReportCrypto(config),
  objects = new Map<string, Buffer>();
let failDelete = false,
  failPut = false;
const store: ReportObjectStore = {
  configured: () => true,
  put: async (k, v) => {
    if (failPut) throw Error('storage unavailable');
    objects.set(k, v);
  },
  get: async (k) => {
    if (!objects.has(k)) throw Error('missing');
    return objects.get(k)!;
  },
  remove: async (k) => {
    if (failDelete) throw Error('delete unavailable');
    objects.delete(k);
  },
};
const storage = new ReportStorage(config, crypto, store),
  mail = new ReportMail(db, crypto),
  audit = new AuditService(db),
  permissions = new ReportPermissions(db),
  service = new ReportsService(db, permissions, storage, crypto, mail, audit, config);
const published: Array<{ queue: string; data: { id: string } }> = [];
const queue = (name: string) =>
  ({
    add: vi.fn(async (_: string, data: { id: string }) => {
      published.push({ queue: name, data });
    }),
    upsertJobScheduler: vi.fn(),
  }) as unknown as Queue;
const jobs = new ReportJobs(
  service,
  new ReportRenderer(),
  queue('tick'),
  queue('generation'),
  queue('delivery'),
  new NotificationPolicyService(db, audit, permissions),
  new NotificationLedgerService(db, new PhoneEncryptionService(config), audit),
);
let propertyId: string,
  foreignId: string,
  outletId: string,
  _otherOutletId: string,
  owner: StaffUserData,
  manager: StaffUserData,
  recipientId: string;
const input = (extra: Record<string, unknown> = {}) =>
  ReportGenerateSchema.parse({
    propertyId,
    title: 'Acceptance report',
    pack: 'finance',
    from: '2026-10-01',
    to: '2026-10-31',
    timeZone: 'Africa/Lagos',
    ...extra,
  });
const send = vi.spyOn(mail, 'send').mockImplementation(async () => `test-${randomUUID()}`);
describe.sequential('production reporting lifecycle in an isolated database', () => {
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL ?? '').pathname.endsWith('_test'))
      throw Error('An isolated _test database is required');
    propertyId = (await db.property.create({ data: { name: 'Reporting acceptance hotel' } })).id;
    foreignId = (await db.property.create({ data: { name: 'Foreign reporting hotel' } })).id;
    outletId = (
      await db.outlet.create({
        data: { propertyId, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
      })
    ).id;
    _otherOutletId = (
      await db.outlet.create({ data: { propertyId, nameI18n: { en: 'Bar' }, type: 'bar' } })
    ).id;
    const createUser = async (role: string, outlet?: string) => {
      const user = await db.user.create({
        data: {
          propertyId,
          email: `report-${randomUUID()}@example.test`,
          name: role,
          roleAssignments: { create: { propertyId, role, outletId: outlet } },
        },
      });
      return permissions.actor(user.id);
    };
    owner = await createUser('group_admin');
    manager = await createUser('manager', outletId);
    recipientId = (await service.selfRecipient(owner, propertyId)).id;
    for (const [currency, amount] of [
      ['NGN', 12345],
      ['USD', 777],
    ] as const) {
      const menu = await db.menuItem.create({
        data: {
          propertyId,
          sku: randomUUID(),
          baseNameI18n: { en: 'Test dish' },
          baseDescI18n: { en: '' },
          allergenTags: [],
          dietaryTags: [],
        },
      });
      const listing = await db.outletMenuItem.create({
        data: { outletId, menuItemId: menu.id, priceMinor: amount, currency },
      });
      const order = await db.order.create({
        data: {
          propertyId,
          outletId,
          number: randomUUID(),
          status: 'delivered',
          placedAt: new Date('2026-10-10T10:00Z'),
          deliveredAt: new Date('2026-10-10T10:20Z'),
          subtotalMinor: amount,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: amount,
          currency,
          paymentMethod: 'card',
          notes: 'PRIVATE GUEST NOTE',
          buyerName: 'PRIVATE GUEST NAME',
          items: {
            create: {
              outletMenuItemId: listing.id,
              menuItemSnapshot: { name: 'Test dish', costMinor: 100, costCurrency: currency },
              quantity: 1,
              unitPriceMinor: amount,
              linePriceMinor: amount,
              status: 'delivered',
            },
          },
        },
      });
      await db.payment.create({
        data: {
          orderId: order.id,
          method: 'card',
          provider: 'acceptance',
          amountMinor: amount,
          currency,
          status: 'captured',
          idempotencyKey: randomUUID(),
          capturedAt: new Date('2026-10-10T10:22Z'),
        },
      });
    }
  });
  afterAll(async () => {
    await Promise.all([db.$disconnect(), tenant.$disconnect()]);
  });
  it('creates one durable run per idempotency key and rejects changed requests', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([
      service.create(owner, input(), key),
      service.create(owner, input(), key),
    ]);
    expect(a.id).toBe(b.id);
    await expect(service.create(owner, input({ retentionDays: 91 }), key)).rejects.toMatchObject({
      status: 409,
    });
    expect(a).not.toHaveProperty('requestHash');
    expect(a).not.toHaveProperty('cleanupKeys');
    await jobs.generate(a.id);
    const run = await service.get(owner, a.id);
    expect(run.status).toBe('ready');
    expect(run.preview).toMatchObject({ currencies: expect.arrayContaining(['NGN', 'USD']) });
    const json = JSON.stringify(run);
    expect(json).not.toContain('PRIVATE GUEST');
    expect(json).not.toContain('objectKey');
    for (const format of ['pdf', 'xlsx', 'csv'] as const) {
      const file = await service.download(owner, a.id, format);
      expect(file.body.length).toBeGreaterThan(100);
    }
    const deliveries = await db.reportDelivery.findMany({ where: { runId: a.id } });
    await Promise.all(deliveries.map((d) => jobs.deliver(d.id)));
    expect(await db.reportNotification.count({ where: { runId: a.id } })).toBe(1);
    await jobs.deliver(deliveries[0].id);
    expect(await db.reportNotification.count({ where: { runId: a.id } })).toBe(1);
    expect((await service.inbox(owner)).unread).toBeGreaterThan(0);
    await service.markRead(owner);
    expect((await service.inbox(owner)).unread).toBe(0);
  });
  it('generates all seven report packs using property data and preserves exact currency totals', async () => {
    for (const pack of REPORT_PACKS) {
      const run = await service.create(
        owner,
        input({ pack: pack.id, formats: ['json'] }),
        randomUUID(),
      );
      expect(await jobs.generate(run.id)).toEqual({ ready: true });
      const file = await service.download(owner, run.id, 'json');
      const snapshot = JSON.parse(file.body.toString());
      expect(snapshot.pack).toBe(pack.id);
      if (pack.id === 'finance') {
        expect(snapshot.summary).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ currency: 'NGN', value: '12345' }),
            expect.objectContaining({ currency: 'USD', value: '777' }),
          ]),
        );
      }
      expect(file.body.toString()).not.toContain('PRIVATE GUEST');
    }
  });
  it('aggregates high-volume periods without mixing currencies or sampling transactions', async () => {
    for (const pack of [
      'management',
      'operations',
      'finance',
      'payments',
      'products',
      'reliability',
      'access',
    ] as const) {
      const snapshot = await db.$transaction((tx) =>
        collectAggregateReport(
          tx,
          {
            propertyId,
            outletIds: [],
            pack,
            title: 'Annual aggregate acceptance',
            localFrom: '2026-01-01',
            localTo: '2026-12-31',
            timeZone: 'Africa/Lagos',
            revision: 1,
          },
          new Date('2027-01-10T08:00Z'),
        ),
      );
      expect(snapshot.definitions[0]).toContain('every matching transaction');
      if (pack === 'finance')
        expect(snapshot.summary).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ currency: 'NGN', value: '12345' }),
            expect.objectContaining({ currency: 'USD', value: '777' }),
          ]),
        );
    }
  });
  it('publishes immutable corrected revisions and cancels queued generation safely', async () => {
    const original = await service.create(
      owner,
      input({ pack: 'operations', formats: ['json'] }),
      randomUUID(),
    );
    await jobs.generate(original.id);
    const before = await service.download(owner, original.id, 'json');
    const key = randomUUID();
    const corrected = await service.regenerate(
      owner,
      original.id,
      'Late operational postings',
      key,
    );
    expect(
      (await service.regenerate(owner, original.id, 'Late operational postings', key)).id,
    ).toBe(corrected.id);
    await expect(
      service.regenerate(owner, original.id, 'Another correction request', randomUUID()),
    ).rejects.toMatchObject({ status: 409 });
    await jobs.generate(corrected.id);
    expect(await service.get(owner, corrected.id)).toMatchObject({
      revision: 2,
      supersedesId: original.id,
      quality: 'corrected',
    });
    expect((await service.download(owner, original.id, 'json')).body.equals(before.body)).toBe(
      true,
    );
    await expect(service.cancel(owner, corrected.id)).rejects.toMatchObject({ status: 409 });
    const waiting = await service.create(
      owner,
      input({ pack: 'operations', formats: ['csv'] }),
      randomUUID(),
    );
    await service.cancel(owner, waiting.id);
    expect(await jobs.generate(waiting.id)).toMatchObject({ skipped: true });
    expect((await service.get(owner, waiting.id)).status).toBe('cancelled');
  });
  it('enforces explicit staff grants, outlet limits, revocation and cross-property isolation', async () => {
    await service.saveRecipient(owner, propertyId, {
      userId: manager.id,
      packs: ['operations'],
      outletIds: [outletId],
      inAppEnabled: true,
      emailEnabled: false,
    });
    const run = await service.create(
      owner,
      input({ pack: 'operations', outletIds: [outletId], formats: ['csv'] }),
      randomUUID(),
    );
    await jobs.generate(run.id);
    await expect(service.get(manager, run.id)).resolves.toMatchObject({ id: run.id });
    const wide = await service.create(owner, input({ pack: 'operations' }), randomUUID());
    await expect(service.get(manager, wide.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.create(manager, input(), randomUUID())).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.create(owner, input({ propertyId: foreignId }), randomUUID()),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.saveRecipient(owner, propertyId, {
        userId: manager.id,
        packs: ['finance'],
        outletIds: [outletId],
        emailEnabled: false,
        inAppEnabled: true,
      }),
    ).rejects.toMatchObject({ status: 403 });
    const grant = await db.reportRecipient.findUniqueOrThrow({
      where: { propertyId_userId: { propertyId, userId: manager.id } },
    });
    await service.revokeRecipient(owner, grant.id);
    await expect(service.download(manager, run.id, 'csv')).rejects.toMatchObject({ status: 403 });
  });
  it('supports six schedules, previews three deliveries and deduplicates dispatcher replay', async () => {
    for (const frequency of REPORT_FREQUENCIES) {
      const value = ReportScheduleSchema.parse({
        ...ReportGenerateSchema.omit({ from: true, to: true })
          .strip()
          .parse(input({ formats: ['csv'] })),
        frequency: frequency.id,
        localTime: frequency.time,
        deliveryDay: frequency.day,
        status: 'active',
      });
      const schedule = await service.saveSchedule(owner, value);
      expect((await service.previewSchedule(owner, value)).occurrences).toHaveLength(3);
      await db.reportSchedule.update({
        where: { id: schedule.id },
        data: { nextRunAt: new Date('2026-01-01T00:00Z') },
      });
    }
    await jobs.dispatch(new Date('2026-11-15T12:00Z'));
    const count = await db.reportRun.count({ where: { propertyId, scheduleId: { not: null } } });
    expect(count).toBeGreaterThan(6);
    await jobs.dispatch(new Date('2026-11-15T12:00Z'));
    expect(await db.reportRun.count({ where: { propertyId, scheduleId: { not: null } } })).toBe(
      count,
    );
    const schedule = await db.reportSchedule.findFirstOrThrow({ where: { propertyId } });
    await service.pauseSchedule(owner, schedule.id, schedule.revision);
    await expect(
      service.pauseSchedule(owner, schedule.id, schedule.revision),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('requires received email verification, binds codes to the actual address and suppresses bounced recipients', async () => {
    await service.saveEmailChannel(owner, propertyId, {
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      fromName: 'Hotel reports',
      fromEmail: 'reports@example.test',
      username: 'test',
      password: 'acceptance-secret',
      enabled: false,
      revision: 0,
    });
    expect(await service.emailChannel(owner, propertyId)).not.toHaveProperty('passwordEnc');
    await service.testEmail(owner, propertyId);
    let text = send.mock.calls.at(-1)![3];
    await service.confirmEmail(owner, propertyId, text.match(/\b\d{8}\b/)![0]);
    await service.saveEmailChannel(owner, propertyId, {
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      fromName: 'Hotel reports',
      fromEmail: 'reports@example.test',
      username: 'test',
      enabled: true,
      revision: 0,
    });
    await service.verifyRecipientSend(owner, recipientId);
    text = send.mock.calls.at(-1)![3];
    const code = text.match(/\b\d{8}\b/)![0];
    await expect(
      service.verifyRecipient({ ...owner, email: 'different@example.test' }, recipientId, code),
    ).rejects.toMatchObject({ status: 400 });
    await service.verifyRecipient(owner, recipientId, code);
    await service.preferences(owner, recipientId, { emailEnabled: true, inAppEnabled: true });
    const run = await service.create(
      owner,
      input({ channels: ['email', 'in_app'], formats: ['csv'] }),
      randomUUID(),
    );
    await jobs.generate(run.id);
    const delivery = await db.reportDelivery.findFirstOrThrow({
      where: { runId: run.id, channel: 'email' },
    });
    await jobs.deliver(delivery.id);
    expect((await db.reportDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe(
      'accepted',
    );
    expect(send.mock.calls.at(-1)![3]).not.toContain('12345');
    const webhook = await service.webhookSecret(owner, propertyId);
    const event = {
      timestamp: Math.floor(Date.now() / 1000),
      eventId: randomUUID(),
      deliveryId: delivery.id,
      event: 'bounced' as const,
    };
    const signature = createHmac('sha256', webhook.secret)
      .update(JSON.stringify([event.timestamp, event.eventId, event.deliveryId, event.event]))
      .digest('hex');
    await service.webhook(propertyId, event, signature);
    await service.webhook(propertyId, event, signature);
    expect(
      (await db.reportRecipient.findUniqueOrThrow({ where: { id: recipientId } })).suppressedReason,
    ).toBe('bounced');
    await expect(service.retryDelivery(owner, delivery.id, false)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('does not automatically resend SMTP messages with an ambiguous acknowledgement', async () => {
    await db.reportRecipient.update({
      where: { id: recipientId },
      data: { suppressedReason: null, emailVerifiedAt: new Date() },
    });
    const run = await service.create(
      owner,
      input({ channels: ['email'], formats: ['csv'] }),
      randomUUID(),
    );
    await jobs.generate(run.id);
    const delivery = await db.reportDelivery.findFirstOrThrow({
      where: { runId: run.id, channel: 'email' },
    });
    send.mockRejectedValueOnce(
      Object.assign(new Error('disconnected after DATA'), { code: 'ECONNRESET', command: 'DATA' }),
    );
    await jobs.deliver(delivery.id);
    expect((await db.reportDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe(
      'unknown',
    );
    await expect(service.retryDelivery(owner, delivery.id, false)).rejects.toMatchObject({
      status: 409,
    });
    await service.retryDelivery(owner, delivery.id, true);
    await jobs.deliver(delivery.id);
    expect((await db.reportDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe(
      'accepted',
    );
  });
  it('retries failed generation without publishing partial artifacts and retries retention deletion', async () => {
    const run = await service.create(owner, input({ formats: ['csv'] }), randomUUID());
    failPut = true;
    expect(await jobs.generate(run.id)).toEqual({ failed: true });
    expect(await db.reportArtifact.count({ where: { runId: run.id } })).toBe(0);
    failPut = false;
    await db.reportRun.update({ where: { id: run.id }, data: { nextAttemptAt: new Date(0) } });
    expect(await jobs.generate(run.id)).toEqual({ ready: true });
    await service.setHold(owner, run.id, true, 'Audit retention check');
    await db.reportRun.update({ where: { id: run.id }, data: { expiresAt: new Date(0) } });
    await jobs.expire();
    expect((await db.reportRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('ready');
    await service.setHold(owner, run.id, false, 'Release audit hold');
    failDelete = true;
    await jobs.expire();
    expect((await db.reportRun.findUniqueOrThrow({ where: { id: run.id } })).cleanedAt).toBeNull();
    failDelete = false;
    await jobs.expire();
    const expired = await db.reportRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(expired.status).toBe('expired');
    expect(expired.cleanedAt).not.toBeNull();
    await expect(service.download(owner, run.id, 'csv')).rejects.toMatchObject({ status: 409 });
  });
  it('switches between native email providers, redacts keys and verifies each provider’s events', async () => {
    const resendSecret = 'whsec_' + Buffer.alloc(32, 3).toString('base64'),
      brevoSecret = 'b'.repeat(64);
    const profile = { fromName: 'Hotel reports', fromEmail: 'reports@example.test' };
    let current = await service.emailChannel(owner, propertyId);
    await service.saveEmailChannel(
      owner,
      propertyId,
      ReportEmailSchema.parse({
        ...profile,
        provider: 'resend',
        apiKey: 'resend-test-api-key',
        nativeWebhookSecret: resendSecret,
        enabled: false,
        revision: current.revision,
      }),
    );
    current = await service.emailChannel(owner, propertyId);
    expect(current).toMatchObject({
      provider: 'resend',
      apiKeyConfigured: true,
      nativeWebhookConfigured: true,
    });
    expect(current).not.toHaveProperty('apiKeysEnc');
    expect(current).not.toHaveProperty('nativeWebhookSecretsEnc');
    const stored = await db.reportEmailChannel.findUniqueOrThrow({ where: { propertyId } });
    expect(JSON.stringify(stored.apiKeysEnc)).not.toContain('resend-test-api-key');
    expect(JSON.stringify(stored.nativeWebhookSecretsEnc)).not.toContain(resendSecret);
    const enable = async (provider: 'resend' | 'brevo') => {
      await db.reportEmailChannel.update({
        where: { propertyId },
        data: { verificationSentAt: null },
      });
      await service.testEmail(owner, propertyId);
      const text = send.mock.calls.at(-1)![3];
      await service.confirmEmail(owner, propertyId, text.match(/\b\d{8}\b/)![0]);
      const saved = await service.emailChannel(owner, propertyId);
      await service.saveEmailChannel(
        owner,
        propertyId,
        ReportEmailSchema.parse({ ...profile, provider, enabled: true, revision: saved.revision }),
      );
      await db.reportRecipient.update({
        where: { id: recipientId },
        data: {
          verifiedEmail: owner.email,
          emailVerifiedAt: new Date(),
          suppressedReason: null,
          emailEnabled: true,
        },
      });
    };
    await enable('resend');
    const run = await service.create(
      owner,
      input({ channels: ['email'], formats: ['csv'] }),
      randomUUID(),
    );
    await jobs.generate(run.id);
    const resend = await db.reportDelivery.findFirstOrThrow({
      where: { runId: run.id, channel: 'email' },
    });
    await jobs.deliver(resend.id);
    const accepted = await db.reportDelivery.findUniqueOrThrow({ where: { id: resend.id } });
    expect(accepted).toMatchObject({
      provider: 'resend',
      status: 'accepted',
      providerMessageId: expect.any(String),
    });
    expect(accepted.notificationPayloadEnc).toBeTruthy();
    expect(accepted.notificationTemplateRevision).toBe(0);
    expect(await db.notificationAttempt.count({ where: { reportDeliveryId: accepted.id } })).toBe(
      1,
    );
    const event = (type: string) => {
      const body = Buffer.from(
        JSON.stringify({
          type,
          data: {
            email_id: accepted.providerMessageId,
            to: [owner.email],
            tags: { hotelqr_delivery_id: resend.id },
          },
        }),
      );
      const id = randomUUID(),
        stamp = String(Math.floor(Date.now() / 1000)),
        signature = createHmac('sha256', Buffer.alloc(32, 3))
          .update(`${id}.${stamp}.`)
          .update(body)
          .digest('base64');
      return {
        body,
        headers: { 'svix-id': id, 'svix-timestamp': stamp, 'svix-signature': 'v1,' + signature },
      };
    };
    const delivered = event('email.delivered');
    await expect(
      service.providerEvent(propertyId, 'resend', delivered.body, {
        ...delivered.headers,
        'svix-signature': 'v1,invalid',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await service.providerEvent(propertyId, 'resend', delivered.body, delivered.headers);
    await service.providerEvent(propertyId, 'resend', delivered.body, delivered.headers);
    expect((await db.reportDelivery.findUniqueOrThrow({ where: { id: resend.id } })).status).toBe(
      'delivered',
    );
    current = await service.emailChannel(owner, propertyId);
    await service.saveEmailChannel(
      owner,
      propertyId,
      ReportEmailSchema.parse({
        ...profile,
        provider: 'brevo',
        apiKey: 'brevo-test-api-key',
        nativeWebhookSecret: brevoSecret,
        enabled: false,
        revision: current.revision,
      }),
    );
    expect((await service.emailChannel(owner, propertyId)).configuredApiProviders).toEqual(
      expect.arrayContaining(['resend', 'brevo']),
    );
    const bounced = event('email.bounced');
    await service.providerEvent(propertyId, 'resend', bounced.body, bounced.headers);
    expect(
      (await db.reportRecipient.findUniqueOrThrow({ where: { id: recipientId } })).suppressedReason,
    ).toBe('bounced');
    await enable('brevo');
    const second = await service.create(
      owner,
      input({ channels: ['email'], formats: ['csv'] }),
      randomUUID(),
    );
    await jobs.generate(second.id);
    const brevo = await db.reportDelivery.findFirstOrThrow({
      where: { runId: second.id, channel: 'email' },
    });
    await jobs.deliver(brevo.id);
    const sent = await db.reportDelivery.findUniqueOrThrow({ where: { id: brevo.id } });
    const body = Buffer.from(
      JSON.stringify({
        event: 'delivered',
        'message-id': sent.providerMessageId,
        email: owner.email,
        ts_event: Math.floor(Date.now() / 1000),
        id: 1,
        tags: [`hotelqr_delivery_id:${brevo.id}`],
      }),
    );
    await expect(
      service.providerEvent(propertyId, 'brevo', body, { authorization: 'Bearer wrong' }),
    ).rejects.toMatchObject({ status: 403 });
    await service.providerEvent(propertyId, 'brevo', body, {
      authorization: `Bearer ${brevoSecret}`,
    });
    expect((await db.reportDelivery.findUniqueOrThrow({ where: { id: brevo.id } })).status).toBe(
      'delivered',
    );
  });
  it('tenant middleware bounds all report models', async () => {
    await runWithTenantScope([foreignId], async () => {
      expect(await tenant.reportRun.findMany({ where: { propertyId } })).toEqual([]);
      expect(await tenant.reportRecipient.findMany({ where: { propertyId } })).toEqual([]);
      expect(await tenant.reportEmailChannel.findMany({ where: { propertyId } })).toEqual([]);
    });
  });
});
