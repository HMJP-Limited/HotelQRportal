import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service.js';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { BrevoTracking } from './brevo-tracking.js';
import { ReportCrypto, ReportStorage } from './report-storage.js';
import { ReportMail, tokenHash } from './report-mail.js';
import { ReportPermissions } from './report-permissions.js';
import { ReportsService } from './reports.service.js';

const db = new TenantPrismaClient();
const config = new ConfigService({
  nodeEnv: 'test',
  privacy: { encryptionKey: Buffer.alloc(32, 11).toString('base64') },
});
const crypto = new ReportCrypto(config),
  audit = new AuditService(db),
  ledger = new NotificationLedgerService(db, new PhoneEncryptionService(config), audit);
const mail = new ReportMail(db, crypto, ledger);
const reports = new ReportsService(
  db,
  new ReportPermissions(db),
  new ReportStorage(config, crypto),
  crypto,
  mail,
  audit,
  config,
  ledger,
);
const tracking = new BrevoTracking(reports, crypto);
const propertyId = randomUUID(),
  foreign = randomUUID();
const owner = {
  id: randomUUID(),
  propertyId,
  email: randomUUID() + '@example.test',
  name: 'Tester',
  roles: [{ role: 'group_admin', propertyId }],
};
const apiKey = 'test-key-' + randomUUID(),
  login = 'hotel@smtp-brevo.com';
