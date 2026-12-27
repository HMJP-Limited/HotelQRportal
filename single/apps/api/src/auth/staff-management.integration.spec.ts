import { StaffPhoneNumberSchema } from '@hotelqr/contracts';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { StaffDirectoryOptionsController } from '../admin/staff-directory-options.controller.js';
import { StaffInvitationMail } from './staff-invitation-mail.js';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { ReportMail, ReportEmailError } from '../reports/report-mail.js';
import { staffWelcomeVersion } from '../reports/email-template.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { verifyPassword } from './password.js';
import { StaffManagementService } from './staff-management.service.js';

const prisma = new PrismaClient();
const marker = randomUUID();
const propertyIds: string[] = [];
const userIds: string[] = [];
let propertyId = '';
let foreignPropertyId = '';
let adminId = '';

function actor(): StaffUserData {
  return {
    id: adminId,
    email: `staff-admin-${marker}@example.invalid`,
    name: 'Staff administrator',
    propertyId,
    roles: [{ role: 'property_admin', propertyId }],
  };
}

describe('production staff lifecycle', () => {
  let service: StaffManagementService;

  const config = new ConfigService({
    staff: { publicOrigin: 'https://staff.example.invalid' },
    privacy: { encryptionKey: Buffer.alloc(32, 23).toString('base64') },
  });
  const audit = new AuditService(prisma);
  const ledger = new NotificationLedgerService(prisma, new PhoneEncryptionService(config), audit);
  const mail = new ReportMail(prisma, new ReportCrypto(config), ledger);
  beforeAll(async () => {
    await prisma.$connect();
    const [property, foreign] = await Promise.all([
      prisma.property.create({ data: { name: `Staff lifecycle ${marker}` } }),
      prisma.property.create({ data: { name: `Foreign lifecycle ${marker}` } }),
    ]);
    propertyId = property.id;
    foreignPropertyId = foreign.id;
    propertyIds.push(property.id, foreign.id);
    const admin = await prisma.user.create({
      data: {
        propertyId,
        email: `staff-admin-${marker}@example.invalid`,
        name: 'Staff administrator',
        roleAssignments: {
          create: { propertyId, role: 'property_admin', scope: 'property' },
        },
      },
    });
    adminId = admin.id;
    userIds.push(admin.id);
    service = new StaffManagementService(
      prisma,
      config,
      audit,
      new StaffInvitationMail(prisma, mail, ledger),
      new PhoneEncryptionService(config),
    );
  });

  it('manages property-specific classifications and protects assignments throughout the staff lifecycle', async () => {
    const directory = new StaffDirectoryOptionsController(prisma, service);
    const owner = actor();
    const defaults = await directory.list(propertyId, owner);
    expect(defaults.departments.map((row) => row.name)).toContain('Housekeeping');
    expect(defaults.jobTitles.map((row) => row.name)).toContain('Executive chef');
    await expect(directory.list(foreignPropertyId, owner)).rejects.toMatchObject({ status: 403 });

    const department = await directory.create(
      propertyId,
      'departments',
      { name: 'Butler services' },
      owner,
    );
    const title = await directory.create(propertyId, 'jobTitles', { name: 'Head butler' }, owner);
    await expect(
      directory.create(propertyId, 'jobTitles', { name: 'head butler' }, owner),
    ).rejects.toMatchObject({ status: 409 });
    const foreign = await prisma.staffDepartment.findFirstOrThrow({
      where: { propertyId: foreignPropertyId },
    });
    await expect(
      directory.remove(propertyId, 'departments', foreign.id, owner),
    ).rejects.toMatchObject({ status: 404 });
    const invitation = await service.invite(owner, {
      propertyId,
      name: 'Test butler',
      email: 'butler-' + marker + '@example.invalid',
      role: 'runner',
      employmentType: 'employee',
      department: department.name,
      jobTitle: title.name,
    });
    const id = invitation.user.id;
    userIds.push(id);
    for (const status of ['invited', 'active', 'suspended', 'inactive']) {
      await prisma.user.update({ where: { id }, data: { status } });
      await expect(
        directory.remove(propertyId, 'departments', department.id, owner),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        directory.remove(propertyId, 'jobTitles', title.id, owner),
      ).rejects.toMatchObject({ status: 409 });
    }
    await directory.rename(
      propertyId,
      'departments',
      department.id,
      { name: 'Butler team' },
      owner,
    );
    await directory.rename(propertyId, 'jobTitles', title.id, { name: 'Lead butler' }, owner);
    expect(await prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({
      department: 'Butler team',
      jobTitle: 'Lead butler',
    });
    const options = await directory.list(propertyId, owner);
    expect(options.jobTitles.find((row) => row.id === title.id)?._count.users).toBe(1);
    await expect(
      service.updateProfile(owner, id, { department: 'Unknown department' }),
    ).rejects.toMatchObject({ status: 409 });
    await service.updateProfile(owner, id, { department: 'Guest services', jobTitle: null });
    await directory.remove(propertyId, 'departments', department.id, owner);
    await directory.remove(propertyId, 'jobTitles', title.id, owner);
    expect(
      (await directory.list(propertyId, owner)).departments.map((row) => row.id),
    ).not.toContain(department.id);
    expect(await prisma.auditLog.count({ where: { targetId: title.id, propertyId } })).toBe(3);
  });

  it('emails only the invited address, tracks provider outcomes and keeps links out of delivery history', async () => {
    const email = 'invitation-mail-' + marker + '@example.invalid';
    const input = {
      email,
      name: 'Invited tester',
      propertyId,
      employmentType: 'employee',
      role: 'runner',
    } as const;
    const transport = vi.spyOn(mail, 'send').mockResolvedValue('smtp-receipt');
    try {
      const unavailable = await service.invite(actor(), input);
      userIds.push(unavailable.user.id);
      expect(unavailable.delivery).toBe('email_unavailable');
      expect(transport).not.toHaveBeenCalled();
      await prisma.reportEmailChannel.create({
        data: {
          propertyId,
          enabled: true,
          provider: 'smtp',
          fromEmail: 'hotel@example.invalid',
          testedRevision: 0,
          testedAt: new Date(),
        },
      });
      const sent = await service.invite(actor(), input);
      expect(sent.delivery).toBe('email_accepted');
      expect(transport).toHaveBeenCalledTimes(1);
      const [channel, recipient, subject, body, messageId] = transport.mock.calls[0];
      expect(channel.propertyId).toBe(propertyId);
      expect(recipient).toBe(email);
      expect(subject).toContain('Staff lifecycle');
      expect(body).toContain(sent.activationUrl);
      expect(body).toContain(sent.expiresAt.toUTCString());
      const accepted = await prisma.notificationDelivery.findFirstOrThrow({
        where: { propertyId, event: 'staff.invitation', providerMessageId: 'smtp-receipt' },
        include: { history: true },
      });
      expect(accepted.status).toBe('accepted');
      expect(messageId).toContain(accepted.id);
      expect(JSON.stringify(accepted)).not.toContain('hqs_invite_');
      const userId = sent.user.id;
      const owner: StaffUserData = { ...actor(), roles: [{ role: 'group_admin', propertyId }] };
      const profile = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: { roleAssignments: true },
      });
      const reviewed = { propertyId, email, invitedAt: profile.invitedAt!.toISOString() };
      await prisma.staffCredentialToken.updateMany({
        where: { userId, purpose: 'invite', revokedAt: null },
        data: { expiresAt: new Date(Date.now() - 60000) },
      });
      await expect(
        service.replaceInvitation('resend', actor(), userId, reviewed),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        service.replaceInvitation('resend', owner, userId, reviewed),
      ).resolves.toMatchObject({ delivery: 'email_accepted' });
      await expect(
        service.replaceInvitation('resend', owner, userId, reviewed),
      ).rejects.toMatchObject({ status: 409 });
      expect(transport).toHaveBeenCalledTimes(2);
      expect(transport.mock.calls[1]![1]).toBe(email);
      expect(transport.mock.calls[1]![3]).not.toContain(sent.activationUrl);
      expect(
        await prisma.staffCredentialToken.count({
          where: {
            userId,
            purpose: 'invite',
            revokedAt: null,
            consumedAt: null,
            expiresAt: { gt: new Date() },
          },
        }),
      ).toBe(1);
      expect(await prisma.roleAssignment.findMany({ where: { userId } })).toEqual(
        profile.roleAssignments,
      );
      expect(
        await prisma.auditLog.count({
          where: { targetId: userId, action: 'staff.invitation.resent' },
        }),
      ).toBe(1);
      const sampleLink = 'https://staff.example.invalid/activate#token=hqs_pin_' + 'a'.repeat(43);
      const sentPin = await new StaffInvitationMail(prisma, mail, ledger).send(
        propertyId,
        email,
        input.name,
        sampleLink,
        sent.expiresAt,
        'staff.badge_pin',
      );
      expect(sentPin).toBe('email_accepted');
      const [, destination, subjectPin, bodyPin] = transport.mock.calls.at(-1)!;
      expect(destination).toBe(email);
      expect(subjectPin).toContain('staff badge PIN');
      expect(bodyPin).toContain(sampleLink);
      const pinDelivery = await prisma.notificationDelivery.findFirstOrThrow({
        where: { propertyId, event: 'staff.badge_pin', status: 'accepted' },
      });
      expect(JSON.stringify(pinDelivery)).not.toContain('hqs_pin_');
      transport
        .mockRejectedValueOnce(new ReportEmailError('failed'))
        .mockRejectedValueOnce(new ReportEmailError('unknown'));
      expect((await service.invite(actor(), input)).delivery).toBe('email_failed');
      const ambiguous = await service.invite(actor(), input);
      expect(ambiguous.delivery).toBe('email_unconfirmed');
      await expect(
        service.inspectCredential(ambiguous.activationUrl.split('#token=')[1]),
      ).resolves.toMatchObject({ purpose: 'invite' });
      await expect(
        service.inspectCredential(sent.activationUrl.split('#token=')[1]),
      ).rejects.toMatchObject({ status: 401 });
      expect(
        await prisma.notificationDelivery.count({
          where: { propertyId, event: 'staff.invitation', status: { in: ['failed', 'unknown'] } },
        }),
      ).toBe(2);
    } finally {
      transport.mockRestore();
      await prisma.reportEmailChannel.deleteMany({ where: { propertyId } });
    }
  });

  it('emails only the active account, tracks delivery without the secret and replaces old resets', async () => {
    const email = 'reset-' + marker + '@example.invalid';
    const target = await prisma.user.create({
      data: { propertyId, email, name: 'Reset tester', status: 'active' },
    });
    userIds.push(target.id);
    const send = vi.spyOn(mail, 'send').mockResolvedValue('reset-receipt');
    const issue = () =>
      service.issuePasswordReset(actor(), target.id, 1, 'Verified help desk request');
    try {
      await expect(
        service.issuePasswordReset(
          {
            ...actor(),
            propertyId: foreignPropertyId,
            roles: [{ role: 'property_admin', propertyId: foreignPropertyId }],
          },
          target.id,
          1,
          'Outside property scope',
        ),
      ).rejects.toMatchObject({ status: 403 });
      const skipped = await issue();
      expect(skipped.delivery).toBe('email_unavailable');
      expect(send).not.toHaveBeenCalled();
      await prisma.reportEmailChannel.create({
        data: {
          propertyId,
          enabled: true,
          provider: 'smtp',
          fromEmail: 'hotel@example.invalid',
          testedRevision: 0,
          testedAt: new Date(),
        },
      });
      const sent = await issue();
      expect(send).toHaveBeenCalledTimes(1);
      expect(sent).toMatchObject({ delivery: 'email_accepted', sessionsRevoked: true });
      expect(JSON.stringify(sent)).not.toContain('hqs_reset_');
      const [channel, recipient, subject, body, messageId] = send.mock.calls[0]!;
      expect(channel.propertyId).toBe(propertyId);
      expect(recipient).toBe(email);
      expect(subject).toContain('Reset your staff password');
      expect(body).toContain(sent.expiresAt.toUTCString());
      expect(body).toContain('https://staff.example.invalid/activate#token=hqs_reset_');
      const token = body.split('#token=')[1]!.split('\n')[0]!;
      await expect(
        service.inspectCredential(skipped.resetUrl!.split('#token=')[1]!),
      ).rejects.toMatchObject({ status: 401 });
      const row = await prisma.notificationDelivery.findFirstOrThrow({
        where: { propertyId, event: 'staff.password_reset', providerMessageId: 'reset-receipt' },
        include: { history: true },
      });
      expect(row.status).toBe('accepted');
      expect(messageId).toContain(row.id);
      expect(JSON.stringify(row)).not.toContain(token);
      await expect(
        service.acceptCredential(token, 'One strong test passphrase 21!'),
      ).resolves.toMatchObject({ completed: true, purpose: 'reset' });
      await expect(service.inspectCredential(token)).rejects.toMatchObject({ status: 401 });
      send
        .mockRejectedValueOnce(new ReportEmailError('failed'))
        .mockRejectedValueOnce(new ReportEmailError('unknown'));
      for (const delivery of ['email_failed', 'email_unconfirmed']) {
        const fallback = await issue();
        expect(fallback.delivery).toBe(delivery);
        await expect(
          service.inspectCredential(fallback.resetUrl!.split('#token=')[1]!),
        ).resolves.toMatchObject({ purpose: 'reset' });
      }
      expect(send).toHaveBeenCalledTimes(3);
    } finally {
      send.mockRestore();
      await prisma.reportEmailChannel.deleteMany({ where: { propertyId } });
    }
  });

  it('prevents cross-property invitation and issues only a hash-stored one-time credential', async () => {
    const sharedOutsideScope = await prisma.user.create({
      data: {
        propertyId,
        email: `shared-outside-${marker}@example.invalid`,
        name: 'Shared outside scope',
        roleAssignments: {
          createMany: {
            data: [
              { propertyId, role: 'runner', scope: 'property' },
              { propertyId: foreignPropertyId, role: 'runner', scope: 'property' },
            ],
          },
        },
      },
    });
    userIds.push(sharedOutsideScope.id);
    const scopedDirectory = await service.directory(actor(), { limit: 50 });
    expect(scopedDirectory.items.some((item) => item.id === sharedOutsideScope.id)).toBe(false);

    await expect(
      service.invite(actor(), {
        email: `foreign-${marker}@example.invalid`,
        name: 'Foreign target',
        propertyId: foreignPropertyId,
        role: 'runner',
        employmentType: 'employee',
        expiresInHours: 24,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.invite(
        {
          ...actor(),
          roles: [...actor().roles, { role: 'runner', propertyId: foreignPropertyId }],
        },
        {
          email: `foreign-operational-role-${marker}@example.invalid`,
          name: 'Foreign operational role target',
          propertyId: foreignPropertyId,
          role: 'runner',
          employmentType: 'employee',
          expiresInHours: 24,
        },
      ),
    ).rejects.toMatchObject({ status: 403 });

    const invitation = await service.invite(actor(), {
      email: `runner-${marker}@example.invalid`,
      name: 'Invited runner',
      employeeNumber: `RUN-${marker.slice(0, 8)}`,
      jobTitle: 'Room service runner',
      department: 'Food and beverage',
      employmentType: 'employee',
      propertyId,
      role: 'runner',
      expiresInHours: 24,
    });
    userIds.push(invitation.user.id);
    expect(invitation.activationUrl).toMatch(
      /^https:\/\/staff\.example\.invalid\/activate#token=hqs_invite_/,
    );
    const firstRawToken = new URLSearchParams(new URL(invitation.activationUrl).hash.slice(1)).get(
      'token',
    )!;
    const stored = await prisma.staffCredentialToken.findFirstOrThrow({
      where: { userId: invitation.user.id },
    });
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(firstRawToken);

    const reissued = await service.invite(actor(), {
      email: invitation.user.email,
      name: 'Invited runner',
      employeeNumber: `RUN-${marker.slice(0, 8)}`,
      jobTitle: 'Room service runner',
      department: null,
      employmentType: 'employee',
      propertyId,
      role: 'front_desk',
      expiresInHours: 24,
    });
    const rawToken = new URLSearchParams(new URL(reissued.activationUrl).hash.slice(1)).get(
      'token',
    )!;
    await expect(service.inspectCredential(firstRawToken)).rejects.toMatchObject({ status: 401 });
    const grants = await prisma.roleAssignment.findMany({ where: { userId: invitation.user.id } });
    expect(grants).toHaveLength(1);
    expect(grants[0]?.role).toBe('front_desk');

    const inspected = await service.inspectCredential(rawToken);
    expect(inspected).toMatchObject({ purpose: 'invite', name: 'Invited runner' });
    await expect(
      service.acceptCredential(rawToken, 'Correct horse battery staple!', {
        name: 'Confirmed runner',
        department: 'Not in this hotel',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(inspected.profile?.departments).toContain('Food and beverage');
    await expect(
      service.acceptCredential(rawToken, 'Correct horse battery staple!', {
        name: 'Confirmed runner',
        phoneNumber: StaffPhoneNumberSchema.parse('0801 234 5678'),
        department: 'Food and beverage',
        jobTitle: 'Accountant',
        employeeNumber: 'OTHER',
      }),
    ).resolves.toEqual({ completed: true, purpose: 'invite', mfaEnrollmentRequired: false });
    await expect(
      service.acceptCredential(rawToken, 'Another secure staff passphrase!'),
    ).rejects.toMatchObject({ status: 401 });
    const activated = await prisma.user.findUniqueOrThrow({ where: { id: invitation.user.id } });
    expect(activated).toMatchObject({
      status: 'active',
      name: 'Confirmed runner',
      department: 'Food and beverage',
      jobTitle: 'Room service runner',
      employeeNumber: `RUN-${marker.slice(0, 8)}`,
    });
    expect(activated.staffPhoneEnc).toMatch(/^enc:v1:/);
    const contact = async () =>
      (await service.directory(actor(), { propertyId, search: invitation.user.email, limit: 10 }))
        .items[0];
    expect(await contact()).toMatchObject({ phoneNumber: '+2348012345678' });
    expect(await contact()).not.toHaveProperty('staffPhoneEnc');
    expect(StaffPhoneNumberSchema.safeParse('abc123').success).toBe(false);
    await service.updateProfile(actor(), activated.id, {
      phoneNumber: StaffPhoneNumberSchema.parse('+44 (7700) 900-123'),
    });
    expect(await contact()).toMatchObject({ phoneNumber: '+447700900123' });
    await service.updateProfile(actor(), activated.id, { phoneNumber: null });
    expect(await contact()).toMatchObject({ phoneNumber: null });
    expect(activated.activatedAt).toBeInstanceOf(Date);
    expect(await verifyPassword('Correct horse battery staple!', activated.passwordHash!)).toBe(
      true,
    );
  });

  it('revokes sessions on suspension and on admin-issued password reset', async () => {
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: `runner-${marker}@example.invalid` },
    });
    const initialAuthVersion = target.authVersion;
    await prisma.staffRefreshSession.create({
      data: {
        userId: target.id,
        familyId: randomUUID(),
        tokenHash: randomUUID().replaceAll('-', ''),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await service.updateStatus(actor(), target.id, {
      status: 'suspended',
      reason: 'Employment review requires temporary access suspension.',
    });
    const suspended = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(suspended.status).toBe('suspended');
    expect(suspended.authVersion).toBe(initialAuthVersion + 1);
    expect(
      await prisma.staffRefreshSession.count({ where: { userId: target.id, revokedAt: null } }),
    ).toBe(0);

    await service.updateStatus(actor(), target.id, {
      status: 'active',
      reason: 'Employment review completed and access was approved.',
    });
    const reset = await service.issuePasswordReset(
      actor(),
      target.id,
      2,
      'Staff member verified through the approved help-desk procedure.',
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).authVersion).toBe(
      initialAuthVersion + 2,
    );
    const resetToken = new URLSearchParams(new URL(reset.resetUrl!).hash.slice(1)).get('token')!;
    expect(await service.inspectCredential(resetToken)).not.toHaveProperty('profile');
    await expect(
      service.acceptCredential(resetToken, 'A newly rotated secure passphrase!', {
        name: 'Changed',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.acceptCredential(resetToken, 'A newly rotated secure passphrase!'),
    ).resolves.toMatchObject({ completed: true, purpose: 'reset' });
    await expect(
      service.acceptCredential(resetToken, 'A second secure passphrase attempt!'),
    ).rejects.toMatchObject({ status: 401 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).authVersion).toBe(
      initialAuthVersion + 3,
    );
  });

  it('refuses self-suspension and protects the last active administrator', async () => {
    await expect(
      service.updateStatus(actor(), adminId, {
        status: 'suspended',
        reason: 'This attempt must be rejected for continuity.',
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('activates unassigned staff without any grant or session until a specific assignment', async () => {
    const { AuthService } = await import('./auth.service.js');
    const { AdminUserService } = await import('../admin/admin.services.js');
    const { StaffService } = await import('../staff/staff.service.js');
    const { DEFAULT_STAFF_TIMEOUTS } = await import('@hotelqr/contracts');
    const auth = new AuthService(prisma, { signJwt: () => 'test-only' } as never, {} as never);
    const staff = new StaffService(
      prisma,
      undefined!,
      undefined!,
      audit,
      undefined!,
      undefined!,
      undefined!,
    );
    const userService = new AdminUserService(prisma);
    const assignment = {
      propertyId,
      role: 'cashier',
      employmentType: 'employee',
      name: 'Waiting staff',
      email: 'waiting-' + marker + '@example.invalid',
      outletId: 'unassigned',
      expiresInHours: 96,
    } as const;
    await prisma.property.update({
      where: { id: propertyId },
      data: { staffTimeoutPolicy: { ...DEFAULT_STAFF_TIMEOUTS, inviteHours: 96 } },
    });
    const first = await service.invite(actor(), { ...assignment, outletId: null }, true);
    userIds.push(first.user.id);
    const second = await service.invite(actor(), assignment);
    expect(second.expiresAt.getTime() - Date.now()).toBeGreaterThan(96 * 3600_000 - 60000);
    await expect(service.invite(actor(), assignment, true)).rejects.toMatchObject({ status: 409 });
    const token = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
    await expect(service.inspectCredential(token(first.activationUrl))).rejects.toMatchObject({
      status: 401,
    });
    const id = second.user.id;
    const pending = (await service.directory(actor(), { limit: 50 })).items.find(
      (r) => r.id === id,
    );
    expect(pending).toMatchObject({ intendedRole: 'cashier', roleAssignments: [] });
    const secret = 'New staff password 4839!';
    await expect(
      service.acceptCredential(token(second.activationUrl), secret),
    ).resolves.toMatchObject({ completed: true, awaitingAssignment: true });
    expect(await staff.getAccessibleOutlets(id)).toEqual([]);
    await expect(auth.login(assignment.email, secret)).rejects.toMatchObject({ status: 403 });
    expect(await prisma.staffRefreshSession.count({ where: { userId: id } })).toBe(0);
    const selected = await prisma.outlet.create({
      data: { propertyId, type: 'restaurant', nameI18n: { en: 'Restaurant' } },
    });
    const other = await prisma.outlet.create({
      data: { propertyId, type: 'bar', nameI18n: { en: 'Bar' } },
    });
    try {
      await userService.assignRole(
        id,
        { role: 'cashier', outletId: selected.id, scope: 'outlet', propertyId },
        actor(),
      );
      expect((await staff.getAccessibleOutlets(id)).map((o) => o.id)).toEqual([selected.id]);
      expect((await auth.login(assignment.email, secret)).user.roles).toEqual([
        { role: 'cashier', outletId: selected.id, propertyId },
      ]);
      expect(
        (await service.directory(actor(), { limit: 50 })).items.find((r) => r.id === id)
          ?.intendedRole,
      ).toBeUndefined();
    } finally {
      await prisma.staffRefreshSession.deleteMany({ where: { userId: id } });
      await prisma.outlet.deleteMany({ where: { id: { in: [selected.id, other.id] } } });
    }
  });

  it('sends the approved welcome once after acceptance and sends badge notices separately', async () => {
    const transport = vi.spyOn(mail, 'send').mockResolvedValue('staff-notice-receipt');
    await prisma.reportEmailChannel.create({
      data: {
        propertyId,
        enabled: true,
        testedAt: new Date(),
        testedRevision: 0,
        fromEmail: 'hotel@example.invalid',
      },
    });
    const invite = async (suffix: string) => {
      const email = `notice-${suffix}-${marker}@example.invalid`;
      const result = await service.invite(actor(), {
        email,
        propertyId,
        role: 'runner',
        employmentType: 'employee',
        name: 'Alex Bell',
      });
      userIds.push(result.user.id);
      return { email, token: new URL(result.activationUrl).hash.slice('#token='.length) };
    };
    try {
      const draft = await invite('draft');
      transport.mockClear();
      await service.acceptCredential(draft.token, 'A very strong example passphrase!');
      expect(transport).not.toHaveBeenCalled();
      await prisma.propertyEmailTemplate.create({
        data: { propertyId, design: 'sage', welcomeVersion: staffWelcomeVersion },
      });
      const approved = await invite('approved');
      transport.mockClear();
      await service.acceptCredential(approved.token, 'A very strong example passphrase!');
      expect(transport).toHaveBeenCalledTimes(1);
      const [, recipient, subject, text] = transport.mock.calls[0]!;
      expect(recipient).toBe(approved.email);
      expect(subject).toMatch(/^Welcome to the team at /);
      expect(text).toContain('https://staff.example.invalid/login');
      expect(text).not.toContain(approved.token);
      await expect(
        service.acceptCredential(approved.token, 'Second long example passphrase!'),
      ).rejects.toMatchObject({ status: 401 });
      expect(transport).toHaveBeenCalledTimes(1);
      await expect(
        service.sendStaffNotice(propertyId, approved.email, 'Alex Bell', 'staff.badge_issued'),
      ).resolves.toBe('email_accepted');
      expect(transport.mock.calls[1]?.[3]).toContain('/security#security-cards');
      const deliveries = await prisma.notificationDelivery.findMany({
        where: { propertyId, event: { in: ['staff.welcome', 'staff.badge_issued'] } },
      });
      expect(deliveries.map((row) => row.event).sort()).toEqual([
        'staff.badge_issued',
        'staff.welcome',
      ]);
      expect(deliveries.every((row) => row.status === 'accepted')).toBe(true);
    } finally {
      transport.mockRestore();
      await prisma.propertyEmailTemplate.deleteMany({ where: { propertyId } });
      await prisma.reportEmailChannel.deleteMany({ where: { propertyId } });
    }
  });

  it('separates live test identities through invitation, activation, sign-in and suspension', async () => {
    const { AuthService } = await import('./auth.service.js');
    const auth = new AuthService(prisma, { signJwt: () => 'test-only' } as never, {} as never);
    const invitation = {
      email: 'test-' + marker + '@example.invalid',
      name: 'Live QA',
      propertyId,
      employmentType: 'employee',
      role: 'cashier',
    } as const;
    const owner = { ...actor(), roles: [{ propertyId, role: 'group_admin' }] };
    const send = vi.fn<StaffInvitationMail['send']>().mockResolvedValue('email_accepted');
    const team = new StaffManagementService(
      prisma,
      config,
      audit,
      { send },
      new PhoneEncryptionService(config),
    );
    await expect(team.inviteTeamMember(actor(), invitation, true)).rejects.toMatchObject({
      status: 403,
    });
    expect(send).not.toHaveBeenCalled();
    const response = await team.inviteTeamMember(owner, invitation, true);
    expect(response).toEqual({ delivery: 'email_accepted' });
    const id = (await prisma.user.findUniqueOrThrow({ where: { email: invitation.email } })).id;
    userIds.push(id);
    const token = new URLSearchParams(new URL(send.mock.calls[0]![3]).hash.slice(1)).get('token')!;
    const password = 'Example Test Account phrase 743!';
    await team.acceptCredential(token, password);
    const login = await auth.login(invitation.email, password);
    expect(login).toMatchObject({ user: { id, isTestAccount: true } });
    expect((await service.directory(owner, { limit: 50, search: invitation.email })).items).toEqual(
      [],
    );
    await service.updateStatus(owner, id, { status: 'suspended', reason: 'Test completed.' });
    await expect(auth.login(invitation.email, password)).rejects.toBeDefined();
  });

  afterAll(async () => {
    await prisma.roleAssignment.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
