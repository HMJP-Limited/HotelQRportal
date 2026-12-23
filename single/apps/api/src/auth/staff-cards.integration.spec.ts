import { barcodeFor } from './badge-credentials.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { StaffManagementService } from './staff-management.service.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { StaffCardsService } from './staff-cards.service.js';
import { ModernAuthService } from './modern-auth.service.js';
import { MfaService } from './mfa.service.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { verifyPassword } from './password.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const prisma = new PrismaClient();
const marker = randomUUID();
let propertyId = '',
  foreign = '',
  ownerId = '',
  staffId = '',
  cards: StaffCardsService,
  policy: StaffAccessConfigService,
  modern: ModernAuthService,
  encryption: MfaService,
  actor: StaffUserData;
let firstId = '',
  secondId = '',
  firstCredential = '',
  secondCredential = '';
const expiry = new Date(Date.now() + 365 * 86400000).toISOString();
describe('production staff ID card lifecycle', () => {
  beforeAll(async () => {
    const p = await prisma.property.create({ data: { name: `Access cards ${marker}` } });
    propertyId = p.id;
    foreign = (await prisma.property.create({ data: { name: `Foreign access ${marker}` } })).id;
    ownerId = (
      await prisma.user.create({
        data: {
          propertyId,
          email: `owner-${marker}@example.invalid`,
          name: 'Owner',
          roleAssignments: { create: { propertyId, role: 'group_admin', scope: 'property' } },
        },
      })
    ).id;
    staffId = (
      await prisma.user.create({
        data: {
          propertyId,
          email: `staff-${marker}@example.invalid`,
          name: 'Alex Morgan',
          employeeNumber: 'HQ-0024',
          jobTitle: 'Front desk associate',
          department: 'Guest services',
          roleAssignments: { create: { propertyId, role: 'front_desk', scope: 'property' } },
        },
      })
    ).id;
    const config = new ConfigService({
      deploymentMode: 'single',
      nodeEnv: 'test',
      staff: {
        authPropertyId: propertyId,
        publicOrigin: 'https://staff.example.com',
        badgeAuthEnabled: false,
      },
      mfa: { encryptionKey: Buffer.alloc(32, 21).toString('base64') },
      jwt: { secret: 'access-test-jwt-secret-with-at-least-32-characters' },
    });
    encryption = new MfaService(config);
    const audit = new AuditService(prisma),
      management = new StaffManagementService(
        prisma,
        config,
        audit,
        {
          send: async () => 'email_unavailable',
        },
        new PhoneEncryptionService(config),
      );
    policy = new StaffAccessConfigService(prisma, config, encryption);
    cards = new StaffCardsService(prisma, management, policy, encryption);
    const auth = new AuthService(
      prisma,
      new JwtAuthGuard(prisma, new Reflector(), config),
      encryption,
    );
    modern = new ModernAuthService(prisma, config, auth, audit, policy);
    actor = {
      id: ownerId,
      email: 'owner@example.invalid',
      name: 'Owner',
      propertyId,
      roles: [{ role: 'group_admin', propertyId }],
    };
  });
  afterAll(async () => {
    await prisma.roleAssignment.deleteMany({
      where: { propertyId: { in: [propertyId, foreign] } },
    });
    await prisma.user.deleteMany({ where: { propertyId: { in: [propertyId, foreign] } } });
    await prisma.property.deleteMany({ where: { id: { in: [propertyId, foreign] } } });
    await prisma.$disconnect();
  });
  it('enforces the owner and property boundary for policy and card administration', async () => {
    await expect(
      policy.setBadges(
        { ...actor, roles: [{ role: 'property_admin', propertyId }] },
        propertyId,
        true,
      ),
    ).rejects.toThrow();
    await expect(
      policy.setBadges(
        { ...actor, roles: [{ role: 'group_admin', propertyId, outletId: randomUUID() }] },
        propertyId,
        true,
      ),
    ).rejects.toThrow();
    await expect(policy.setBadges(actor, foreign, true)).rejects.toThrow();
    await expect(
      cards.issue(actor, staffId, {
        label: 'Staff ID',
        pin: '328659',
        expiresAt: expiry,
        design: 'signature_evergreen',
        orientation: 'portrait',
      }),
    ).rejects.toThrow('Enable badge');
    await policy.setBadges(actor, propertyId, true);
  });
  it('issues an expiring card; keeps its QR encrypted and PIN salted; logs only metadata', async () => {
    const card = await cards.issue(actor, staffId, {
      label: 'Staff ID',
      pin: '328659',
      expiresAt: expiry,
      design: 'signature_evergreen',
      orientation: 'portrait',
    });
    firstId = card.id;
    expect(card).not.toHaveProperty('credential');
    expect(card.delivery).toBe('email_unavailable');
    const ownPdf = await cards.ownBadgePdf(staffId, firstId);
    expect(ownPdf.mime).toBe('application/pdf');
    expect(Buffer.from(ownPdf.data).subarray(0, 5).toString()).toBe('%PDF-');
    await expect(cards.ownBadgePdf(ownerId, firstId)).rejects.toMatchObject({ status: 404 });

    const stored = await prisma.staffBadge.findUniqueOrThrow({ where: { id: firstId } });
    firstCredential = encryption.decrypt(stored.credentialEncrypted!);
    expect(firstCredential).toMatch(/^hqr_badge_v1_/);
    expect(stored.credentialEncrypted).not.toContain(firstCredential);
    expect(await verifyPassword('328659', stored.pinHash)).toBe(true);
    expect(stored.pinHash).not.toContain('328659');
    const listed = await cards.list(actor, staffId);
    expect(listed[0]).not.toHaveProperty('credentialEncrypted');
    expect(listed[0]).not.toHaveProperty('pinHash');
    await expect(modern.loginWithBadge(firstCredential, '328659')).resolves.toHaveProperty(
      'accessToken',
    );
    const events = await prisma.auditLog.findMany({ where: { targetId: firstId } });
    expect(JSON.stringify(events)).not.toContain(firstCredential);
    expect(JSON.stringify(events)).not.toContain('328659');
  });
  it('exports print-ready IDs and audits each confidential export', async () => {
    const out = await cards.export(actor, { badgeIds: [firstId], format: 'pdf', side: 'both' });
    expect(out.mime).toBe('application/pdf');
    expect(Buffer.from(out.data).subarray(0, 4).toString()).toBe('%PDF');
    expect(
      await prisma.auditLog.count({ where: { targetId: firstId, action: 'staff.card.exported' } }),
    ).toBe(1);
    await expect(
      cards.export(actor, { badgeIds: [firstId, firstId], format: 'pdf', side: 'both' }),
    ).rejects.toThrow();
  });
  it('lets staff change only their own PIN with the current PIN and invalidates their sessions', async () => {
    await expect(modern.changeOwnBadgePin(ownerId, firstId, '328659', '849572')).rejects.toThrow();
    await expect(modern.changeOwnBadgePin(staffId, firstId, '000000', '849572')).rejects.toThrow();
    const old = (await prisma.user.findUniqueOrThrow({ where: { id: staffId } })).authVersion;
    await modern.changeOwnBadgePin(staffId, firstId, '328659', '328659');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staffId } })).authVersion).toBe(
      old + 1,
    );
    expect(
      await prisma.staffRefreshSession.count({ where: { userId: staffId, revokedAt: null } }),
    ).toBe(0);
  });
  it('resets the PIN and revokes existing sessions immediately', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
    await cards.resetPin(actor, firstId, '784395', 'Staff identity verified for PIN replacement.');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staffId } })).authVersion).toBe(
      before.authVersion + 1,
    );
    expect(
      await prisma.staffRefreshSession.count({ where: { userId: staffId, revokedAt: null } }),
    ).toBe(0);
    await expect(modern.loginWithBadge(firstCredential, '328659')).rejects.toThrow();
    await expect(modern.loginWithBadge(firstCredential, '784395')).resolves.toHaveProperty(
      'accessToken',
    );
  });
  it('atomically replaces a lost card with a new credential and refuses old exports', async () => {
    const card = await cards.issue(actor, staffId, {
      label: 'Replacement',
      pin: '579326',
      expiresAt: expiry,
      design: 'ivory_editorial',
      orientation: 'landscape',
      replaceBadgeId: firstId,
    });
    secondId = card.id;
    secondCredential = encryption.decrypt(
      (await prisma.staffBadge.findUniqueOrThrow({ where: { id: secondId } })).credentialEncrypted!,
    );
    expect(secondCredential).not.toBe(firstCredential);
    await expect(modern.loginWithBadge(firstCredential, '784395')).rejects.toThrow();
    await expect(
      cards.export(actor, { badgeIds: [firstId], format: 'svg', side: 'back' }),
    ).rejects.toThrow('Revoked');
    await expect(modern.loginWithBadge(secondCredential, '579326')).resolves.toHaveProperty(
      'accessToken',
    );
  });
  it('rejects expired and inactive staff cards and invalidates access on revocation', async () => {
    await prisma.staffBadge.update({
      where: { id: secondId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(modern.loginWithBadge(secondCredential, '579326')).rejects.toThrow();
    await prisma.staffBadge.update({
      where: { id: secondId },
      data: { expiresAt: new Date(expiry) },
    });
    await prisma.user.update({ where: { id: staffId }, data: { status: 'suspended' } });
    await expect(modern.loginWithBadge(secondCredential, '579326')).rejects.toThrow();
    await expect(
      cards.export(actor, { badgeIds: [secondId], format: 'png', side: 'front' }),
    ).rejects.toThrow();
    await prisma.user.update({ where: { id: staffId }, data: { status: 'active' } });
    await cards.revoke(actor, secondId, 'Card reported lost during shift.');
    await expect(modern.loginWithBadge(secondCredential, '579326')).rejects.toThrow();
    expect(
      await prisma.staffRefreshSession.count({ where: { userId: staffId, revokedAt: null } }),
    ).toBe(0);
  });
  it('binds both printed codes to a private staff PIN and requires fresh one-use links', async () => {
    const config = new ConfigService({
      staff: { publicOrigin: 'https://staff.example.com', badgeAuthEnabled: true },
    });
    let token = '',
      fail = false;
    const staff = new StaffManagementService(
      prisma,
      config,
      new AuditService(prisma),
      {
        async send(_property, _to, _name, url) {
          token = new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
          return fail ? 'email_failed' : 'email_accepted';
        },
      },
      new PhoneEncryptionService(config),
    );
    const manager = new StaffCardsService(prisma, staff, policy, encryption);
    const invite = await staff.invite(actor, {
      propertyId,
      name: 'Badge Test',
      email: `invite-${marker}@example.invalid`,
      role: 'waiter',
      employmentType: 'employee',
    });
    const id = invite.user.id,
      password = 'Private badge test example!';
    await expect(staff.inspectCredential(token)).resolves.toMatchObject({ badgePinRequired: true });
    await expect(staff.acceptCredential(token, password)).rejects.toThrow();
    await expect(staff.acceptCredential(token, password, undefined, '123456')).rejects.toThrow();
    await expect(staff.completeBadgeSetup(token, '485732')).rejects.toThrow();
    await staff.acceptCredential(token, password, undefined, '485732');
    const card = await manager.issue(actor, id, {
      label: 'Test badge',
      expiresAt: expiry,
      design: 'signature_evergreen',
      orientation: 'landscape',
    });
    const badge = await prisma.staffBadge.findUniqueOrThrow({ where: { id: card.id } });
    const qr = encryption.decrypt(badge.credentialEncrypted!),
      barcode = barcodeFor(qr);
    for (const credential of [qr, barcode])
      await expect(modern.loginWithBadge(credential, '485732')).resolves.toHaveProperty(
        'accessToken',
      );
    await expect(
      manager.emailPin({ ...actor, roles: [{ role: 'property_admin', propertyId }] }, id),
    ).rejects.toThrow();
    fail = true;
    await expect(manager.emailPin(actor, id)).resolves.toMatchObject({ delivery: 'email_failed' });
    await expect(staff.completeBadgeSetup(token, '681439')).rejects.toThrow();
    await expect(modern.loginWithBadge(barcode, '485732')).resolves.toHaveProperty('accessToken');
    fail = false;
    await manager.emailPin(actor, id);
    const first = token;
    await expect(manager.pinStatus(actor, id)).resolves.toEqual({ status: 'pending' });
    await expect(modern.loginWithBadge(barcode, '485732')).rejects.toThrow();
    await manager.emailPin(actor, id);
    await expect(staff.completeBadgeSetup(first, '681439')).rejects.toThrow();
    await expect(staff.acceptCredential(token, password)).rejects.toThrow();
    const results = await Promise.allSettled([
      staff.completeBadgeSetup(token, '681439'),
      staff.completeBadgeSetup(token, '681439'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(modern.loginWithBadge(qr, '485732')).rejects.toThrow();
    await expect(modern.loginWithBadge(barcode, '681439')).resolves.toHaveProperty('accessToken');
    await manager.revoke(actor, card.id, 'Card lost during test');
    for (const credential of [barcode, qr])
      await expect(modern.loginWithBadge(credential, '681439')).rejects.toThrow();
  });
  it('stores SSO secrets encrypted, supports all three provider configurations and returns no secret', async () => {
    for (const provider of ['entra', 'google', 'okta'] as const) {
      const issuer = {
        entra: 'https://login.microsoftonline.com/11111111-1111-4111-8111-111111111111/v2.0',
        google: 'https://accounts.google.com',
        okta: 'https://hotel.okta.com/oauth2/default',
      }[provider];
      await policy.save(actor, propertyId, {
        enabled: false,
        provider,
        label: 'Company SSO',
        issuer,
        clientId: 'client-id',
        clientSecret: 'secret-client-value',
        allowedEmailDomains: ['hotel.com'],
        autoProvision: true,
        defaultRole: 'front_desk',
      });
      const read = await policy.read(actor, propertyId);
      expect(read.sso.provider).toBe(provider);
      expect(read.sso.secretConfigured).toBe(true);
      expect(JSON.stringify(read)).not.toContain('secret-client-value');
      const stored = await prisma.staffAccessConfig.findUniqueOrThrow({ where: { propertyId } });
      expect(stored.clientSecretEncrypted).not.toContain('secret-client-value');
      expect(encryption.decrypt(stored.clientSecretEncrypted!)).toBe('secret-client-value');
    }
    await expect(
      policy.save(actor, propertyId, {
        enabled: false,
        provider: 'entra',
        label: 'SSO',
        issuer: 'https://login.microsoftonline.com/common/v2.0',
        clientId: 'id',
        clientSecret: 'secretvalue',
        allowedEmailDomains: ['hotel.com'],
        autoProvision: false,
        defaultRole: 'front_desk',
      }),
    ).rejects.toThrow('tenant-specific');
  });
  it('unlinks a corporate identity with audited session revocation', async () => {
    await prisma.user.update({
      where: { id: staffId },
      data: { ssoIssuer: 'https://accounts.google.com', ssoSubject: 'verified-company-subject' },
    });
    const management = new StaffManagementService(
      prisma,
      new ConfigService({ staff: { publicOrigin: 'https://staff.example.com' } }),
      new AuditService(prisma),
      { send: async () => 'email_unavailable' },
      new PhoneEncryptionService(new ConfigService()),
    );
    await management.unlinkSso(
      actor,
      staffId,
      'Company identity verified before provider migration.',
    );
    const user = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
    expect(user.ssoSubject).toBeNull();
    expect(user.ssoIssuer).toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { targetId: staffId, action: 'staff.sso.identity_unlinked' },
      }),
    ).toBe(1);
  });
  it('enrolls privileged badge holders before issuing a session and returns recovery codes', async () => {
    const issued = await cards.issue(actor, ownerId, {
      label: 'Owner test card',
      pin: '475928',
      expiresAt: expiry,
      design: 'signature_evergreen',
      orientation: 'portrait',
    });
    const row = await prisma.staffBadge.findUniqueOrThrow({ where: { id: issued.id } }),
      credential = encryption.decrypt(row.credentialEncrypted!);
    const begin = await modern.loginWithBadge(credential, '475928');
    expect(begin).toHaveProperty('enrollment');
    expect(begin).not.toHaveProperty('accessToken');
    if (!('enrollment' in begin)) throw Error('Enrollment not returned');
    await expect(modern.loginWithBadge(credential, '475928', '000000')).rejects.toThrow();
    const complete = await modern.loginWithBadge(
      credential,
      '475928',
      currentTotp(begin.enrollment.secret),
    );
    expect(complete).toHaveProperty('accessToken');
    expect(complete).toHaveProperty('recoveryCodes');
  });
  it('keeps an active hotel owner when access is removed concurrently', async () => {
    const second = await prisma.user.create({
      data: {
        propertyId,
        email: `second-${marker}@example.invalid`,
        name: 'Second owner',
        roleAssignments: { create: { propertyId, role: 'group_admin', scope: 'property' } },
      },
    });
    const management = new StaffManagementService(
      prisma,
      new ConfigService({ staff: { publicOrigin: 'https://staff.example.com' } }),
      new AuditService(prisma),
      { send: async () => 'email_unavailable' },
      new PhoneEncryptionService(new ConfigService()),
    );
    const results = await Promise.allSettled([
      management.updateStatus(actor, second.id, {
        status: 'suspended',
        reason: 'Concurrent suspension test.',
      }),
      management.updateStatus({ ...actor, id: second.id }, ownerId, {
        status: 'suspended',
        reason: 'Concurrent suspension test.',
      }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.user.count({
        where: {
          propertyId,
          status: 'active',
          roleAssignments: { some: { role: 'group_admin', outletId: null } },
        },
      }),
    ).toBe(1);
    await prisma.user.updateMany({
      where: { id: { in: [ownerId, second.id] } },
      data: { status: 'active' },
    });
  });
});

function currentTotp(secret: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(message).digest();
  const offset = hash[hash.length - 1]! & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