let events: unknown[] = [];
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  expect(init.method).toBe('GET');
  expect(init.redirect).toBe('error');
  expect((init.headers as Record<string, string>)['api-key']).toBe(apiKey);
  if (url === 'https://api.brevo.com/v3/account')
    return Response.json({ relay: { data: { userName: login } } });
  expect(url.startsWith('https://api.brevo.com/v3/smtp/statistics/events?')).toBe(true);
  return Response.json({ events });
});
describe.sequential('Brevo receipts for SMTP', () => {
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL ?? '').pathname.endsWith('_test'))
      throw Error('Use a test database');
    vi.stubGlobal('fetch', fetchMock);
    await db.property.createMany({
      data: [
        { id: propertyId, name: 'Hotel' },
        { id: foreign, name: 'Other' },
      ],
    });
    await db.user.create({
      data: { id: owner.id, propertyId, email: owner.email, name: owner.name },
    });
    await db.reportEmailChannel.create({
      data: {
        propertyId,
        host: 'smtp-relay.brevo.com',
        username: login,
        passwordEnc: 'unchanged',
        fromEmail: 'sender@example.test',
        testedAt: new Date(),
        revision: 2,
        testedRevision: 2,
        enabled: true,
      },
    });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await db.$disconnect();
  });
  it('rejects unauthorized users, different relay logins and insufficient event access before storage', async () => {
    await expect(
      tracking.configure(
        { ...owner, roles: [{ role: 'manager', propertyId }] },
        propertyId,
        0,
        apiKey,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(tracking.view(owner, foreign)).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json({ relay: { data: { userName: 'other' } } }));
    await expect(tracking.configure(owner, propertyId, 0, apiKey)).rejects.toThrow(
      'does not match',
    );
    fetchMock
      .mockResolvedValueOnce(Response.json({ relay: { data: { userName: login } } }))
      .mockResolvedValueOnce(Response.json({ message: apiKey }, { status: 403 }));
    await expect(tracking.configure(owner, propertyId, 0, apiKey)).rejects.toThrow('Brevo denied');
    expect(await tracking.view(owner, propertyId)).toEqual({ configured: false, revision: 0 });
  });
  it('stores only encrypted credentials, preserving verified SMTP settings', async () => {
    const original = await db.reportEmailChannel.findUniqueOrThrow({ where: { propertyId } });
    await runWithTenantScope([propertyId], () => tracking.configure(owner, propertyId, 0, apiKey));
    const state = await tracking.view(owner, propertyId);
    expect(state).toMatchObject({ configured: true, connected: true, revision: 1 });
    expect(
      JSON.stringify([
        state,
        await db.integrationSecret.findMany({ where: { propertyId } }),
        await db.auditLog.findMany({ where: { propertyId } }),
      ]),
    ).not.toContain(apiKey);
    expect(await db.reportEmailChannel.findUnique({ where: { propertyId } })).toEqual(original);
    await expect(tracking.configure(owner, propertyId, 0, apiKey)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('reconciles exact SMTP receipts across all categories once, ignoring unmatched events and foreign hotels', async () => {
    const email = owner.email,
      date = new Date().toISOString();
    const row = async (event: string, id = propertyId) => {
      const item = await ledger.observeStart(id, event, 'email', 'smtp', email);
      const messageId = '<hotelqr-notification-' + item.id + '@example.test>';
      await ledger.observeFinish(item.id, id, 'accepted', messageId);
      return { id: item.id, messageId };
    };
    const reset = await row('staff.password_reset'),
      invite = await row('staff.invitation'),
      order = await row('order.placed'),
      other = await row('staff.invitation', foreign),
      deferred = await row('system.email_verification');
    const verify = await row('system.email_verification');
    const smtpId = randomUUID() + '@example.test';
    await db.notificationDelivery.update({
      where: { id: verify.id },
      data: { providerMessageId: smtpId },
    });
    const recipient = await reports.selfRecipient(owner, propertyId);
    const reportId = randomUUID(),
      messageId = 'hotelqr-report-' + reportId + '@example.test';
    const run = await db.reportRun.create({
      data: {
        propertyId,
        ownerId: owner.id,
        sourceKey: randomUUID(),
        title: 'Daily',
        pack: 'finance',
        timeZone: 'UTC',
        localFrom: '2026-01-01',
        localTo: '2026-01-02',
        periodStart: new Date(),
        periodEnd: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await db.reportDelivery.create({
      data: {
        id: reportId,
        runId: run.id,
        recipientId: recipient.id,
        propertyId,
        channel: 'email',
        provider: 'smtp',
        status: 'accepted',
        recipientAddressHash: tokenHash(email),
        providerMessageId: '<' + messageId + '>',
      },
    });
    events = [
      { email, date, event: 'delivered', messageId: '<' + smtpId + '>' },
      { ...reset, email, date, event: 'delivered' },
      { ...invite, email, date, event: 'hardBounce' },
      { ...order, email, date, event: 'spam' },
      { ...other, email, date, event: 'delivered' },
      { ...deferred, email, date, event: 'deferred' },
      { ...deferred, email: 'other@example.test', date, event: 'delivered' },
      {
        ...deferred,
        messageId: deferred.messageId.replace('example', 'invalid'),
        email,
        date,
        event: 'delivered',
      },
      { messageId, email, date, event: 'delivered' },
    ];
    for (let i = 0; i < 2; i++)
      expect(await runWithTenantScope([propertyId], () => tracking.sync(propertyId))).toMatchObject(
        { error: null },
      );
    for (const [id, status] of [
      [verify.id, 'delivered'],
      [reset.id, 'delivered'],
      [invite.id, 'bounced'],
      [order.id, 'complained'],
      [other.id, 'accepted'],
      [deferred.id, 'accepted'],
    ] as const) {
      expect(
        await db.notificationDelivery.findUnique({ where: { id }, include: { history: true } }),
      ).toMatchObject({ status, history: [{ status }] });
    }
    expect(await db.reportDelivery.findUnique({ where: { id: reportId } })).toMatchObject({
      status: 'delivered',
    });
    expect(await db.reportWebhookReceipt.count({ where: { propertyId } })).toBe(5);
    expect(await tracking.ready(propertyId)).toBe(true);
    expect(await tracking.ready(propertyId, Date.now() + 1000000)).toBe(false);
    const check = (id: string) => db.notificationDelivery.findUniqueOrThrow({ where: { id } });
    expect((await check(deferred.id)).lastError).toContain('deferred');
    const soft = await row('staff.greeting'),
      blocked = await row('staff.greeting');
    events = [
      { ...soft, email, date, event: 'softBounces' },
      { ...blocked, email, date, event: 'blocked' },
      { ...deferred, email, date, event: 'delivered' },
    ];
    await runWithTenantScope([propertyId], () => tracking.sync(propertyId));
    expect((await check(soft.id)).lastError).toContain('soft bounce');
    expect((await check(blocked.id)).lastError).toContain('blocked');
    expect(await check(deferred.id)).toMatchObject({ status: 'delivered', lastError: null });
  });
  it('preserves a matched test receipt after notification cleanup', async () => {
    const email = owner.email;
    const { id } = await ledger.observeStart(
      propertyId,
      'system.greeting_test',
      'email',
      'smtp',
      email,
    );
    const messageId = '<greeting-' + id + '@example.test>';
    await db.greetingDispatch.create({
      data: {
        propertyId,
        id,
        key: id,
        campaignId: randomUUID(),
        test: true,
        addressHash: tokenHash(email),
      },
    });
    await ledger.observeFinish(id, propertyId, 'accepted', messageId);
    const check = () => db.greetingDispatch.findUniqueOrThrow({ where: { id } });
    expect((await check()).outcome).toBe('accepted');
    for (const event of ['deferred', 'delivered']) {
      events = [{ messageId, email, event, date: new Date().toISOString() }];
      await runWithTenantScope([propertyId], () => tracking.sync(propertyId));
      if (event === 'deferred') expect((await check()).detail).toContain('deferred');
    }
    await db.notificationDelivery.delete({ where: { id } });
    expect(await check()).toMatchObject({ outcome: 'delivered', detail: null });
  });
  it('resumes paging, survives errors, pauses on account change and can be disconnected', async () => {
    events = Array(500).fill({ event: 'opened' });
    expect(await tracking.sync(propertyId, owner)).toMatchObject({ more: true });
    fetchMock.mockRejectedValueOnce(new Error(apiKey));
    expect((await tracking.sync(propertyId))?.error).toContain('temporarily unavailable');
    fetchMock
      .mockResolvedValueOnce(Response.json({ events }))
      .mockResolvedValueOnce(Response.json({ events: [] }));
    expect(await tracking.sync(propertyId)).toMatchObject({ more: false, error: null });
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('offset=500');
    await db.reportEmailChannel.update({ where: { propertyId }, data: { username: 'different' } });
    fetchMock.mockClear();
    await tracking.sync(propertyId);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await tracking.view(owner, propertyId)).toMatchObject({ connected: false });
    await tracking.configure(owner, propertyId, 1);
    expect(await tracking.view(owner, propertyId)).toMatchObject({ configured: false });
    expect(await db.reportEmailChannel.findUnique({ where: { propertyId } })).toMatchObject({
      enabled: true,
      provider: 'smtp',
      passwordEnc: 'unchanged',
      revision: 2,
      testedRevision: 2,
    });
  });
});
