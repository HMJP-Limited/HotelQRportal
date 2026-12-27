import { barcodeDigest, barcodeFor, lockBadgeOwner, badgePinState } from './badge-credentials.js';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  StaffIdDesignSchema,
  StaffIdOrientationSchema,
  type StaffIdExport,
  type StaffIdIssue,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { StaffManagementService } from './staff-management.service.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { MfaService } from './mfa.service.js';
import { authLookupDigest } from './auth-digest.js';
import { hashPassword } from './password.js';
import { exportStaffIds, staffIdSvg, type StaffIdArtwork } from './staff-id-artwork.js';

@Injectable()
export class StaffCardsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly staff: StaffManagementService,
    private readonly settings: StaffAccessConfigService,
    private readonly encryption: MfaService,
  ) {}
  private async target(actor: StaffUserData, userId: string) {
    const user = await this.staff.assertCanAdministerUser(actor, userId);
    const propertyId = user.propertyId ?? user.roleAssignments[0]?.propertyId;
    if (!propertyId) throw new BadRequestException('Assign the staff member to a property first');
    await this.settings.assertOwner(actor, propertyId);
    return { ...user, propertyId };
  }
  async listProperty(
    actor: StaffUserData,
    propertyId: string,
    limit: number,
    cursor?: string,
    search?: string,
  ) {
    await this.settings.assertOwner(actor, propertyId);
    const items = await this.prisma.staffBadge.findMany({
      where: {
        user: { propertyId },
        ...(search
          ? {
              OR: [
                { label: { contains: search, mode: 'insensitive' as const } },
                { user: { name: { contains: search, mode: 'insensitive' as const } } },
                { user: { employeeNumber: { contains: search, mode: 'insensitive' as const } } },
              ],
            }
          : {}),
      },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        userId: true,
        label: true,
        design: true,
        orientation: true,
        expiresAt: true,
        revokedAt: true,
        revokedReason: true,
        lastUsedAt: true,
        createdAt: true,
        pinChangedAt: true,
        user: { select: { id: true, name: true, employeeNumber: true, status: true } },
      },
    });
    const more = items.length > limit;
    const page = items.slice(0, limit);
    return { items: page, nextCursor: more ? page.at(-1)!.id : null };
  }
  async list(actor: StaffUserData, userId: string) {
    await this.target(actor, userId);
    return this.prisma.staffBadge.findMany({
      where: { userId },
      select: {
        id: true,
        userId: true,
        label: true,
        design: true,
        orientation: true,
        expiresAt: true,
        revokedAt: true,
        revokedReason: true,
        lastUsedAt: true,
        createdAt: true,
        pinChangedAt: true,
        credentialEncrypted: false,
      },
      orderBy: { createdAt: 'desc' },
    });
  }
  async pinStatus(actor: StaffUserData, userId: string) {
    await this.target(actor, userId);
    const state = await badgePinState(this.prisma, userId);
    return { status: state?.pinHash ? 'ready' : state ? 'pending' : 'unset' };
  }
  async emailPin(actor: StaffUserData, userId: string) {
    const user = await this.target(actor, userId);
    return this.staff.sendBadgeSetup(actor, userId, user.propertyId);
  }
  async issue(actor: StaffUserData, userId: string, input: StaffIdIssue) {
    const user = await this.target(actor, userId);
    if (user.status !== 'active')
      throw new BadRequestException('Only active staff can receive an access card');
    if (!(await this.settings.badgeEnabled(user.propertyId)))
      throw new BadRequestException('Enable badge and PIN access for this property first');
    const expiry = new Date(input.expiresAt);
    if (expiry <= new Date() || expiry.getTime() > Date.now() + 5 * 366 * 86_400_000)
      throw new BadRequestException('Choose a future expiry within five years');
    const id = randomUUID(),
      secret = randomBytes(32).toString('base64url'),
      credential = `hqr_badge_v1_${id}_${secret}`,
      legacyHash = input.pin ? await hashPassword(input.pin) : undefined;
    await this.prisma.$transaction(async (tx) => {
      const current = await lockBadgeOwner(tx, userId);
      if (current.propertyId !== user.propertyId)
        throw new BadRequestException('Refresh the staff record.');
      const state = await badgePinState(tx, userId);
      const pinHash = state ? state.pinHash : legacyHash;
      if (!pinHash)
        throw new BadRequestException('Ask the staff member to complete badge PIN setup first.');
      if (input.replaceBadgeId) {
        const old = await tx.staffBadge.updateMany({
          where: { id: input.replaceBadgeId, userId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: 'Replaced by a new card' },
        });
        if (old.count !== 1)
          throw new BadRequestException('The card to replace is not active for this staff member');
        await tx.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } });
        await tx.staffRefreshSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await tx.staffBadge.create({
        data: {
          id,
          userId,
          label: input.label,
          pinHash,
          tokenHash: createHash('sha256').update(secret).digest('hex'),
          credentialEncrypted: this.encryption.encrypt(credential),
          expiresAt: expiry,
          createdBy: actor.id,
          design: input.design,
          orientation: input.orientation,
        },
      });
      await tx.$executeRaw`INSERT INTO staff_badge_barcodes ("badgeId",digest) VALUES (${id},${barcodeDigest(barcodeFor(credential))})`;
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId: user.propertyId,
          action: input.replaceBadgeId ? 'staff.card.replaced' : 'staff.card.issued',
          targetType: 'staff_badge',
          targetId: id,
          after: {
            userId,
            label: input.label,
            design: input.design,
            orientation: input.orientation,
            expiresAt: expiry.toISOString(),
            replacedBadgeId: input.replaceBadgeId ?? null,
          },
        },
      });
    });
    const delivery = await this.staff.sendStaffNotice(
      user.propertyId,
      user.email,
      user.name,
      'staff.badge_issued',
    );
    return {
      id,
      userId,
      label: input.label,
      expiresAt: expiry,
      design: input.design,
      orientation: input.orientation,
      delivery,
    };
  }
  async emailBadge(actor: StaffUserData, id: string) {
    const badge = await this.prisma.staffBadge.findUnique({ where: { id } });
    if (!badge) throw new NotFoundException('Card was not found');
    const user = await this.target(actor, badge.userId);
    if (
      user.status !== 'active' ||
      badge.revokedAt ||
      (badge.expiresAt && badge.expiresAt <= new Date()) ||
      !badge.credentialEncrypted
    )
      throw new BadRequestException('Only current, downloadable staff cards can be emailed.');
    if (!(await this.settings.badgeEnabled(user.propertyId)))
      throw new BadRequestException('Badge access is disabled for this property.');
    return {
      delivery: await this.staff.sendStaffNotice(
        user.propertyId,
        user.email,
        user.name,
        'staff.badge_issued',
      ),
    };
  }

  async ownBadgePdf(userId: string, id: string) {
    const record = await this.prisma.staffBadge.findFirst({
      where: {
        id,
        userId,
        revokedAt: null,
        user: { status: 'active' },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { user: { include: { property: true } } },
    });
    if (
      !record?.credentialEncrypted ||
      !record.user.propertyId ||
      !(await this.settings.badgeEnabled(record.user.propertyId))
    )
      throw new NotFoundException('A downloadable staff badge was not found');
    const result = await exportStaffIds([await this.artwork(record)], {
      badgeIds: [id],
      format: 'pdf',
      side: 'both',
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: userId,
        actorType: 'staff',
        propertyId: record.user.propertyId,
        action: 'staff.card.self_downloaded',
        targetType: 'staff_badge',
        targetId: id,
      },
    });
    return result;
  }

  private async artwork(
    badge: Prisma.StaffBadgeGetPayload<{ include: { user: { include: { property: true } } } }>,
  ): Promise<StaffIdArtwork> {
    if (!badge.credentialEncrypted)
      throw new BadRequestException(
        'This legacy badge cannot be reprinted. Replace it with a new card.',
      );
    const credential = this.encryption.decrypt(badge.credentialEncrypted);
    await this.prisma
      .$executeRaw`INSERT INTO staff_badge_barcodes ("badgeId",digest) VALUES (${badge.id},${barcodeDigest(barcodeFor(credential))}) ON CONFLICT ("badgeId") DO NOTHING`;
    return {
      id: badge.id,
      name: badge.user.name,
      employeeNumber: badge.user.employeeNumber,
      jobTitle: badge.user.jobTitle,
      department: badge.user.department,
      photoDataUrl: badge.user.photoDataUrl,
      hotel: badge.user.property?.name ?? 'HotelQR',
      expiresAt: badge.expiresAt,
      credential,
      design: badge.design,
      orientation: badge.orientation,
    };
  }

  async revoke(actor: StaffUserData, id: string, reason: string) {
    const badge = await this.prisma.staffBadge.findUnique({ where: { id } });
    if (!badge) throw new NotFoundException('Card was not found');
    const user = await this.target(actor, badge.userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.staffBadge.update({
        where: { id },
        data: { revokedAt: new Date(), revokedReason: reason },
      });
      await tx.user.update({ where: { id: user.id }, data: { authVersion: { increment: 1 } } });
      await tx.staffRefreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId: user.propertyId,
          action: 'staff.card.revoked',
          targetType: 'staff_badge',
          targetId: id,
          reason,
        },
      });
    });
    return { revoked: true };
  }
  async resetPin(actor: StaffUserData, id: string, pin: string, reason: string) {
    const badge = await this.prisma.staffBadge.findUnique({ where: { id } });
    if (!badge || badge.revokedAt || (badge.expiresAt && badge.expiresAt <= new Date()))
      throw new BadRequestException('Only an active, unexpired card can receive a new PIN');
    const user = await this.target(actor, badge.userId);
    const pinHash = await hashPassword(pin);
    await this.prisma.$transaction(async (tx) => {
      await lockBadgeOwner(tx, user.id);
      if (await badgePinState(tx, user.id))
        throw new BadRequestException('Send a badge PIN setup email instead.');
      await tx.staffBadge.update({ where: { id }, data: { pinHash, pinChangedAt: new Date() } });
      await tx.user.update({ where: { id: user.id }, data: { authVersion: { increment: 1 } } });
      await tx.staffRefreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.staffAuthThrottle.deleteMany({
        where: { principalHash: await authLookupDigest(`badge:${id}`) },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId: user.propertyId,
          action: 'staff.card.pin_reset',
          targetType: 'staff_badge',
          targetId: id,
          reason,
        },
      });
    });
    return { updated: true };
  }
  async export(actor: StaffUserData, input: StaffIdExport) {
    if (new Set(input.badgeIds).size !== input.badgeIds.length)
      throw new BadRequestException('Select each card only once');
    const records = await this.prisma.staffBadge.findMany({
      where: { id: { in: input.badgeIds } },
      include: { user: { include: { property: true } } },
    });
    if (records.length !== input.badgeIds.length)
      throw new NotFoundException('One or more cards were not found');
    const cards: StaffIdArtwork[] = [];
    for (const badge of records) {
      const user = await this.target(actor, badge.userId);
      if (
        user.status !== 'active' ||
        badge.revokedAt ||
        (badge.expiresAt && badge.expiresAt <= new Date())
      )
        throw new BadRequestException(
          'Revoked, expired and inactive-staff cards cannot be exported',
        );
      cards.push(await this.artwork(badge));
    }
    const result = await exportStaffIds(cards, input);
    await this.prisma.auditLog.createMany({
      data: records.map((b) => ({
        actorId: actor.id,
        actorType: 'staff',
        propertyId: b.user.propertyId,
        action: 'staff.card.exported',
        targetType: 'staff_badge',
        targetId: b.id,
        after: { format: input.format, side: input.side },
      })),
    });
    return result;
  }
  async preview(design: string, orientation: string, side: 'front' | 'back') {
    return staffIdSvg(
      {
        id: '00000000-0000-4000-8000-000000000000',
        name: 'Alex Morgan',
        hotel: 'Your hotel',
        employeeNumber: 'HQ-0024',
        department: 'Guest services',
        jobTitle: 'Front desk associate',
        photoDataUrl: null,
        expiresAt: new Date('2030-12-31'),
        credential: 'HOTELQR STAFF CARD DESIGN PREVIEW — NOT A LOGIN CREDENTIAL',
        design: StaffIdDesignSchema.parse(design),
        orientation: StaffIdOrientationSchema.parse(orientation),
      },
      side,
      true,
    );
  }
}
