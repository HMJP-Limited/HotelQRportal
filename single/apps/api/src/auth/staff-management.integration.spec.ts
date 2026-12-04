import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StaffDirectoryOptionsController } from '../admin/staff-directory-options.controller.js';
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
      new ConfigService({
        hotel: { brandName: 'Lifecycle Hotel' },
        staff: { publicOrigin: 'https://staff.example.invalid' },
      }),
      new AuditService(prisma),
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
      department: 'Food and beverage',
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
      service.acceptCredential(rawToken, 'Correct horse battery staple!'),
    ).resolves.toEqual({ completed: true, purpose: 'invite', mfaEnrollmentRequired: false });
    await expect(
      service.acceptCredential(rawToken, 'Another secure staff passphrase!'),
    ).rejects.toMatchObject({ status: 401 });
    const activated = await prisma.user.findUniqueOrThrow({ where: { id: invitation.user.id } });
    expect(activated.status).toBe('active');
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
    const resetToken = new URLSearchParams(new URL(reset.resetUrl).hash.slice(1)).get('token')!;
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

  afterAll(async () => {
    await prisma.roleAssignment.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
