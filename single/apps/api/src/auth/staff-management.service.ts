import { MFA_ROLES } from './mfa-policy.js';
import { teamScope } from './team-scope.js';
import { reportingRoles } from '../manager/oversight-access.js';
import { lockBadgeOwner, saveBadgePin, validateBadgePin } from './badge-credentials.js';
import { Redis } from 'ioredis';
import { CreateStaffInvitationSchema, StaffRoleSchema } from '@hotelqr/contracts';
import { z } from 'zod';
import { readStaffTimeouts } from './staff-timeouts.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, Prisma } from '@prisma/client';
import type {
  AcceptStaffCredential,
  CreateStaffInvitation,
  StaffDirectoryQuery,
  UpdateStaffProfile,
  UpdateStaffStatus,
} from '@hotelqr/contracts';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import sharp from 'sharp';
import { authLookupDigest } from './auth-digest.js';
import { hashPassword, verifyPassword } from './password.js';

import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { StaffInvitationMail } from './staff-invitation-mail.js';

type CredentialPurpose = 'invite' | 'reset' | 'pin';

@Injectable()
export class StaffManagementService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(StaffInvitationMail) private readonly credentialMail: Pick<StaffInvitationMail, 'send'>,
    private readonly phones: PhoneEncryptionService,
  ) {}

  async directory(actor: StaffUserData, query: StaffDirectoryQuery) {
    const visiblePropertyIds = await this.visiblePropertyIds(actor);
    if (query.propertyId && !visiblePropertyIds.includes(query.propertyId)) {
      throw new ForbiddenException('The selected property is outside your administration scope');
    }
    const propertyIds = query.propertyId ? [query.propertyId] : visiblePropertyIds;
    const search = query.search?.trim();
    const administrationBoundary: Prisma.UserWhereInput = {
      isTestAccount: false,
      AND: [
        {
          OR: [
            { propertyId: { in: propertyIds } },
            { roleAssignments: { some: { propertyId: { in: propertyIds } } } },
          ],
        },
        { OR: [{ propertyId: null }, { propertyId: { in: visiblePropertyIds } }] },
        {
          OR: [
            { staffDirectoryPropertyId: null },
            { staffDirectoryPropertyId: { in: visiblePropertyIds } },
          ],
        },
        { roleAssignments: { none: { propertyId: { notIn: visiblePropertyIds } } } },
      ],
    };
    const where: Prisma.UserWhereInput = {
      AND: [
        administrationBoundary,
        ...(search
          ? [
              {
                OR: [
                  { name: { contains: search, mode: 'insensitive' as const } },
                  { email: { contains: search, mode: 'insensitive' as const } },
                  { employeeNumber: { contains: search, mode: 'insensitive' as const } },
                  { jobTitle: { contains: search, mode: 'insensitive' as const } },
                  { department: { contains: search, mode: 'insensitive' as const } },
                ],
              },
            ]
          : []),
      ],
      ...(query.status ? { status: query.status } : {}),
      ...(query.role
        ? { roleAssignments: { some: { propertyId: { in: propertyIds }, role: query.role } } }
        : {}),
    };
    const [records, totals] = await Promise.all([
      this.prisma.user.findMany({
        where,
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
        select: {
          id: true,
          propertyId: true,
          email: true,
          name: true,
          staffDirectoryPropertyId: true,
          staffPhoneEnc: true,
          employeeNumber: true,
          jobTitle: true,
          department: true,
          employmentType: true,
          photoDataUrl: true,
          scimExternalId: true,
          ssoIssuer: true,
          status: true,
          invitedAt: true,
          credentialTokens: {
            where: { purpose: 'invite' },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { expiresAt: true, consumedAt: true, revokedAt: true },
          },
          activatedAt: true,
          suspendedAt: true,
          deactivatedAt: true,
          lastAuthenticatedAt: true,
          createdAt: true,
          updatedAt: true,
          property: { select: { id: true, name: true } },
          roleAssignments: {
            where: { propertyId: { in: propertyIds } },
            include: {
              property: { select: { id: true, name: true } },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          _count: { select: { passkeys: true, badges: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.user.groupBy({
        by: ['status'],
        where: administrationBoundary,
        _count: { _all: true },
      }),
    ]);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    // A proposed role is display-only. It must never enter an authorization check.
    const unassigned = items.filter((u) => !u.roleAssignments.length).map((u) => u.id);
    const proposals = unassigned.length
      ? await this.prisma.auditLog.findMany({
          where: {
            propertyId: { in: propertyIds },
            action: 'staff.invitation.issued',
            targetType: 'user',
            targetId: { in: unassigned },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          distinct: ['targetId'],
          select: { targetId: true, after: true },
        })
      : [];
    const intended = new Map(
      proposals.map((row) => {
        const proposal = z
          .object({ outletId: z.literal('unassigned'), role: StaffRoleSchema })
          .safeParse(row.after);
        return [row.targetId, proposal.data?.role];
      }),
    );
    return {
      items: items.map(
        ({ staffPhoneEnc, scimExternalId, credentialTokens: [latest], ...record }) => ({
          managedEmail: !!scimExternalId || !!record.ssoIssuer,
          editableInvitation:
            record.status === 'invited' && !record.activatedAt && !!latest && !latest.consumedAt,
          revokedInvitationAt:
            record.status === 'invited' && !record.activatedAt && latest && !latest.consumedAt
              ? latest.revokedAt
              : null,
          pendingInvitationExpiresAt:
            record.status === 'invited' &&
            !record.activatedAt &&
            latest &&
            !latest.consumedAt &&
            !latest.revokedAt &&
            latest.expiresAt > new Date()
              ? latest.expiresAt
              : null,
          ...record,
          intendedRole: intended.get(record.id),
          phoneNumber: staffPhoneEnc ? this.phones.decrypt(staffPhoneEnc) : null,
        }),
      ),
      nextCursor: hasNextPage ? (items.at(-1)?.id ?? null) : null,
      totals: Object.fromEntries(totals.map((entry) => [entry.status, entry._count._all])),
    };
  }

  // Prepared recipients are short-lived, property-bound and carry no credentials.
  // The owner submits each via the normal MFA-protected, create-only invitation endpoint.
  private queueConnection() {
    return new Redis(this.config.getOrThrow<string>('valkey.url'), {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      commandTimeout: 3000,
      lazyConnect: true,
    });
  }

  private async parseQueue(propertyId: string, raw: string) {
    const rows = z
      .array(CreateStaffInvitationSchema.strict())
      .min(1)
      .max(100)
      .parse(JSON.parse(raw));
    const { policy } = await readStaffTimeouts(this.prisma, propertyId);
    if (
      rows.some(
        (row) =>
          row.propertyId !== propertyId ||
          row.role === 'group_admin' ||
          row.role === 'property_admin' ||
          (row.outletId !== null && row.outletId !== 'unassigned') ||
          row.expiresInHours !== policy.inviteHours,
      ) ||
      new Set(rows.map((r) => r.email)).size !== rows.length
    )
      throw new ConflictException('Check the prepared invitation scopes and validity.');
    return rows;
  }

  async invitationQueue(actor: StaffUserData, propertyId: string) {
    await this.assertPropertyScope(actor, propertyId);
    const cache = this.queueConnection();
    try {
      const raw = await cache.get('staff:invitation-queue:v1:' + propertyId);
      if (!raw) return [];
      const rows = await this.parseQueue(propertyId, raw);
      const known = await this.prisma.user.findMany({
        where: { propertyId, email: { in: rows.map((r) => r.email), mode: 'insensitive' } },
        select: { email: true },
      });
      return rows.filter((row) => !known.some((u) => u.email.toLowerCase() === row.email));
    } finally {
      cache.disconnect();
    }
  }

  async sendInvitationDraft(actor: StaffUserData, propertyId: string, row: CreateStaffInvitation) {
    await this.assertPropertyScope(actor, propertyId);
    if (
      !actor.roles.some((r) => r.role === 'group_admin' && !r.outletId) ||
      row.propertyId !== propertyId
    )
      throw new ForbiddenException();
    // Claim the reviewed version. Old browser tabs must never send a deleted or corrected draft.
    await this.updateQueue(propertyId, row.email, { row, newEmail: null });
    const { delivery } = await this.invite(actor, row, true);
    return { delivery };
  }

  async editInvitationDraft(
    actor: StaffUserData,
    propertyId: string,
    edit: { row: CreateStaffInvitation; newEmail: string | null },
  ) {
    await this.assertPropertyScope(actor, propertyId);
    if (
      !actor.roles.some((r) => r.role === 'group_admin' && !r.outletId) ||
      edit.row.propertyId !== propertyId
    )
      throw new ForbiddenException();
    await this.updateQueue(propertyId, edit.row.email, edit);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: edit.newEmail ? 'staff.invitation.draft_corrected' : 'staff.invitation.draft_deleted',
      targetType: 'property',
      targetId: propertyId,
      after: { addressHash: digest(edit.newEmail ?? edit.row.email) },
    });
    return { updated: true };
  }

  // A sent batch row is hidden by email. Discard it before releasing its address
  // so correcting or deleting an issued invitation cannot put it back in the batch.
  private async updateQueue(
    propertyId: string,
    email: string,
    edit?: { row: CreateStaffInvitation; newEmail: string | null },
  ) {
    const cache = this.queueConnection();
    const key = 'staff:invitation-queue:v1:' + propertyId;
    const stale = () =>
      new ConflictException('The invitation batch changed. Refresh Staff Management.');
    try {
      await cache.watch(key);
      const raw = await cache.get(key);
      if (!raw) {
        if (edit) throw stale();
        return;
      }
      // Removing a hidden, already issued row must not depend on the current timeout.
      const rows = edit
        ? await this.parseQueue(propertyId, raw)
        : z.array(CreateStaffInvitationSchema.strict()).parse(JSON.parse(raw));
      const index = rows.findIndex((row) => row.email === email);
      if (index < 0) {
        if (edit) throw stale();
        return;
      }
      if (
        edit &&
        (JSON.stringify(rows[index]) !== JSON.stringify(edit.row) ||
          (await this.prisma.user.count({ where: { propertyId, email } })))
      )
        throw stale();
      if (edit?.newEmail) {
        if (
          rows.some((row) => row.email === edit.newEmail) ||
          (await this.prisma.user.count({
            where: { email: { equals: edit.newEmail, mode: 'insensitive' } },
          }))
        )
          throw new ConflictException('This email is already in use.');
        rows[index].email = edit.newEmail;
      } else rows.splice(index, 1);
      const tx = cache.multi();
      if (rows.length) tx.set(key, JSON.stringify(rows), 'KEEPTTL');
      else tx.del(key);
      const result = await tx.exec();
      if (!result || result[0][0]) throw stale();
    } finally {
      cache.disconnect();
    }
  }

  async invite(actor: StaffUserData, input: CreateStaffInvitation, createOnly = false) {
    await this.assertPropertyScope(actor, input.propertyId);
    this.assertRoleGrant(actor, input.role);
    return this.issueInvitation(actor, input, createOnly);
  }

  async inviteTeamMember(actor: StaffUserData, input: CreateStaffInvitation, testing = false) {
    if (actor.lockedStation) throw new ForbiddenException();
    const { roles } = await reportingRoles(this.prisma, actor, input.propertyId);
    teamScope(roles, input.propertyId, testing).checkGrant(input.role, input.outletId ?? null);
    if (input.outletId === 'unassigned') throw new ForbiddenException();
    const { delivery } = await this.issueInvitation(actor, input, true, testing);
    return { delivery };
  }

  private async issueInvitation(
    actor: StaffUserData,
    input: CreateStaffInvitation,
    createOnly: boolean,
    testing = false,
  ) {
    if (input.role === 'front_desk' && input.outletId && input.outletId !== 'unassigned')
      throw new BadRequestException('Front Desk must be assigned to the property for Reception.');
    if (input.role === 'group_admin' && input.outletId)
      throw new BadRequestException('Hotel super admin access must cover the property');
    const outletId = input.outletId ?? null;
    if (outletId !== 'unassigned') await this.assertOutlet(input.propertyId, outletId);
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
      include: { roleAssignments: true },
    });
    if (existing && (existing.isTestAccount || createOnly || existing.status !== 'invited')) {
      throw new ConflictException('A staff identity already uses this email address');
    }
    if (existing) await this.assertCanAdministerUser(actor, existing.id);
    const now = new Date();
    const { policy } = await readStaffTimeouts(this.prisma, input.propertyId);
    const { user, credential } = await this.prisma
      .$transaction(async (tx) => {
        const target = existing
          ? await tx.user.update({
              where: { id: existing.id, status: 'invited' },
              data: {
                propertyId: input.propertyId,
                name: input.name,
                employeeNumber: input.employeeNumber ?? null,
                jobTitle: input.jobTitle ?? null,
                department: input.department ?? null,
                employmentType: input.employmentType,
                invitedAt: now,
              },
            })
          : await tx.user.create({
              data: {
                propertyId: input.propertyId,
                email,
                isTestAccount: testing,
                name: input.name,
                employeeNumber: input.employeeNumber ?? null,
                jobTitle: input.jobTitle ?? null,
                department: input.department ?? null,
                employmentType: input.employmentType,
                status: 'invited',
                invitedAt: now,
              },
            });
        // Reissuing an unaccepted invitation replaces the initial grant instead of accumulating
        // stale privileges from earlier drafts.
        if (existing) await tx.roleAssignment.deleteMany({ where: { userId: target.id } });
        if (outletId !== 'unassigned')
          await tx.roleAssignment.create({
            data: {
              userId: target.id,
              propertyId: input.propertyId,
              role: input.role,
              outletId,
              scope: input.outletId ? 'outlet' : 'property',
            },
          });
        const credential = await this.storeCredential(
          tx,
          target.id,
          'invite',
          Math.min(input.expiresInHours ?? Infinity, policy.inviteHours),
          actor.id,
        );
        return { user: target, credential };
      })
      .catch(handleDirectoryAssignmentError);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: input.propertyId,
      action: testing ? 'staff.test.invitation.issued' : 'staff.invitation.issued',
      targetType: 'user',
      targetId: user.id,
      after: {
        email,
        role: input.role,
        outletId: input.outletId ?? null,
        expiresAt: credential.expiresAt.toISOString(),
      },
    });
    const delivery = await this.credentialMail.send(
      input.propertyId,
      email,
      user.name,
      credential.url,
      credential.expiresAt,
      'staff.invitation',
      credential.id,
    );
    return {
      user: { id: user.id, email: user.email, name: user.name, status: user.status },
      activationUrl: credential.url,
      expiresAt: credential.expiresAt,
      delivery,
    };
  }

  async changeSignInEmail(
    actor: StaffUserData,
    userId: string,
    input: { propertyId: string; email: string; newEmail: string; updatedAt: string },
  ) {
    const { propertyId, email, newEmail, updatedAt } = input;
    if (!actor.roles.some((role) => role.role === 'group_admin' && !role.outletId))
      throw new ForbiddenException();
    await this.assertPropertyScope(actor, propertyId);
    const target = await this.assertCanAdministerUser(actor, userId);
    if (
      (target.propertyId ??
        target.staffDirectoryPropertyId ??
        target.roleAssignments[0]?.propertyId) !== propertyId
    )
      throw new ForbiddenException('Staff member outside this property.');
    if (target.ssoIssuer || target.scimExternalId)
      throw new ConflictException('Update this address through the connected identity provider.');
    if (email.toLowerCase() === newEmail)
      throw new BadRequestException('Enter a different email address.');
    const now = new Date();
    await this.prisma
      .$transaction(async (tx) => {
        if (await tx.user.count({ where: { email: { equals: newEmail, mode: 'insensitive' } } }))
          throw new ConflictException('This email is already in use.');
        const changed = await tx.user.updateMany({
          where: {
            id: userId,
            propertyId: target.propertyId,
            status: 'active',
            email,
            updatedAt: new Date(updatedAt),
            ssoIssuer: null,
            scimExternalId: null,
          },
          data: { email: newEmail, authVersion: { increment: 1 } },
        });
        if (!changed.count)
          throw new ConflictException(
            'The account changed or is no longer active. Refresh Staff Management.',
          );
        await tx.staffRefreshSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.staffCredentialToken.updateMany({
          where: { userId, consumedAt: null, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.staffAuthChallenge.deleteMany({ where: { userId } });
        await tx.mcpGrant.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId,
            action: 'staff.email.changed',
            targetType: 'user',
            targetId: userId,
            before: { addressHash: digest(email) },
            after: { addressHash: digest(newEmail), sessionsRevoked: true },
          },
        });
      })
      .catch(handleEmailConflict);
    return { email: newEmail, sessionsRevoked: true };
  }

  async replaceInvitation(
    operation: 'resend' | 'reissue' | 'correct' | 'delete',
    actor: StaffUserData,
    userId: string,
    expected: { propertyId: string; invitedAt: string; email: string; newEmail?: string },
  ) {
    if (!actor.roles.some((role) => role.role === 'group_admin' && !role.outletId))
      throw new ForbiddenException('Only a Super Admin can replace invitations.');
    const { propertyId } = expected;
    await this.assertPropertyScope(actor, propertyId);
    const target = await this.assertCanAdministerUser(actor, userId);
    if (
      target.propertyId !== propertyId ||
      (target.staffDirectoryPropertyId && target.staffDirectoryPropertyId !== propertyId) ||
      target.roleAssignments.some((role) => role.propertyId !== propertyId)
    )
      throw new ForbiddenException('Invitation outside this property.');
    const recipient = operation === 'correct' ? expected.newEmail : expected.email;
    if (!recipient || (operation === 'correct' && recipient === expected.email.toLowerCase()))
      throw new BadRequestException('Enter a different email address.');
    if (operation === 'correct' || operation === 'delete') {
      if (
        target.status !== 'invited' ||
        target.activatedAt ||
        target.email !== expected.email ||
        target.invitedAt?.toISOString() !== expected.invitedAt
      )
        throw new ConflictException('Invitation changed. Refresh Staff Management.');
      await this.updateQueue(propertyId, expected.email);
    }
    if (operation === 'resend' || operation === 'reissue') {
      const channel = await this.prisma.reportEmailChannel.findUnique({
        where: { propertyId },
        select: { enabled: true, testedAt: true, testedRevision: true, revision: true },
      });
      if (!channel?.enabled || !channel.testedAt || channel.testedRevision !== channel.revision)
        throw new ConflictException('Verify the hotel email channel before sending.');
    }
    const { policy } = await readStaffTimeouts(this.prisma, propertyId);
    const credential = await this.prisma
      .$transaction(async (tx) => {
        // Claim exactly the version reviewed. Never rebuild the profile or access grants.
        const now = new Date();
        const stale = () =>
          new ConflictException(
            'This invitation changed or is no longer eligible. Refresh Staff Management.',
          );
        if (
          operation === 'correct' &&
          (await tx.user.count({ where: { email: { equals: recipient, mode: 'insensitive' } } }))
        )
          throw new ConflictException('This email is already in use.');
        const claimed = await tx.user.updateMany({
          where: {
            id: userId,
            propertyId,
            email: expected.email,
            status: 'invited',
            roleAssignments: { none: { propertyId: { not: propertyId } } },
            OR: [{ staffDirectoryPropertyId: null }, { staffDirectoryPropertyId: propertyId }],
            lastAuthenticatedAt: null,
            passwordHash: null,
            scimExternalId: null,
            ssoSubject: null,
            credentialTokens: { none: { purpose: 'invite', consumedAt: { not: null } } },
            activatedAt: null,
            invitedAt: new Date(expected.invitedAt),
          },
          data: { invitedAt: now, email: recipient },
        });
        if (!claimed.count) throw stale();
        const current = await tx.staffCredentialToken.findFirst({
          where: { userId, purpose: 'invite' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, consumedAt: true, revokedAt: true },
        });
        if (!current || current.consumedAt) throw stale();
        if (operation === 'delete') {
          // Only an unused, invitation-only identity can be removed. Keep ledger and audit history.
          await tx.roleAssignment.deleteMany({ where: { userId, propertyId } });
          const removed = await tx.user.deleteMany({
            where: {
              id: userId,
              status: 'invited',
              activatedAt: null,
              badges: { none: {} },
              passkeys: { none: {} },
              refreshSessions: { none: {} },
              reportRecipients: { none: {} },
              reportNotifications: { none: {} },
              staffShifts: { none: {} },
              mfaSecret: null,
              credentialTokens: {
                none: { OR: [{ purpose: { not: 'invite' } }, { consumedAt: { not: null } }] },
              },
            },
          });
          if (!removed.count) throw stale();
          await tx.auditLog.create({
            data: {
              actorId: actor.id,
              actorType: 'staff',
              propertyId,
              action: 'staff.invitation.deleted',
              targetType: 'user',
              targetId: userId,
              after: { addressHash: digest(expected.email) },
            },
          });
          return null;
        }
        if (operation === 'reissue') {
          // A revoked link stays revoked. Only the latest invitation can be replaced.
          if (
            !current.revokedAt ||
            (await tx.staffCredentialToken.count({
              where: { userId, purpose: 'invite', consumedAt: null, revokedAt: null },
            }))
          )
            throw stale();
        } else if (operation === 'resend') {
          const replaced = await tx.staffCredentialToken.updateMany({
            // An expired invitation may be replaced, never redeemed. Claiming the
            // reviewed invitedAt above also prevents concurrent duplicate sends.
            where: { id: current.id, consumedAt: null, revokedAt: null },
            data: { revokedAt: now },
          });
          if (!replaced.count) throw stale();
        }
        const link = await this.storeCredential(tx, userId, 'invite', policy.inviteHours, actor.id);
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId,
            action:
              operation === 'correct'
                ? 'staff.invitation.email_corrected'
                : operation === 'reissue'
                  ? 'staff.invitation.reissued'
                  : 'staff.invitation.resent',
            targetType: 'user',
            targetId: userId,
            after: {
              expiresAt: link.expiresAt.toISOString(),
              ...(operation === 'correct'
                ? { previousAddressHash: digest(expected.email), addressHash: digest(recipient) }
                : {}),
            },
          },
        });
        return link;
      })
      .catch((error) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003')
          throw new ConflictException(
            'This staff record has linked activity and cannot be deleted.',
          );
        return handleEmailConflict(error);
      });
    if (!credential) return { deleted: true };
    const delivery = await this.credentialMail.send(
      propertyId,
      recipient,
      target.name,
      credential.url,
      credential.expiresAt,
      'staff.invitation',
      credential.id,
    );
    return { delivery, expiresAt: credential.expiresAt };
  }

  private async badgeEnabled(propertyId: string | null) {
    const policy =
      propertyId &&
      (await this.prisma.staffAccessConfig.findUnique({
        where: { propertyId },
        select: { badgeEnabled: true },
      }));
    return (
      !!propertyId &&
      ((policy && policy.badgeEnabled) ??
        this.config.get<boolean>('staff.badgeAuthEnabled') ??
        false)
    );
  }

  async sendBadgeSetup(actor: StaffUserData, userId: string, propertyId: string) {
    const user = await this.assertCanAdministerUser(actor, userId);
    if (
      !actor.roles.some((r) => r.role === 'group_admin' && !r.outletId) ||
      user.propertyId !== propertyId ||
      user.status !== 'active' ||
      !(await this.badgeEnabled(propertyId))
    )
      throw new ForbiddenException('Select an active staff member with badge access.');
    const link = await this.prisma.$transaction(async (tx) => {
      const current = await lockBadgeOwner(tx, userId);
      if (current.email !== user.email || current.propertyId !== propertyId)
        throw new ConflictException('Staff details changed. Refresh and try again.');
      const credential = await this.storeCredential(tx, userId, 'pin', 1, actor.id);
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'staff.badge_pin.requested',
          targetType: 'user',
          targetId: userId,
        },
      });
      return credential;
    });
    const delivery = await this.credentialMail.send(
      propertyId,
      user.email,
      user.name,
      link.url,
      link.expiresAt,
      'staff.badge_pin',
    );
    // Do not lock a working card on a delivery error. Only the latest, still
    // unclaimed link may suspend sign-in, even if mail callbacks arrive out of order.
    await this.prisma.$transaction(async (tx) => {
      const current = await lockBadgeOwner(tx, userId);
      const where = { id: link.id, userId, consumedAt: null, revokedAt: null };
      if (
        delivery !== 'email_accepted' ||
        current.propertyId !== propertyId ||
        current.email !== user.email
      ) {
        await tx.staffCredentialToken.updateMany({ where, data: { revokedAt: new Date() } });
      } else if (
        await tx.staffCredentialToken.findFirst({
          where: { ...where, expiresAt: { gt: new Date() } },
        })
      ) {
        await saveBadgePin(tx, userId, null);
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'staff.badge_pin.delivery',
          targetType: 'user',
          targetId: userId,
          after: { delivery },
        },
      });
    });
    return { delivery, expiresAt: link.expiresAt };
  }

  async completeBadgeSetup(token: string, pin: string) {
    const credential = await this.validCredential(token);
    const { userId, user } = credential;
    if (
      credential.purpose !== 'pin' ||
      user.status !== 'active' ||
      !(await this.badgeEnabled(user.propertyId))
    )
      throw new UnauthorizedException('Badge setup link is invalid or expired.');
    validateBadgePin(pin);
    const hash = await hashPassword(pin);
    await this.prisma.$transaction(async (tx) => {
      const current = await lockBadgeOwner(tx, userId);
      if (current.email !== user.email || current.propertyId !== user.propertyId)
        throw new UnauthorizedException('Request a new badge setup link.');
      const now = new Date();
      const claimed = await tx.staffCredentialToken.updateMany({
        where: {
          id: credential.id,
          userId,
          purpose: 'pin',
          revokedAt: null,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1)
        throw new UnauthorizedException('Badge setup link is invalid or expired.');
      await saveBadgePin(tx, userId, hash);
      await tx.auditLog.create({
        data: {
          actorId: userId,
          actorType: 'staff',
          propertyId: user.propertyId,
          action: 'staff.badge_pin.completed',
          targetType: 'user',
          targetId: userId,
        },
      });
    });
    return { completed: true };
  }

  async inspectCredential(token: string) {
    const credential = await this.validCredential(token);
    const user = credential.user;
    const directoryId = user.staffDirectoryPropertyId ?? user.propertyId;
    let profile;
    if (credential.purpose === 'invite') {
      const [departments, jobTitles] = directoryId
        ? await Promise.all([
            this.prisma.staffDepartment.findMany({
              where: { propertyId: directoryId },
              select: { name: true },
              orderBy: { name: 'asc' },
            }),
            this.prisma.staffJobTitle.findMany({
              where: { propertyId: directoryId },
              select: { name: true },
              orderBy: { name: 'asc' },
            }),
          ])
        : [[], []];
      profile = {
        employeeNumber: user.employeeNumber,
        department: user.department,
        jobTitle: user.jobTitle,
        departments: departments.map((d) => d.name),
        jobTitles: jobTitles.map((t) => t.name),
      };
    }
    return {
      ...(profile ? { profile, badgePinRequired: await this.badgeEnabled(user.propertyId) } : {}),
      purpose: credential.purpose,
      email: credential.user.email,
      name: credential.user.name,
      expiresAt: credential.expiresAt,
      hotelName: this.config.get<string>('hotel.brandName') ?? 'HotelQR',
    };
  }

  async acceptCredential(
    token: string,
    password: string,
    profile?: AcceptStaffCredential['profile'],
    badgePin?: string,
  ) {
    this.assertPassword(password);
    const credential = await this.validCredential(token);
    if (credential.purpose === 'pin')
      throw new UnauthorizedException('Use this link for badge PIN setup only.');
    const requirePin =
      credential.purpose === 'invite' && (await this.badgeEnabled(credential.user.propertyId));
    if (requirePin) validateBadgePin(badgePin ?? '');
    if (!requirePin && badgePin !== undefined)
      throw new BadRequestException('Reopen the link to check your sign-in options.');
    const badgeHash = requirePin ? await hashPassword(badgePin!) : null;
    if (profile && credential.purpose !== 'invite')
      throw new BadRequestException('Profile details are only accepted on invitations.');
    if (password.toLowerCase().includes(credential.user.email.split('@')[0]!.toLowerCase())) {
      throw new BadRequestException('Password must not contain the email account name');
    }
    if (credential.purpose === 'invite' && credential.user.status !== 'invited') {
      throw new UnauthorizedException('Invitation is no longer valid');
    }
    if (credential.purpose === 'reset' && credential.user.status !== 'active') {
      throw new UnauthorizedException('Password reset is no longer valid');
    }
    const now = new Date();
    const claimed = await this.prisma
      .$transaction(async (tx) => {
        const consumed = await tx.staffCredentialToken.updateMany({
          where: {
            id: credential.id,
            consumedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) return false;
        await tx.staffCredentialToken.updateMany({
          where: {
            userId: credential.userId,
            id: { not: credential.id },
            consumedAt: null,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        await tx.staffRefreshSession.updateMany({
          where: { userId: credential.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.staffAuthThrottle.deleteMany({
          where: {
            principalHash: await authLookupDigest(
              `password:${credential.user.email.toLowerCase()}`,
            ),
          },
        });
        const activated = await tx.user.update({
          where: { id: credential.userId },
          select: { employeeNumber: true, department: true, jobTitle: true },
          data: {
            ...(profile ? { name: profile.name } : {}),
            staffPhoneEnc: profile?.phoneNumber
              ? this.phones.encrypt(profile.phoneNumber)
              : undefined,
            passwordHash: await hashPassword(password),
            authVersion: { increment: 1 },
            ...(credential.purpose === 'invite'
              ? { status: 'active', activatedAt: now, suspendedAt: null, deactivatedAt: null }
              : {}),
          },
        });
        if (badgeHash) await saveBadgePin(tx, credential.userId, badgeHash);
        if (profile) {
          const missing: Pick<
            Prisma.UserUncheckedUpdateInput,
            'employeeNumber' | 'department' | 'jobTitle'
          > = {};
          for (const field of ['employeeNumber', 'department', 'jobTitle'] as const) {
            if (!activated[field] && profile[field]) missing[field] = profile[field];
          }
          if (Object.keys(missing).length)
            await tx.user.update({ where: { id: credential.userId }, data: missing });
        }
        return true;
      })
      .catch(handleDirectoryAssignmentError);
    if (!claimed) throw new UnauthorizedException('Credential link was already used');
    const privileged = credential.user.roleAssignments.some((role) => MFA_ROLES.has(role.role));
    await this.audit.log({
      actorId: credential.userId,
      actorType: credential.purpose === 'invite' ? 'staff_invitation' : 'staff_password_reset',
      propertyId: credential.user.propertyId ?? undefined,
      action:
        credential.purpose === 'invite'
          ? 'staff.invitation.accepted'
          : 'staff.password_reset.completed',
      targetType: 'user',
      targetId: credential.userId,
    });
    if (credential.purpose === 'invite' && credential.user.propertyId)
      await this.sendStaffNotice(
        credential.user.propertyId,
        credential.user.email,
        profile?.name ?? credential.user.name,
        'staff.welcome',
        credential.id,
      );
    return {
      completed: true,
      purpose: credential.purpose,
      mfaEnrollmentRequired: privileged,
      ...(credential.user.roleAssignments.length ? {} : { awaitingAssignment: true }),
    };
  }

  async sendStaffNotice(
    propertyId: string,
    email: string,
    name: string,
    event: 'staff.welcome' | 'staff.badge_issued',
    invitationId?: string,
  ) {
    try {
      const path = event === 'staff.welcome' ? '/login' : '/security#security-cards';
      return await this.credentialMail.send(
        propertyId,
        email,
        name,
        this.staffOrigin() + path,
        new Date(),
        event,
        invitationId,
      );
    } catch {
      return 'email_unavailable' as const;
    }
  }

  async updateProfile(actor: StaffUserData, userId: string, input: UpdateStaffProfile) {
    const current = await this.assertCanAdministerUser(actor, userId);
    if (input.photoDataUrl) {
      try {
        const encoded = input.photoDataUrl.split(',')[1]!;
        const photo = await sharp(Buffer.from(encoded, 'base64'), { limitInputPixels: 12_000_000 })
          .rotate()
          .resize(480, 600, { fit: 'cover' })
          .jpeg({ quality: 82 })
          .toBuffer();
        input = { ...input, photoDataUrl: `data:image/jpeg;base64,${photo.toString('base64')}` };
      } catch {
        throw new BadRequestException('Upload a valid JPEG or PNG staff portrait');
      }
    }
    const { phoneNumber, ...profile } = input;
    const updated = await this.prisma.user
      .update({
        where: { id: userId },
        data: {
          ...profile,
          staffPhoneEnc: phoneNumber ? this.phones.encrypt(phoneNumber) : phoneNumber,
          employeeNumber: input.employeeNumber === undefined ? undefined : input.employeeNumber,
          jobTitle: input.jobTitle === undefined ? undefined : input.jobTitle,
          department: input.department === undefined ? undefined : input.department,
        },
        select: {
          id: true,
          name: true,
          email: true,
          employeeNumber: true,
          jobTitle: true,
          department: true,
          employmentType: true,
          status: true,
          updatedAt: true,
        },
      })
      .catch(handleDirectoryAssignmentError);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: current.propertyId ?? undefined,
      action: 'staff.profile.updated',
      targetType: 'user',
      targetId: userId,
      before: {
        name: current.name,
        employeeNumber: current.employeeNumber,
        jobTitle: current.jobTitle,
        department: current.department,
        employmentType: current.employmentType,
      },
      after: updated,
    });
    return updated;
  }

  async unlinkSso(actor: StaffUserData, userId: string, reason: string) {
    const target = await this.assertCanAdministerUser(actor, userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { ssoIssuer: null, ssoSubject: null, authVersion: { increment: 1 } },
      });
      await tx.ssoLoginAttempt.deleteMany({ where: { userId } });
      await tx.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId: target.propertyId,
          action: 'staff.sso.identity_unlinked',
          targetType: 'user',
          targetId: userId,
          reason,
          before: { issuer: target.ssoIssuer },
        },
      });
    });
    return { unlinked: true, sessionsRevoked: true };
  }

  async updateStatus(actor: StaffUserData, userId: string, input: UpdateStaffStatus) {
    if (actor.id === userId && input.status !== 'active') {
      throw new ForbiddenException('You cannot suspend or deactivate your own account');
    }
    const target = await this.assertCanAdministerUser(actor, userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
      if (input.status !== 'active') await this.assertAdminContinuity(target.id, tx);
      await applyStaffStatus(tx, target, input.status);
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: target.propertyId ?? undefined,
      action: `staff.status.${input.status}`,
      targetType: 'user',
      targetId: userId,
      before: { status: target.status },
      after: { status: input.status, reason: input.reason },
    });
    return { id: userId, status: input.status, sessionsRevoked: input.status !== 'active' };
  }

  async issuePasswordReset(
    actor: StaffUserData,
    userId: string,
    expiresInHours: number | undefined,
    reason: string,
  ) {
    const target = await this.assertCanAdministerUser(actor, userId);
    if (target.status !== 'active') {
      throw new BadRequestException('Only active staff can receive a password reset link');
    }
    const propertyId =
      target.propertyId ?? target.staffDirectoryPropertyId ?? target.roleAssignments[0]?.propertyId;
    if (!propertyId) throw new BadRequestException('Staff account has no property');
    const { policy } = await readStaffTimeouts(this.prisma, propertyId);
    const credential = await this.prisma.$transaction(async (tx) => {
      // Serialize requests for this account and reject stale status or email changes.
      const updated = await tx.user.updateMany({
        where: {
          id: userId,
          status: 'active',
          email: target.email,
          authVersion: target.authVersion,
          propertyId: target.propertyId,
        },
        data: { authVersion: { increment: 1 } },
      });
      if (!updated.count)
        throw new ConflictException('Staff account changed. Refresh before issuing a reset.');
      const link = await this.storeCredential(
        tx,
        userId,
        'reset',
        Math.min(expiresInHours ?? Infinity, policy.resetHours),
        actor.id,
      );
      await tx.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'staff.password_reset.issued',
          targetType: 'user',
          targetId: userId,
          after: { reason, expiresAt: link.expiresAt.toISOString() },
        },
      });
      return link;
    });
    const delivery = await this.credentialMail.send(
      propertyId,
      target.email,
      target.name,
      credential.url,
      credential.expiresAt,
      'staff.password_reset',
    );
    return {
      // A one-time private handoff is only needed if the provider didn't acknowledge the email.
      resetUrl: delivery === 'email_accepted' ? undefined : credential.url,
      expiresAt: credential.expiresAt,
      delivery,
      sessionsRevoked: true,
    };
  }

  async listSessions(actor: StaffUserData, userId: string) {
    await this.assertCanAdministerUser(actor, userId);
    return this.activeSessions(userId);
  }

  listOwnSessions(userId: string) {
    return this.activeSessions(userId);
  }

  async revokeOwnSessions(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active') throw new UnauthorizedException('User not active');
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { authVersion: { increment: 1 } },
      }),
      this.prisma.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log({
      actorId: userId,
      actorType: 'staff',
      propertyId: user.propertyId ?? undefined,
      action: 'staff.sessions.self_revoked',
      targetType: 'user',
      targetId: userId,
      after: { revokedRows: revoked.count },
    });
    return { revoked: revoked.count };
  }

  async revokeSessions(actor: StaffUserData, userId: string, reason: string) {
    const target = await this.assertCanAdministerUser(actor, userId);
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { authVersion: { increment: 1 } },
      }),
      this.prisma.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: target.propertyId ?? undefined,
      action: 'staff.sessions.revoked',
      targetType: 'user',
      targetId: userId,
      after: { reason, revokedRows: revoked.count },
    });
    return { revoked: revoked.count };
  }

  async changePassword(userId: string, currentPassword: string, nextPassword: string) {
    this.assertPassword(nextPassword);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (
      !user?.passwordHash ||
      user.status !== 'active' ||
      !(await verifyPassword(currentPassword, user.passwordHash))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (nextPassword.toLowerCase().includes(user.email.split('@')[0]!.toLowerCase())) {
      throw new BadRequestException('Password must not contain the email account name');
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: await hashPassword(nextPassword), authVersion: { increment: 1 } },
      }),
      this.prisma.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    await this.audit.log({
      actorId: userId,
      actorType: 'staff',
      propertyId: user.propertyId ?? undefined,
      action: 'staff.password.changed',
      targetType: 'user',
      targetId: userId,
    });
    return { changed: true, sessionsRevoked: true };
  }

  async resetMfa(actor: StaffUserData, userId: string, reason: string) {
    const target = await this.assertCanAdministerUser(actor, userId);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { mfaSecret: null, authVersion: { increment: 1 } },
      }),
      this.prisma.mfaEnrollment.deleteMany({ where: { userId } }),
      this.prisma.staffMfaRecoveryCode.deleteMany({ where: { userId } }),
      this.prisma.staffAuthThrottle.deleteMany({
        where: { principalHash: await authLookupDigest(`password:${target.email.toLowerCase()}`) },
      }),
      this.prisma.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: target.propertyId ?? undefined,
      action: 'staff.mfa.reset',
      targetType: 'user',
      targetId: userId,
      after: { reason, sessionsRevoked: true },
    });
    return { reset: true, sessionsRevoked: true };
  }

  private async activeSessions(userId: string) {
    return this.prisma.staffRefreshSession.findMany({
      where: {
        userId,
        rotatedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, familyId: true, createdAt: true, expiresAt: true, mfaAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async storeCredential(
    tx: Prisma.TransactionClient,
    userId: string,
    purpose: CredentialPurpose,
    expiresInHours: number,
    actorId?: string,
  ) {
    const token = `hqs_${purpose}_${randomBytes(32).toString('base64url')}`;
    const expiresAt = new Date(Date.now() + expiresInHours * 3_600_000);
    await tx.staffCredentialToken.updateMany({
      where: { userId, purpose, consumedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const { id } = await tx.staffCredentialToken.create({
      data: { userId, purpose, tokenHash: digest(token), expiresAt, createdBy: actorId },
    });
    // Keep bearer material in the URL fragment. Browsers do not send fragments to Cloudflare,
    // reverse proxies, origin access logs, or Referer headers.
    return { id, token, expiresAt, url: `${this.staffOrigin()}/activate#token=${token}` };
  }

  private async validCredential(token: string) {
    if (!/^hqs_(invite|reset|pin)_[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new UnauthorizedException('Credential link is invalid or expired');
    }
    const credential = await this.prisma.staffCredentialToken.findUnique({
      where: { tokenHash: digest(token) },
      include: { user: { include: { roleAssignments: true } } },
    });
    if (
      !credential ||
      credential.consumedAt ||
      credential.revokedAt ||
      credential.expiresAt <= new Date() ||
      !['invite', 'reset', 'pin'].includes(credential.purpose) ||
      !token.startsWith('hqs_' + credential.purpose + '_')
    ) {
      throw new UnauthorizedException('Credential link is invalid or expired');
    }
    return credential as typeof credential & { purpose: CredentialPurpose };
  }

  private staffOrigin() {
    const value =
      this.config.get<string>('staff.publicOrigin')?.trim() ||
      this.config.get<string>('staff.webauthnOrigin')?.trim();
    if (!value) throw new ServiceUnavailableException('STAFF_PUBLIC_ORIGIN is not configured');
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ServiceUnavailableException('STAFF_PUBLIC_ORIGIN is invalid');
    }
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
      throw new ServiceUnavailableException('STAFF_PUBLIC_ORIGIN must be an HTTPS origin');
    }
    return url.origin;
  }

  private assertPassword(password: string) {
    const normalized = password.toLowerCase();
    if (password.length < 12 || password.length > 256) {
      throw new BadRequestException('Password must contain between 12 and 256 characters');
    }
    if (['password1234', 'hotelqr12345', 'qwertyuiop12', 'letmein12345'].includes(normalized)) {
      throw new BadRequestException('Choose a less common password');
    }
  }

  private assertRoleGrant(actor: StaffUserData, role: string) {
    if (['ceo', 'hotel_manager', 'group_admin'].includes(role) && !this.isGroupAdmin(actor)) {
      throw new ForbiddenException('Only a Super Admin can grant this role');
    }
  }

  private isGroupAdmin(actor: StaffUserData) {
    return actor.roles.some((role) => role.role === 'group_admin');
  }

  private async assertOutlet(propertyId: string, outletId: string | null) {
    if (!outletId) return;
    const outlet = await this.prisma.outlet.findFirst({ where: { id: outletId, propertyId } });
    if (!outlet) throw new BadRequestException('Role outlet must belong to the selected property');
  }

  async assertPropertyScope(actor: StaffUserData, propertyId: string) {
    const visible = await this.visiblePropertyIds(actor);
    if (!visible.includes(propertyId)) {
      throw new ForbiddenException('The property is outside your administration scope');
    }
  }

  async assertCanAdministerUser(actor: StaffUserData, userId: string) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!target || (target.isTestAccount && !this.isGroupAdmin(actor)))
      throw new NotFoundException('Staff user was not found');
    const visible = await this.visiblePropertyIds(actor);
    const targetProperties = new Set([
      ...(target.propertyId ? [target.propertyId] : []),
      ...(target.staffDirectoryPropertyId ? [target.staffDirectoryPropertyId] : []),
      ...target.roleAssignments.map((role) => role.propertyId),
    ]);
    if (!targetProperties.size || [...targetProperties].some((id) => !visible.includes(id))) {
      throw new ForbiddenException('The user is outside your administration scope');
    }
    if (
      !this.isGroupAdmin(actor) &&
      target.roleAssignments.some((role) =>
        ['group_admin', 'ceo', 'hotel_manager'].includes(role.role),
      )
    ) {
      throw new ForbiddenException('Only a group administrator can administer this user');
    }
    return target;
  }

  private async assertAdminContinuity(userId: string, db: Prisma.TransactionClient = this.prisma) {
    const roles = await db.roleAssignment.findMany({
      where: { userId, role: { in: ['property_admin', 'group_admin'] } },
      select: { propertyId: true, role: true },
    });
    for (const role of roles) {
      const replacement = await db.user.count({
        where: {
          id: { not: userId },
          status: 'active',
          roleAssignments: {
            some: {
              propertyId: role.propertyId,
              role: {
                in:
                  role.role === 'group_admin' ? ['group_admin'] : ['property_admin', 'group_admin'],
              },
              outletId: null,
            },
          },
        },
      });
      if (!replacement) {
        throw new ConflictException('Assign another active administrator before removing access');
      }
    }
  }

  private async visiblePropertyIds(actor: StaffUserData) {
    const direct = actor.roles
      .filter(
        (role) => !role.outletId && (role.role === 'property_admin' || role.role === 'group_admin'),
      )
      .map((role) => role.propertyId);
    const anchors = actor.roles
      .filter((role) => role.role === 'group_admin' && !role.outletId)
      .map((role) => role.propertyId);
    if (!anchors.length) return [...new Set(direct)];
    const anchorProperties = await this.prisma.property.findMany({
      where: { id: { in: anchors } },
      select: { groupId: true },
    });
    const groupIds = anchorProperties.flatMap((property) =>
      property.groupId ? [property.groupId] : [],
    );
    const grouped = groupIds.length
      ? await this.prisma.property.findMany({
          where: { groupId: { in: groupIds } },
          select: { id: true },
        })
      : [];
    return [...new Set([...direct, ...grouped.map((property) => property.id)])];
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function handleEmailConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    throw new ConflictException('This email is already in use.');
  throw error;
}

function handleDirectoryAssignmentError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    throw new ConflictException(
      'A selected profile or assignment option is no longer available for this property. Refresh the directory and choose again.',
    );
  }
  throw error;
}

export async function applyStaffStatus(
  tx: Prisma.TransactionClient,
  target: { id: string; email: string; activatedAt: Date | null },
  status: UpdateStaffStatus['status'],
) {
  const userId = target.id;
  const now = new Date();
  await tx.user.update({
    where: { id: userId },
    data: {
      status,
      suspendedAt: status === 'suspended' ? now : null,
      deactivatedAt: status === 'inactive' ? now : null,
      ...(status === 'active' ? { activatedAt: target.activatedAt ?? now } : {}),
      ...(status !== 'active' ? { authVersion: { increment: 1 } } : {}),
    },
  });
  if (status !== 'active') {
    await tx.staffRefreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.staffAuthChallenge.deleteMany({ where: { userId } });
  }
  if (status === 'active') {
    await tx.staffAuthThrottle.deleteMany({
      where: { principalHash: await authLookupDigest(`password:${target.email.toLowerCase()}`) },
    });
  }
  if (status === 'inactive') {
    await tx.staffBadge.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.staffCredentialToken.updateMany({
      where: { userId, consumedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
