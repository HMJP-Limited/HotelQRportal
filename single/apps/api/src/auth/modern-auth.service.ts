import { MfaService } from './mfa.service.js';
import {
  barcodeDigest,
  barcodeFor,
  badgePinState,
  saveBadgePin,
  lockBadgeOwner,
  validateBadgePin,
} from './badge-credentials.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AuthService } from './auth.service.js';
import { MFA_ROLES, requiresAuthenticator } from './mfa-policy.js';
import { hashPassword, verifyPassword } from './password.js';
import QRCode from 'qrcode';
import { StaffAccessConfigService } from './staff-access-config.service.js';

// Bind the one-use second step to the verified key, credential version and enrolment state.
function directorChallenge(user: { authVersion: number; mfaSecret: string | null }, keyId: string) {
  return 'director_app:' + user.authVersion + ':' + (user.mfaSecret ? 'verify:' : 'setup:') + keyId;
}

const CHALLENGE_TTL_MS = 5 * 60_000;
const appOrigins = () =>
  (process.env.HOTELQR_ANDROID_ORIGINS ?? '')
    .split(',')
    .filter((v) => /^android:apk-key-hash:[A-Za-z0-9_-]{43}$/.test(v));
const BADGE_PREFIX = 'hqr_badge_v1';

@Injectable()
export class ModernAuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    @Optional() private readonly accessSettings?: StaffAccessConfigService,
    private readonly mfa: MfaService = new MfaService(config),
  ) {}

  capabilities() {
    return {
      androidPasskeys: appOrigins().length > 0,
      passkeyEnabled: Boolean(this.rpId(false) && this.origin(false)),
      badgeEnabled: this.config.get<boolean>('staff.badgeAuthEnabled') ?? false,
    };
  }

  async registrationOptions(userId: string, portal = '') {
    const { rpId } = this.requirePasskeys(portal);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { passkeys: true },
    });
    if (!user || user.status !== 'active') throw new UnauthorizedException('User is not active');
    const options = await generateRegistrationOptions({
      rpName: this.config.get<string>('hotel.brandName') ?? 'HotelQR Staff',
      rpID: rpId,
      userID: Buffer.from(user.id, 'utf8'),
      userName: user.email,
      userDisplayName: user.name,
      timeout: CHALLENGE_TTL_MS,
      attestationType: 'none',
      excludeCredentials: user.passkeys.map((passkey) => ({
        id: passkey.id,
        transports: passkey.transports,
      })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const challenge = await this.rememberChallenge(
      options.challenge,
      'passkey_registration' + portal,
      user.id,
    );
    return { challengeId: challenge.id, options };
  }

  async verifyRegistration(
    userId: string,
    challengeId: string,
    response: RegistrationResponseJSON,
    name: string,
    portal = '',
  ) {
    const { rpId, origin } = this.requirePasskeys(portal);
    const challenge = await this.requireChallenge(
      challengeId,
      'passkey_registration' + portal,
      userId,
    );
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: (value) => safeDigestEqual(challenge.challengeHash, digest(value)),
        expectedOrigin: portal ? origin : [origin, ...appOrigins()],
        expectedRPID: rpId,
        requireUserVerification: true,
      });
    } catch {
      throw new UnauthorizedException('Passkey registration could not be verified');
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new UnauthorizedException('Passkey registration could not be verified');
    }
    const info = verification.registrationInfo;
    await this.prisma.$transaction(async (tx) => {
      const account = await tx.user.findFirstOrThrow({
        where: { id: userId, status: 'active' },
        select: { propertyId: true },
      });
      await this.consumeChallenge(challenge.id, tx);
      await tx.staffPasskey.create({
        data: {
          id: info.credential.id,
          userId,
          name,
          publicKey: Buffer.from(info.credential.publicKey),
          counter: BigInt(info.credential.counter),
          transports: info.credential.transports ?? [],
          deviceType: info.credentialDeviceType,
          backedUp: info.credentialBackedUp,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: account.propertyId,
          actorId: userId,
          actorType: 'staff',
          action: 'auth.passkey.registered',
          targetType: 'staff_passkey',
          targetId: info.credential.id,
          after: { name, deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp },
        },
      });
    });
    return { registered: true, id: info.credential.id, name };
  }

  async authenticationOptions(portal = '') {
    const { rpId } = this.requirePasskeys(portal);
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      timeout: CHALLENGE_TTL_MS,
      userVerification: 'required',
    });
    const challenge = await this.rememberChallenge(
      options.challenge,
      'passkey_authentication' + portal,
    );
    return { challengeId: challenge.id, options };
  }

  async verifyAuthentication(
    challengeId: string,
    response: AuthenticationResponseJSON,
    portal = '',
  ) {
    const { rpId, origin } = this.requirePasskeys(portal);
    const challenge = await this.requireChallenge(challengeId, 'passkey_authentication' + portal);
    const passkey = await this.prisma.staffPasskey.findUnique({
      where: { id: response.id },
      include: { user: { include: { roleAssignments: true } } },
    });
    if (!passkey || passkey.user.status !== 'active') {
      throw new UnauthorizedException('Passkey is not recognized');
    }
    if (
      portal === 'admin' &&
      !passkey.user.roleAssignments.some((r) => r.role === 'group_admin' && !r.outletId)
    )
      throw new ForbiddenException('QR Admin access is required.');
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: (value) => safeDigestEqual(challenge.challengeHash, digest(value)),
        expectedOrigin: portal ? origin : [origin, ...appOrigins()],
        expectedRPID: rpId,
        credential: {
          id: passkey.id,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: Number(passkey.counter),
          transports: passkey.transports,
        },
        requireUserVerification: true,
      });
    } catch {
      throw new UnauthorizedException('Passkey sign-in could not be verified');
    }
    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      throw new UnauthorizedException('Passkey sign-in could not be verified');
    }
    await this.consumeChallenge(challenge.id);
    await this.prisma.staffPasskey.update({
      where: { id: passkey.id },
      data: {
        counter: BigInt(verification.authenticationInfo.newCounter),
        backedUp: verification.authenticationInfo.credentialBackedUp,
        lastUsedAt: new Date(),
      },
    });
    const { user } = passkey;
    if (requiresAuthenticator(user.roleAssignments)) {
      const authenticatorChallenge = randomBytes(32).toString('base64url');
      const enrollment = user.mfaSecret
        ? undefined
        : await this.auth.beginMfaForVerifiedUser(user.id);
      await this.rememberChallenge(
        authenticatorChallenge,
        directorChallenge(user, passkey.id),
        user.id,
      );
      return { authenticatorChallenge, enrollment, account: user.email };
    }
    await this.recordPasskeyLogin(user, passkey.id);
    return this.auth.issueSession(user.id, Date.now());
  }

  async finishPasskeySignIn(token: string, code: string) {
    const challenge = await this.prisma.staffAuthChallenge.findFirst({
      where: { challengeHash: digest(token), usedAt: null, expiresAt: { gt: new Date() } },
      include: { user: { include: { roleAssignments: true, passkeys: { select: { id: true } } } } },
    });
    const user = challenge?.user;
    const key = user?.passkeys.find((k) => challenge?.purpose === directorChallenge(user, k.id));
    if (
      !challenge ||
      !user ||
      user.status !== 'active' ||
      !key ||
      !requiresAuthenticator(user.roleAssignments)
    )
      throw new UnauthorizedException('Passkey verification expired. Start sign-in again.');

    const throttle = 'passkey-mfa:' + user.id;
    if (await this.auth.isCredentialLocked(throttle))
      throw new UnauthorizedException('Sign-in is temporarily locked. Try again later.');
    if (user.mfaSecret) {
      if (!(await this.auth.verifyMfaCode(user.id, user.mfaSecret, code))) {
        await this.auth.recordCredentialFailure(throttle);
        throw new UnauthorizedException({
          error: { code: 'INVALID_MFA', message: 'Check your authenticator code and try again.' },
        });
      }
    } else {
      await this.auth.validateMfaEnrollment(user.id, code, throttle);
    }
    await this.consumeChallenge(challenge.id);
    const session = user.mfaSecret
      ? await this.auth.issueSession(user.id, Date.now(), 'authenticator')
      : await this.auth.completeMfaForVerifiedUser(user.id, code);
    await this.auth.clearCredentialFailures(throttle);
    await this.recordPasskeyLogin(user, key.id);
    return session;
  }

  private async recordPasskeyLogin(user: { id: string; propertyId: string | null }, keyId: string) {
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff_passkey',
      propertyId: user.propertyId ?? undefined,
      action: 'auth.passkey.login',
      targetType: 'staff_passkey',
      targetId: keyId,
    });
  }

  async listPasskeys(userId: string) {
    return this.prisma.staffPasskey.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        deviceType: true,
        backedUp: true,
        createdAt: true,
        lastUsedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listOwnBadges(userId: string) {
    const badges = await this.prisma.staffBadge.findMany({
      where: { userId },
      select: {
        id: true,
        label: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
        credentialEncrypted: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return badges.map(({ credentialEncrypted, ...badge }) => ({
      ...badge,
      downloadable: Boolean(credentialEncrypted),
    }));
  }

  async changeOwnBadgePin(userId: string, id: string, currentPin: string, newPin: string) {
    const badge = await this.prisma.staffBadge.findFirst({
      where: { id, userId, revokedAt: null },
      include: { user: true },
    });
    const key = `badge:${id}`;
    if (
      !badge ||
      badge.user.status !== 'active' ||
      (badge.expiresAt && badge.expiresAt <= new Date()) ||
      (await this.auth.isCredentialLocked(key)) ||
      !(await verifyPassword(currentPin, badge.pinHash))
    ) {
      if (badge) await this.auth.recordCredentialFailure(key);
      throw new BadRequestException('The card or current PIN could not be verified');
    }
    validateBadgePin(newPin);
    const pinHash = await hashPassword(newPin);
    await this.prisma.$transaction(async (tx) => {
      await lockBadgeOwner(tx, userId);
      const changed = await tx.staffBadge.updateMany({
        where: { id, userId, revokedAt: null, pinHash: badge.pinHash },
        data: { pinHash, pinChangedAt: new Date() },
      });
      if (!changed.count) throw new BadRequestException('Check the card and try again.');
      if (await badgePinState(tx, userId)) await saveBadgePin(tx, userId, pinHash);
      await tx.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } });
      await tx.staffRefreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    await this.auth.clearCredentialFailures(key);
    await this.audit.log({
      actorId: userId,
      actorType: 'staff',
      propertyId: badge.user.propertyId ?? undefined,
      action: 'staff.card.pin_changed',
      targetType: 'staff_badge',
      targetId: id,
    });
    return { updated: true, sessionsRevoked: true };
  }

  async removePasskey(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const account = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { propertyId: true },
      });
      const removed = await tx.staffPasskey.deleteMany({ where: { id, userId } });
      if (!removed.count) throw new NotFoundException('Passkey was not found');
      await tx.auditLog.create({
        data: {
          propertyId: account.propertyId,
          actorId: userId,
          actorType: 'staff',
          action: 'auth.passkey.removed',
          targetType: 'staff_passkey',
          targetId: id,
        },
      });
    });
    return { removed: true };
  }

  async createBadge(
    actor: StaffUserData,
    userId: string,
    label: string,
    pin: string,
    expiresAt?: string,
  ) {
    await this.requireBadges();
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!target || target.status !== 'active')
      throw new NotFoundException('Staff user was not found');
    await this.assertCanManage(actor, [
      ...(target.propertyId ? [target.propertyId] : []),
      ...target.roleAssignments.map((role) => role.propertyId),
    ]);
    const id = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const expiry = expiresAt ? new Date(expiresAt) : null;
    if (expiry && expiry <= new Date())
      throw new BadRequestException('Badge expiry must be in the future');
    const credential = `${BADGE_PREFIX}_${id}_${secret}`;
    await this.prisma.$transaction(async (tx) => {
      await lockBadgeOwner(tx, userId);
      const state = await badgePinState(tx, userId);
      if (state && !state.pinHash) throw new BadRequestException('Complete badge PIN setup first.');
      await tx.staffBadge.create({
        data: {
          id,
          userId,
          label,
          tokenHash: digest(secret),
          pinHash: state?.pinHash ?? (await hashPassword(pin)),
          credentialEncrypted: this.mfa.encrypt(credential),
          expiresAt: expiry,
          createdBy: actor.id,
        },
      });
      await tx.$executeRaw`INSERT INTO staff_badge_barcodes ("badgeId",digest) VALUES (${id},${barcodeDigest(barcodeFor(credential))})`;
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: target.propertyId ?? undefined,
      action: 'auth.badge.issued',
      targetType: 'staff_badge',
      targetId: id,
      after: { userId, label, expiresAt: expiry?.toISOString() ?? null },
    });
    return {
      barcode: barcodeFor(credential),
      id,
      userId,
      label,
      expiresAt: expiry,
      credential,
      qrCodeDataUrl: await QRCode.toDataURL(credential, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: 'H',
      }),
    };
  }

  async listBadges(actor: StaffUserData, userId: string) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!target) throw new NotFoundException('Staff user was not found');
    await this.assertCanManage(actor, [
      ...(target.propertyId ? [target.propertyId] : []),
      ...target.roleAssignments.map((role) => role.propertyId),
    ]);
    return this.prisma.staffBadge.findMany({
      where: { userId },
      select: {
        id: true,
        label: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeBadge(actor: StaffUserData, id: string) {
    const badge = await this.prisma.staffBadge.findUnique({
      where: { id },
      include: { user: { include: { roleAssignments: true } } },
    });
    if (!badge) throw new NotFoundException('Badge was not found');
    await this.assertCanManage(actor, [
      ...(badge.user.propertyId ? [badge.user.propertyId] : []),
      ...badge.user.roleAssignments.map((role) => role.propertyId),
    ]);
    await this.prisma.staffBadge.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: badge.user.propertyId ?? undefined,
      action: 'auth.badge.revoked',
      targetType: 'staff_badge',
      targetId: id,
    });
    return { revoked: true };
  }

  async loginWithBadge(credential: string, pin: string, mfaCode?: string) {
    await this.requireBadges();
    const match = credential.match(/^hqr_badge_v1_([0-9a-f-]{36})_([A-Za-z0-9_-]{43})$/i);
    let id = match?.[1];
    if (!match && /^[0-9]{24}$/.test(credential)) {
      const [row] = await this.prisma.$queryRaw<
        { badgeId: string }[]
      >`SELECT "badgeId" FROM staff_badge_barcodes WHERE digest=${barcodeDigest(credential)}`;
      id = row?.badgeId;
    }
    if (!id) return this.invalidBadge();
    const badge = await this.prisma.staffBadge.findUnique({
      where: { id },
      include: { user: { include: { roleAssignments: true } } },
    });
    const throttleKey = badge ? `badge:${badge.id}` : null;
    if (
      !badge ||
      (throttleKey && (await this.auth.isCredentialLocked(throttleKey))) ||
      badge.revokedAt ||
      (badge.expiresAt && badge.expiresAt <= new Date()) ||
      badge.user.status !== 'active' ||
      (this.accessSettings && !(await this.accessSettings.badgeEnabled(badge.user.propertyId))) ||
      (match && !safeDigestEqual(badge.tokenHash, digest(match[2]))) ||
      !(await verifyPassword(pin, badge.pinHash))
    ) {
      if (throttleKey) await this.auth.recordCredentialFailure(throttleKey);
      return this.invalidBadge();
    }
    const privileged = badge.user.roleAssignments.some((assignment) =>
      MFA_ROLES.has(assignment.role),
    );
    if (privileged && !badge.user.mfaSecret) {
      if (!mfaCode) return { enrollment: await this.auth.beginMfaForVerifiedUser(badge.userId) };
      try {
        await this.auth.validateMfaEnrollment(badge.userId, mfaCode);
      } catch (error) {
        await this.auth.recordCredentialFailure(throttleKey!);
        throw error;
      }
      const result = await this.auth.completeMfaForVerifiedUser(badge.userId, mfaCode);
      await this.auth.clearCredentialFailures(throttleKey!);
      await this.prisma.staffBadge.update({
        where: { id: badge.id },
        data: { lastUsedAt: new Date() },
      });
      await this.audit.log({
        actorId: badge.userId,
        actorType: 'staff_badge',
        propertyId: badge.user.propertyId ?? undefined,
        action: 'auth.badge.mfa_enrolled',
        targetType: 'staff_badge',
        targetId: badge.id,
      });
      return result;
    }
    if (privileged) {
      if (
        !mfaCode ||
        !(await this.auth.verifyMfaCode(badge.userId, badge.user.mfaSecret!, mfaCode))
      ) {
        if (mfaCode) await this.auth.recordCredentialFailure(throttleKey!);
        throw new UnauthorizedException({
          error: {
            code: 'MFA_REQUIRED',
            message: 'A valid authenticator or recovery code is required',
          },
        });
      }
    }
    await this.auth.clearCredentialFailures(throttleKey!);
    await this.prisma.staffBadge.update({
      where: { id: badge.id },
      data: { lastUsedAt: new Date() },
    });
    await this.audit.log({
      actorId: badge.userId,
      actorType: 'staff_badge',
      propertyId: badge.user.propertyId ?? undefined,
      action: 'auth.badge.login',
      targetType: 'staff_badge',
      targetId: badge.id,
    });
    return privileged
      ? this.auth.issueSession(badge.userId, Date.now(), 'authenticator')
      : this.auth.issueSession(badge.userId, undefined);
  }

  private async rememberChallenge(challenge: string, purpose: string, userId?: string) {
    await this.prisma.staffAuthChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    return this.prisma.staffAuthChallenge.create({
      data: {
        challengeHash: digest(challenge),
        purpose,
        userId,
        expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
      },
    });
  }

  private async requireChallenge(id: string, purpose: string, userId?: string) {
    const challenge = await this.prisma.staffAuthChallenge.findFirst({
      where: {
        id,
        purpose,
        usedAt: null,
        expiresAt: { gt: new Date() },
        ...(userId ? { userId } : {}),
      },
    });
    if (!challenge)
      throw new UnauthorizedException('Authentication challenge is invalid or expired');
    return challenge;
  }

  private async consumeChallenge(id: string, db: Prisma.TransactionClient = this.prisma) {
    const consumed = await db.staffAuthChallenge.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1)
      throw new UnauthorizedException('Authentication challenge was already used');
  }

  private requirePasskeys(portal: string) {
    if (portal && portal !== 'staff' && portal !== 'admin')
      throw new BadRequestException('Unknown sign-in portal');
    const shared = this.config.get<string>('staff.sharedPasskeyRpId')?.trim();
    if (portal && shared) {
      const origin =
        portal === 'admin' ? this.config.get<string>('superAdmin.publicOrigin') : this.origin();
      if (
        origin &&
        shared.includes('.') &&
        origin.startsWith('https://') &&
        new URL(origin).origin === origin &&
        new URL(origin).hostname.endsWith('.' + shared)
      )
        return { rpId: shared, origin };
      throw new ServiceUnavailableException(
        'Check the shared passkey domain and portal configuration.',
      );
    }
    if (portal === 'admin')
      throw new ServiceUnavailableException('Shared passkeys are not configured.');

    const rpId = this.rpId(false);
    const origin = this.origin(false);
    if (!rpId || !origin)
      throw new ServiceUnavailableException('Passkey authentication is not configured');
    return { rpId, origin };
  }

  private rpId(required = true) {
    const value = this.config.get<string>('staff.webauthnRpId')?.trim() ?? '';
    if (required && !value)
      throw new ServiceUnavailableException('Passkey RP ID is not configured');
    return value;
  }

  private origin(required = true) {
    const value = this.config.get<string>('staff.webauthnOrigin')?.trim() ?? '';
    if (required && !value)
      throw new ServiceUnavailableException('Passkey origin is not configured');
    return value;
  }

  private async requireBadges() {
    if (
      !(this.accessSettings
        ? await this.accessSettings.badgeEnabled()
        : (this.config.get<boolean>('staff.badgeAuthEnabled') ?? false))
    ) {
      throw new ServiceUnavailableException('Staff badge authentication is not enabled');
    }
  }

  private async assertCanManage(actor: StaffUserData, propertyIds: string[]) {
    const allowed = new Set(
      actor.roles
        .filter(
          (role) =>
            !role.outletId && (role.role === 'property_admin' || role.role === 'group_admin'),
        )
        .map((role) => role.propertyId),
    );
    const groupAnchors = actor.roles
      .filter((role) => role.role === 'group_admin' && !role.outletId)
      .map((role) => role.propertyId);
    if (groupAnchors.length) {
      const anchors = await this.prisma.property.findMany({
        where: { id: { in: groupAnchors } },
        select: { groupId: true },
      });
      const groupIds = anchors.flatMap((property) => (property.groupId ? [property.groupId] : []));
      if (groupIds.length) {
        const grouped = await this.prisma.property.findMany({
          where: { groupId: { in: groupIds } },
          select: { id: true },
        });
        grouped.forEach((property) => allowed.add(property.id));
      }
    }
    if (!propertyIds.length || propertyIds.some((propertyId) => !allowed.has(propertyId))) {
      throw new ForbiddenException('Badge target is outside your property scope');
    }
  }

  private invalidBadge(): never {
    throw new UnauthorizedException({
      error: { code: 'INVALID_BADGE', message: 'Badge or PIN is invalid' },
    });
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function safeDigestEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}
