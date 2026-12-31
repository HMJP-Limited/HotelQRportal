import { staffAssignment } from '@hotelqr/contracts';
import { beginAssistance, claimAssistance, endAssistance } from './staff-assistance.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { StaffPhoneNumberSchema } from '@hotelqr/contracts';
import { phoneDirectory } from './staff-signin.js';
import { checkSkuAccess, skuPlatform } from './hotel-sku-access.js';
import { checkVersion, releases } from './staff-release.js';
import { androidProfile, androidPolicy, checkTerminal } from './terminal.js';
import { assertMobileDevice, digest } from './mobile-device.js';
import { readStaffTimeouts, sessionDeadline } from './staff-timeouts.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { verifyPassword, hashPassword } from './password.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { MfaService } from './mfa.service.js';
import { authLookupDigest } from './auth-digest.js';
import { MFA_ROLES, requiresAuthenticator } from './mfa-policy.js';

const AUTH_FAILURE_WINDOW_MS = 15 * 60_000;
const AUTH_LOCK_DURATION_MS = 15 * 60_000;
const AUTH_FAILURE_LIMIT = 5;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// A syntactically valid, fixed hash keeps unknown-principal password checks on the same scrypt path.
const DUMMY_PASSWORD_HASH =
  'scrypt$cHJvZHVjdGlvbi10aW1pbmc$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

type ProfileDevice = string | { cookie: string; version: string };

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwtGuard: JwtAuthGuard,
    private readonly mfa: MfaService,
    private readonly phones?: PhoneEncryptionService,
  ) {}

  async assist(
    actor: StaffUserData,
    body: { propertyId: string; staffId: string; reason: string },
    proof?: string,
  ) {
    if (!this.verifyStepUp(proof, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify staff assistance.' },
      });
    return beginAssistance(this.prisma, actor, body.propertyId, body.staffId, body.reason);
  }
  claim(code: string) {
    return claimAssistance(this.prisma, code);
  }
  endAssistance(token: string) {
    return endAssistance(this.prisma, token);
  }
  private async profileDevices(cookie: ProfileDevice) {
    const android = typeof cookie !== 'string';
    const key = android ? cookie.cookie : cookie;
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return [];
    const devices = await this.prisma.staffDevice.findMany({
      where: { platform: android ? 'android' : 'windows', status: 'approved', digest: digest(key) },
    });
    return devices.filter((d) => !android || androidPolicy.safeParse(d.terminal).success);
  }

  async profiles(cookie: ProfileDevice) {
    const profiles: { id: string; name: string }[] = [];
    for (const device of await this.profileDevices(cookie)) {
      const rows = await this.prisma.$queryRaw<{ id: string; name: string }[]>`
        SELECT p.id,u.name FROM pos_profiles p JOIN users u ON u.id=p."userId"
        WHERE p."deviceId"=${device.id} AND u."propertyId"=${device.propertyId}
        AND u.status='active' AND u."authVersion"=p."authVersion" AND u."passwordHash" IS NOT NULL
        ORDER BY u.name`;
      profiles.push(...rows);
    }
    return profiles;
  }

  async saveProfile(
    cookie: ProfileDevice,
    actor: { id: string; familyId?: string; propertyId: string | null },
    password: string,
    pin?: string,
  ) {
    const device = (await this.profileDevices(cookie)).find(
      (d) => d.propertyId === actor.propertyId,
    );
    if (
      !device ||
      !actor.familyId ||
      !(await this.prisma.staffRefreshSession.findFirst({
        where: { id: actor.familyId, userId: actor.id, mobileDeviceId: device.id, revokedAt: null },
      }))
    )
      throw new ForbiddenException('Use your approved POS terminal.');
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      include: { roleAssignments: true },
    });
    if (typeof cookie === 'string') checkTerminal(device, user.roleAssignments);
    else if (!androidProfile(device, user.roleAssignments, cookie.version))
      throw new ForbiddenException('Use a managed Android station.');
    const key = 'password:' + user.email;
    if (!user.passwordHash || (await this.isCredentialLocked(key)))
      throw new ForbiddenException('Sign in with your password before setting a PIN.');
    if (!(await verifyPassword(password, user.passwordHash))) {
      await this.recordCredentialFailure(key);
      throw new BadRequestException('Check your current password.');
    }
    if (
      pin &&
      (/^(\d)\1{5}$/.test(pin) ||
        '01234567890123456789'.includes(pin) ||
        '98765432109876543210'.includes(pin))
    )
      throw new BadRequestException('Choose a PIN without repeated or sequential digits.');
    const hash = pin
      ? await hashPassword(
          await authLookupDigest(
            'pos:' + device.id + ':' + user.id + ':' + user.passwordHash + ':' + pin,
          ),
        )
      : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM pos_profiles WHERE "userId"=${user.id} AND "deviceId"=${device.id}`;
      if (hash)
        await tx.$executeRaw`INSERT INTO pos_profiles (id,"deviceId","userId","pinHash","authVersion")
        VALUES (${randomUUID()},${device.id},${user.id},${hash},${user.authVersion})`;
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          propertyId: device.propertyId,
          actorType: 'staff',
          action: hash ? 'pos.profile.saved' : 'pos.profile.removed',
          targetType: 'staff_device',
          targetId: device.id,
        },
      });
    });
    return { saved: !!hash };
  }

  async profileLogin(
    cookie: ProfileDevice,
    id: string,
    pin: string,
    mfaCode?: string,
    printProfileId?: string,
  ) {
    const devices = await this.profileDevices(cookie);
    if (!devices.length) return this.invalidCredentials();
    const [profile] = await this.prisma.$queryRaw<
      { deviceId: string; userId: string; authVersion: number; pinHash: string }[]
    >`
      SELECT "deviceId","userId","authVersion","pinHash" FROM pos_profiles WHERE id=${id}`;
    const device = devices.find((d) => d.id === profile?.deviceId);
    if (!profile || !device) return this.invalidCredentials();
    const user = await this.prisma.user.findUnique({
      where: { id: profile.userId },
      include: { roleAssignments: true },
    });
    if (
      printProfileId &&
      (typeof cookie !== 'string' ||
        !user?.roleAssignments.some(
          (r) => r.propertyId === device.propertyId && r.role === 'group_admin' && !r.outletId,
        ))
    )
      return this.invalidCredentials();
    const key = 'pos-pin:' + profile.userId;
    if (
      !user?.passwordHash ||
      user.status !== 'active' ||
      user.propertyId !== device.propertyId ||
      user.authVersion !== profile.authVersion ||
      !user.roleAssignments.some((r) => r.propertyId === device.propertyId) ||
      (await this.isCredentialLocked(key))
    )
      return this.invalidCredentials();
    if (typeof cookie === 'string') checkTerminal(device, user.roleAssignments);
    else if (!androidProfile(device, user.roleAssignments, cookie.version))
      throw new ForbiddenException('Use a managed Android station.');
    if (
      !(await verifyPassword(
        await authLookupDigest(
          'pos:' + device.id + ':' + user.id + ':' + user.passwordHash + ':' + pin,
        ),
        profile.pinHash,
      ))
    ) {
      await this.recordCredentialFailure(key);
      return this.invalidCredentials();
    }
    if (user.mfaSecret || user.roleAssignments.some((r) => MFA_ROLES.has(r.role))) {
      if (!user.mfaSecret)
        throw new ForbiddenException('Use full sign-in to set up your authenticator.');
      if (!mfaCode || !(await this.verifyMfaCode(user.id, user.mfaSecret, mfaCode))) {
        if (mfaCode) await this.recordCredentialFailure(key);
        throw new UnauthorizedException({
          error: { code: 'MFA_REQUIRED', message: 'Enter a valid authenticator or recovery code.' },
        });
      }
    }
    let printTarget;
    if (printProfileId) {
      const [target] = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT u.id FROM pos_profiles p JOIN users u ON u.id=p."userId"
        WHERE p.id=${printProfileId} AND p."deviceId"=${device.id}
        AND u."propertyId"=${device.propertyId} AND u.status='active'
        AND u."authVersion"=p."authVersion" AND u."passwordHash" IS NOT NULL`;
      if (!target) return this.invalidCredentials();
      printTarget = { propertyId: device.propertyId, staffId: target.id };
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorType: 'staff',
          propertyId: device.propertyId,
          action: 'pos.profile.transactions_requested',
          targetType: 'user',
          targetId: target.id,
          after: { deviceId: device.id },
        },
      });
    }
    await this.clearCredentialFailures(key);
    const session = await this.issueSession(
      user.id,
      user.mfaSecret ? Date.now() : undefined,
      user.mfaSecret ? 'authenticator' : undefined,
    );
    return { ...session, ...(printTarget && { printTarget }) };
  }

  private async passwordAccount(value: string) {
    const input = value.trim().toLowerCase();
    const phone = !input.includes('@');
    let id: string | undefined;
    if (phone) {
      const parsed = StaffPhoneNumberSchema.safeParse(input);
      if (!parsed.success || !this.phones) return null;
      const key = this.phones.blindIndex('staff-login', parsed.data);
      id = (await phoneDirectory(this.prisma, this.phones)).find(
        (r) => r.ready && r.key === key,
      )?.id;
      if (!id) return null;
    }
    const user = await this.prisma.user.findUnique({
      where: id ? { id } : { email: input },
      include: { roleAssignments: true },
    });
    if (!user) return null;
    if (
      phone &&
      (!user.staffPhoneEnc ||
        !this.phones ||
        StaffPhoneNumberSchema.parse(this.phones.decrypt(user.staffPhoneEnc)) !==
          StaffPhoneNumberSchema.parse(input))
    )
      return null;
    // Keep owner recovery through the email-only administration portal.
    if (!phone && user.roleAssignments.some((r) => r.role === 'group_admin')) return user;
    if (!user.propertyId) return phone ? null : user;
    const [policy] = await this.prisma.$queryRaw<
      { mode: string }[]
    >`SELECT settings->>'mode' AS mode FROM pos_options WHERE property_id=${user.propertyId} AND area='signin'`;
    const mode = policy?.mode ?? 'both';
    return mode === 'both' || mode === (phone ? 'phone' : 'email') ? user : null;
  }

  /** Staff login — validates password and enforces TOTP where required. */
  async login(email: string, password: string, mfaCode?: string) {
    const user = await this.passwordAccount(email);
    const throttleKey = 'password:' + (user?.email ?? email.trim().toLowerCase());
    if (await this.isCredentialLocked(throttleKey)) {
      await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
      return this.invalidCredentials();
    }
    const passwordMatches = await verifyPassword(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || user.status !== 'active' || !user.passwordHash || !passwordMatches) {
      if (user) await this.recordCredentialFailure(throttleKey);
      return this.invalidCredentials();
    }
    const mfaRequired =
      Boolean(user.mfaSecret) ||
      user.roleAssignments.some((assignment) => MFA_ROLES.has(assignment.role));
    if (mfaRequired && !user.mfaSecret) {
      await this.clearCredentialFailures(throttleKey);
      throw new ForbiddenException({
        error: { code: 'MFA_ENROLLMENT_REQUIRED', message: 'Authenticator enrollment is required' },
      });
    }
    if (mfaRequired && !mfaCode) {
      throw new UnauthorizedException({
        error: { code: 'MFA_REQUIRED', message: 'An authenticator or recovery code is required' },
      });
    }
    if (mfaRequired && !(await this.verifyMfaCode(user.id, user.mfaSecret!, mfaCode!))) {
      await this.recordCredentialFailure(throttleKey);
      throw new UnauthorizedException({
        error: {
          code: 'MFA_REQUIRED',
          message: 'A valid authenticator or recovery code is required',
        },
      });
    }

    await this.clearCredentialFailures(throttleKey);
    return this.issueSession(
      user.id,
      mfaRequired ? Date.now() : undefined,
      mfaRequired ? 'authenticator' : undefined,
    );
  }

  async issueSession(userId: string, mfaAt?: number, factor?: 'authenticator') {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'USER_INACTIVE', message: 'User not active' },
      });
    }
    if (user.invitedAt && !user.roleAssignments.length) {
      throw new ForbiddenException({
        error: {
          code: 'AWAITING_ASSIGNMENT',
          message:
            'Your account is active. Ask your hotel administrator to assign access before signing in.',
        },
      });
    }
    const privileged = user.roleAssignments.some((assignment) => MFA_ROLES.has(assignment.role));
    if (requiresAuthenticator(user.roleAssignments) && !user.mfaSecret)
      throw new ForbiddenException({
        error: { code: 'MFA_ENROLLMENT_REQUIRED', message: 'Set up your authenticator app.' },
      });
    if (
      (privileged && !mfaAt) ||
      (requiresAuthenticator(user.roleAssignments) && factor !== 'authenticator')
    ) {
      throw new ForbiddenException({
        error: { code: 'MFA_REQUIRED', message: 'Multi-factor authentication is required' },
      });
    }
    const { policy } = await readStaffTimeouts(
      this.prisma,
      user.propertyId ?? user.roleAssignments[0]?.propertyId,
    );
    const familyId = randomUUID();
    const now = Date.now();
    const expiresAt = new Date(now + policy.loginHours * 3_600_000);
    const idleUntil = new Date(Math.min(expiresAt.getTime(), now + policy.idleMinutes * 60_000));
    const accessToken = this.jwtGuard.signJwt(
      {
        sub: user.id,
        email: user.email,
        type: 'access',
        av: user.authVersion,
        fid: familyId,
        idleUntil: idleUntil.getTime(),
        sessionUntil: expiresAt.getTime(),
        ...(mfaAt ? { mfaAt } : {}),
      },
      Math.min(600, Math.floor((idleUntil.getTime() - now) / 1000)),
    );

    const refreshToken = this.newRefreshToken();
    await this.prisma.$transaction([
      this.prisma.staffRefreshSession.create({
        data: {
          userId: user.id,
          familyId,
          id: familyId,
          idleUntil,
          idleMinutes: policy.idleMinutes,
          tokenHash: this.hashRefreshToken(refreshToken),
          expiresAt,
          mfaAt: mfaAt ? new Date(mfaAt) : undefined,
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { lastAuthenticatedAt: new Date() },
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        ...(user.isTestAccount && { isTestAccount: true }),
        ...(/\bsupervisor\b/i.test(user.jobTitle ?? '') && { supervisor: true }),
        roles: user.roleAssignments
          .map(staffAssignment)
          .filter((r) => r.role !== 'hotel_manager' || r.scope !== 'unassigned')
          .map((ra) => ({
            role: ra.role,
            propertyId: ra.propertyId,
            outletId: ra.outletId,
          })),
      },
    };
  }

  async startMfaEnrollment(email: string, password: string) {
    const user = await this.requirePassword(email, password);
    return this.beginMfaForVerifiedUser(user.id);
  }

  // Internal first-factor adapters call this only after verifying the primary credential.
  async beginMfaForVerifiedUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active')
      throw new UnauthorizedException('Staff account is inactive');
    if (user.mfaSecret) throw new BadRequestException('MFA is already enrolled');
    const enrollment = this.mfa.generate(user.email);
    await this.prisma.mfaEnrollment.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        secretEnvelope: this.mfa.encrypt(enrollment.secret),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
      update: {
        secretEnvelope: this.mfa.encrypt(enrollment.secret),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    await this.clearCredentialFailures(`password:${user.email}`);
    return enrollment;
  }

  async confirmMfaEnrollment(email: string, password: string, code: string) {
    const user = await this.requirePassword(email, password);
    return this.completeMfaForVerifiedUser(user.id, code);
  }

  async validateMfaEnrollment(userId: string, code: string, throttleKey = `sso:${userId}`) {
    const enrollment = await this.prisma.mfaEnrollment.findFirst({
      where: { userId, expiresAt: { gt: new Date() } },
    });
    if (!enrollment || !this.mfa.verify(this.mfa.decrypt(enrollment.secretEnvelope), code)) {
      await this.recordCredentialFailure(throttleKey);
      throw new UnauthorizedException({
        error: {
          code: 'INVALID_MFA',
          message: 'Authenticator code is invalid or enrollment expired',
        },
      });
    }
  }

  async completeMfaForVerifiedUser(userId: string, code: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active' || user.mfaSecret)
      throw new UnauthorizedException('Authenticator enrollment is unavailable');
    const enrollment = await this.prisma.mfaEnrollment.findFirst({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
    });
    if (!enrollment) throw new BadRequestException('MFA enrollment is missing or expired');
    const secret = this.mfa.decrypt(enrollment.secretEnvelope);
    if (!this.mfa.verify(secret, code)) {
      await this.recordCredentialFailure(`password:${user.email}`);
      throw new UnauthorizedException({
        error: { code: 'INVALID_MFA', message: 'Authenticator code is invalid' },
      });
    }
    const recoveryCodes = Array.from({ length: 10 }, () => this.newRecoveryCode());
    const director = requiresAuthenticator(user.roleAssignments);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id, mfaSecret: null, authVersion: user.authVersion },
        data: {
          mfaSecret: this.mfa.encrypt(secret),
          ...(director && { authVersion: { increment: 1 } }),
        },
      }),
      // A passkey-only session from before setup must not become usable after setup.
      ...(director
        ? [
            this.prisma.staffRefreshSession.updateMany({
              where: { userId, revokedAt: null },
              data: { revokedAt: new Date() },
            }),
          ]
        : []),
      this.prisma.mfaEnrollment.delete({ where: { userId: user.id } }),
      this.prisma.staffMfaRecoveryCode.deleteMany({ where: { userId: user.id } }),
      this.prisma.staffMfaRecoveryCode.createMany({
        data: await Promise.all(
          recoveryCodes.map(async (recoveryCode) => ({
            userId: user.id,
            codeHash: await this.hashRecoveryCode(user.id, recoveryCode),
          })),
        ),
      }),
    ]);
    await this.clearCredentialFailures(`password:${user.email}`);
    return { ...(await this.issueSession(user.id, Date.now(), 'authenticator')), recoveryCodes };
  }

  async stepUp(userId: string, code?: string, mfaAt?: number, familyId?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        error: { code: 'USER_INACTIVE', message: 'User not active' },
      });
    }
    if (user.mfaSecret) {
      if (!code) {
        throw new UnauthorizedException({
          error: { code: 'MFA_CODE_REQUIRED', message: 'A fresh authenticator code is required' },
        });
      }
      if (!(await this.verifyMfaCode(user.id, user.mfaSecret, code))) {
        throw new UnauthorizedException({
          error: { code: 'INVALID_MFA', message: 'Authenticator or recovery code is invalid' },
        });
      }
    } else if (!mfaAt || mfaAt > Date.now() + 30_000 || Date.now() - mfaAt > 5 * 60_000) {
      throw new UnauthorizedException({
        error: {
          code: 'SSO_REAUTH_REQUIRED',
          message: 'Sign in with company SSO again to refresh MFA assurance',
        },
      });
    }
    return {
      stepUpToken: this.jwtGuard.signJwt(
        {
          sub: user.id,
          type: 'step_up',
          ...(familyId && code && user.mfaSecret ? { fid: familyId, jti: randomUUID() } : {}),
        },
        300,
      ),
    };
  }

  verifyStepUp(token: string | undefined, userId: string) {
    if (!token) return false;
    try {
      const payload = this.jwtGuard.verifyJwt(token);
      return payload.type === 'step_up' && payload.sub === userId;
    } catch {
      return false;
    }
  }

  // Transfer a fresh, unrotated browser family. No bearer or refresh credential
  // travels through the return URL. Pending families cannot authorize API calls.
  async startNativeTransfer(
    user: { id: string; familyId?: string },
    cookie: string,
    challenge: string,
  ) {
    if (!user.familyId || !cookie || !/^[a-f0-9]{64}$/.test(challenge))
      return this.invalidRefresh();
    const code = randomBytes(32).toString('hex');
    const now = new Date();
    const claimed = await this.prisma.staffRefreshSession.updateMany({
      where: {
        id: user.familyId,
        userId: user.id,
        tokenHash: this.hashRefreshToken(cookie),
        mobilePlatform: null,
        mobileDeviceId: null,
        rotatedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
        idleUntil: { gt: now },
        createdAt: { gt: new Date(Date.now() - 120_000) },
      },
      data: {
        tokenHash: digest('native-transfer:' + code + ':' + challenge),
        mobilePlatform: 'pending',
        mobileSeenAt: now,
      },
    });
    if (claimed.count !== 1) return this.invalidRefresh();
    return { code };
  }

  async exchangeNativeTransfer(code: string, verifier: string) {
    if (!/^[a-f0-9]{64}$/.test(code) || !/^[a-f0-9]{64}$/.test(verifier))
      return this.invalidRefresh();
    const token = this.newRefreshToken();
    const claimed = await this.prisma.staffRefreshSession.updateMany({
      where: {
        tokenHash: digest('native-transfer:' + code + ':' + digest(verifier)),
        mobilePlatform: 'pending',
        mobileSeenAt: { gt: new Date(Date.now() - 60_000) },
        revokedAt: null,
        rotatedAt: null,
        mobileDeviceId: null,
      },
      data: { tokenHash: this.hashRefreshToken(token) },
    });
    if (claimed.count !== 1) return this.invalidRefresh();
    return this.refresh(token);
  }

  /** Refresh an expired access token using a valid refresh token. */
  async refresh(refreshToken: string) {
    if (!/^srt_[A-Za-z0-9_-]{43}$/.test(refreshToken)) return this.invalidRefresh();
    const tokenHash = this.hashRefreshToken(refreshToken);
    const nextToken = this.newRefreshToken();
    try {
      const rotated = await this.prisma.$transaction(async (tx) => {
        const session = await tx.staffRefreshSession.findUnique({
          where: { tokenHash },
          include: { user: { include: { roleAssignments: true } } },
        });
        if (!session) return null;
        if (session.rotatedAt || session.revokedAt || session.expiresAt <= new Date()) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        if (
          session.user.status !== 'active' ||
          (session.user.invitedAt && !session.user.roleAssignments.length)
        ) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        const privileged = session.user.roleAssignments.some((assignment) =>
          MFA_ROLES.has(assignment.role),
        );
        if (
          (privileged && !session.mfaAt) ||
          (requiresAuthenticator(session.user.roleAssignments) && !session.user.mfaSecret)
        ) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        // Legacy families have no root with id equal to familyId. They keep the deadline recorded at issue.
        const root = await tx.staffRefreshSession.findUnique({
          where: { id: session.familyId },
          select: { id: true },
        });
        const deadline = root ? await sessionDeadline(tx, session.userId, session.familyId) : null;
        const remaining = Math.floor(
          (Math.min(deadline?.idleUntil ?? Infinity, session.expiresAt.getTime()) - Date.now()) /
            1000,
        );
        if (remaining <= 0) return null;
        const claimed = await tx.staffRefreshSession.updateMany({
          where: { id: session.id, rotatedAt: null, revokedAt: null },
          data: { rotatedAt: new Date() },
        });
        if (claimed.count !== 1) {
          await tx.staffRefreshSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return null;
        }
        await tx.staffRefreshSession.create({
          data: {
            userId: session.userId,
            familyId: session.familyId,
            tokenHash: this.hashRefreshToken(nextToken),
            expiresAt: session.expiresAt,
            mfaAt: session.mfaAt,
          },
        });
        return {
          accessToken: this.jwtGuard.signJwt(
            {
              sub: session.user.id,
              email: session.user.email,
              type: 'access',
              av: session.user.authVersion,
              ...(deadline
                ? {
                    fid: deadline.familyId,
                    idleUntil: deadline.idleUntil,
                    sessionUntil: deadline.expiresAt,
                  }
                : {}),
              ...(session.mfaAt ? { mfaAt: session.mfaAt.getTime() } : {}),
            },
            Math.min(600, remaining),
          ),
          refreshToken: nextToken,
          user: {
            id: session.user.id,
            email: session.user.email,
            name: session.user.name,
            ...(session.user.isTestAccount && { isTestAccount: true }),
            ...(/\bsupervisor\b/i.test(session.user.jobTitle ?? '') && { supervisor: true }),
            roles: session.user.roleAssignments
              .map(staffAssignment)
              .filter((r) => r.role !== 'hotel_manager' || r.scope !== 'unassigned')
              .map((assignment) => ({
                role: assignment.role,
                propertyId: assignment.propertyId,
                outletId: assignment.outletId,
              })),
          },
        };
      });
      if (!rotated) return this.invalidRefresh();
      return rotated;
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException)
        return this.invalidRefresh();
      // A database timeout is not evidence of a revoked session. Refuse the
      // request without instructing every active till to discard its session.
      this.logger.warn('Staff session refresh temporarily unavailable');
      throw new ServiceUnavailableException('Please retry session refresh.');
    }
  }

  // A separate device credential reopens the same revocable family. Ordinary
  // browser refresh tokens retain the existing absolute and inactivity limits.
  async rememberNative(actor: { id: string; familyId?: string }, cookie: string, refresh: string) {
    if (!actor.familyId || !cookie || !refresh) return this.invalidRefresh();
    const id = actor.familyId;
    const root = await this.prisma.staffRefreshSession.findUnique({
      where: { id },
      include: { user: { select: { authVersion: true } } },
    });
    if (
      !root?.mobileDeviceId ||
      root.userId !== actor.id ||
      root.familyId !== id ||
      root.revokedAt ||
      !['android', 'ios'].includes(root.mobilePlatform || '') ||
      root.mobileVersion?.startsWith('sku-') ||
      root.createdAt.getTime() < Date.now() - 180000
    )
      return this.invalidRefresh();
    await assertMobileDevice(this.prisma, id, cookie);
    await sessionDeadline(this.prisma, actor.id, id);
    const active = await this.prisma.staffRefreshSession.findFirst({
      where: {
        familyId: id,
        tokenHash: this.hashRefreshToken(refresh),
        rotatedAt: null,
        revokedAt: null,
      },
    });
    if (!active) return this.invalidRefresh();
    const secret = randomBytes(32).toString('hex');
    await this.prisma
      .$executeRaw`INSERT INTO native_resume(family_id,device_id,verifier,auth_version)
    VALUES (${id},${root.mobileDeviceId},${digest('native:' + secret)},${root.user.authVersion})
    ON CONFLICT(device_id) DO UPDATE SET family_id=excluded.family_id,verifier=excluded.verifier,auth_version=excluded.auth_version,enrolled_at=now()`;
    return { resumeToken: secret };
  }
  async resumeNative(secret: string, cookie: string, platform: string) {
    if (!cookie || !/^[a-f0-9]{64}$/.test(secret)) return this.invalidRefresh();
    const verifier = digest('native:' + secret);
    const [row] = await this.prisma.$queryRaw<
      { family_id: string; device_id: string; auth_version: number }[]
    >`SELECT family_id,device_id,auth_version FROM native_resume WHERE verifier=${verifier}`;
    if (!row) return this.invalidRefresh();
    const id = row.family_id;
    const root = await this.prisma.staffRefreshSession.findUnique({
      where: { id },
      include: { user: { include: { roleAssignments: true } } },
    });
    if (
      !root ||
      root.revokedAt ||
      root.familyId !== id ||
      root.mobileDeviceId !== row.device_id ||
      root.mobilePlatform !== platform ||
      root.user.status !== 'active' ||
      !root.user.roleAssignments.length ||
      root.user.authVersion !== row.auth_version
    )
      return this.invalidRefresh();
    await assertMobileDevice(this.prisma, id, cookie);
    const { policy } = await readStaffTimeouts(this.prisma, root.user.propertyId);
    const now = Date.now(),
      expiresAt = new Date(now + policy.loginHours * 3600000),
      idleUntil = new Date(Math.min(+expiresAt, now + policy.idleMinutes * 60000));
    const token = this.newRefreshToken();
    await this.prisma.$transaction(async (tx) => {
      const [grant] = await tx.$queryRaw<
        { family_id: string }[]
      >`SELECT family_id FROM native_resume WHERE family_id=${id} AND verifier=${verifier} FOR UPDATE`;
      if (!grant) return this.invalidRefresh();
      const result = await tx.staffRefreshSession.updateMany({
        where: {
          id,
          revokedAt: null,
          mobileDeviceId: row.device_id,
          user: { authVersion: row.auth_version, status: 'active' },
        },
        data: { idleUntil, expiresAt, idleMinutes: policy.idleMinutes },
      });
      if (result.count !== 1) return this.invalidRefresh();
      await tx.staffRefreshSession.updateMany({
        where: { familyId: id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: new Date() },
      });
      await tx.staffRefreshSession.create({
        data: {
          userId: root.userId,
          familyId: id,
          tokenHash: this.hashRefreshToken(token),
          expiresAt,
          mfaAt: root.mfaAt,
        },
      });
    });
    return this.refresh(token);
  }
  async clock(user: { id: string; familyId?: string }, activity = false) {
    return user.familyId
      ? sessionDeadline(this.prisma, user.id, user.familyId, activity)
      : { legacy: true };
  }

  async logout(refreshToken: string) {
    if (/^srt_[A-Za-z0-9_-]{43}$/.test(refreshToken)) {
      const session = await this.prisma.staffRefreshSession.findUnique({
        where: { tokenHash: this.hashRefreshToken(refreshToken) },
      });
      if (session) {
        await this.prisma.staffRefreshSession.updateMany({
          where: { familyId: session.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }
    return { revoked: true };
  }

  async verifyMfaCode(userId: string, secretEnvelope: string, code: string) {
    if (/^\d{6}$/.test(code)) return this.mfa.verify(this.mfa.decrypt(secretEnvelope), code);
    const normalized = code.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(normalized)) return false;
    const now = new Date();
    const consumed = await this.prisma.staffMfaRecoveryCode.updateMany({
      where: {
        userId,
        codeHash: await this.hashRecoveryCode(userId, normalized),
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
    return consumed.count === 1;
  }

  async isCredentialLocked(principal: string) {
    const state = await this.prisma.staffAuthThrottle.findUnique({
      where: { principalHash: await this.hashPrincipal(principal) },
    });
    return Boolean(state?.lockedUntil && state.lockedUntil > new Date());
  }

  async recordCredentialFailure(principal: string) {
    const principalHash = await this.hashPrincipal(principal);
    const now = new Date();
    // A single PostgreSQL upsert keeps parallel attempts from losing increments.
    const [state] = await this.prisma.$queryRaw<
      Array<{ failedAttempts: number; lockedUntil: Date | null }>
    >`
      INSERT INTO "staff_auth_throttles"
        ("principalHash", "failedAttempts", "windowStartedAt", "lockedUntil", "updatedAt")
      VALUES (${principalHash}, 1, ${now}, NULL, ${now})
      ON CONFLICT ("principalHash") DO UPDATE SET
        "failedAttempts" = CASE
          WHEN "staff_auth_throttles"."windowStartedAt" <= ${new Date(now.getTime() - AUTH_FAILURE_WINDOW_MS)}
            THEN 1
          ELSE "staff_auth_throttles"."failedAttempts" + 1
        END,
        "windowStartedAt" = CASE
          WHEN "staff_auth_throttles"."windowStartedAt" <= ${new Date(now.getTime() - AUTH_FAILURE_WINDOW_MS)}
            THEN ${now}
          ELSE "staff_auth_throttles"."windowStartedAt"
        END,
        "lockedUntil" = CASE
          WHEN "staff_auth_throttles"."windowStartedAt" <= ${new Date(now.getTime() - AUTH_FAILURE_WINDOW_MS)}
            THEN NULL
          WHEN "staff_auth_throttles"."failedAttempts" + 1 >= ${AUTH_FAILURE_LIMIT}
            THEN ${new Date(now.getTime() + AUTH_LOCK_DURATION_MS)}
          ELSE "staff_auth_throttles"."lockedUntil"
        END,
        "updatedAt" = ${now}
      RETURNING "failedAttempts", "lockedUntil"
    `;
    if (state?.failedAttempts === AUTH_FAILURE_LIMIT && state.lockedUntil) {
      this.logger.warn({
        event: 'security.staff_credential_locked',
        severity: 'warning',
        credentialKind: principal.startsWith('badge:') ? 'staff_badge' : 'staff_account',
        principalHash,
        failedAttempts: state.failedAttempts,
        lockedUntil: state.lockedUntil.toISOString(),
      });
    }
  }

  async clearCredentialFailures(principal: string) {
    return this.prisma.staffAuthThrottle.deleteMany({
      where: { principalHash: await this.hashPrincipal(principal) },
    });
  }

  private invalidRefresh(): never {
    throw new UnauthorizedException({
      error: { code: 'INVALID_REFRESH', message: 'Refresh token is invalid or expired' },
    });
  }

  private invalidCredentials(): never {
    throw new UnauthorizedException({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid sign-in details or password' },
    });
  }

  private newRefreshToken() {
    return `srt_${randomBytes(32).toString('base64url')}`;
  }

  async bindMobileDevice(token: string, cookie: string, platform: string, version?: string) {
    const row = await this.prisma.staffRefreshSession.findUniqueOrThrow({
      where: { tokenHash: this.hashRefreshToken(token) },
      include: {
        user: {
          select: {
            name: true,
            roleAssignments: true,
            propertyId: true,
            property: { select: { approvedMobileOnly: true } },
          },
        },
      },
    });
    const propertyId = row.user.propertyId;
    if (!propertyId) throw new ForbiddenException('No staff property assigned.');
    const sku = platform === 'android' && version?.startsWith('sku-');
    if (sku) platform = skuPlatform;
    const key = { propertyId, digest: digest(cookie) };
    const device = await this.prisma.staffDevice.upsert({
      where: { propertyId_digest: key },
      create: { ...key, platform, lastUser: row.user.name },
      update: { seenAt: new Date(), lastUser: row.user.name },
    });
    // A one-time browser transfer rotates once before its first device binding.
    const firstBinding =
      platform === 'windows' &&
      (row.id === row.familyId
        ? !row.mobileDeviceId
        : !!(await this.prisma.staffRefreshSession.findFirst({
            where: {
              id: row.familyId,
              mobileDeviceId: null,
              mobilePlatform: 'pending',
              revokedAt: null,
            },
            select: { id: true },
          })));
    const bound = await this.prisma.staffRefreshSession.updateMany({
      where: {
        id: row.familyId,
        revokedAt: null,
        OR: [{ mobileDeviceId: null }, { mobileDeviceId: device.id }],
      },
      data: {
        mobileDeviceId: device.id,
        mobilePlatform: platform,
        ...(version ? { mobileVersion: version } : {}),
        mobileSeenAt: new Date(),
      },
    });
    if (
      !bound.count ||
      device.status === 'blocked' ||
      device.platform !== platform ||
      (platform === 'windows' && (device.status !== 'approved' || !device.terminal)) ||
      (row.user.property?.approvedMobileOnly && device.status !== 'approved')
    ) {
      await this.logout(token);
      throw new ForbiddenException({
        error: {
          code: 'DEVICE_APPROVAL',
          message:
            'Device ' +
            device.id.slice(0, 8) +
            (platform === skuPlatform
              ? ' requires approval in QR Admin → Software & Devices → Hotel SKU. Sign in again after approval.'
              : platform === 'windows'
                ? ' requires approval in QR Admin → POS terminals. Sign in again after approval.'
                : ' requires approval in QR Admin → Staff mobile. Sign in again after approval.'),
        },
      });
    }
    try {
      if (sku) await checkSkuAccess(this.prisma, device);
      if (platform === 'android' || platform === 'ios')
        checkVersion(
          (await releases(this.prisma, propertyId)).find((r) => r.platform === platform),
          version,
        );
      androidProfile(device, row.user.roleAssignments, version);
      const policy = checkTerminal(device, row.user.roleAssignments);
      if (policy?.channel === 'stable' && !/^\d+\.\d+\.\d+$/.test(version ?? ''))
        throw new ForbiddenException('This terminal requires a stable Windows release.');
      // Only a new, approved Windows family receives the terminal clock. Refresh
      // rotation must never restart the maximum shift duration.
      if (policy && firstBinding && !policy.idleLock) {
        const hours = policy.shiftHours ?? 24;
        const expiresAt = new Date(Date.now() + hours * 3600000);
        const changed = await this.prisma.staffRefreshSession.updateMany({
          where: { familyId: row.familyId, revokedAt: null, id: { in: [row.familyId, row.id] } },
          data: { expiresAt, idleUntil: expiresAt, idleMinutes: hours * 60 },
        });
        if (!changed.count) throw new ForbiddenException('Sign in again on this terminal.');
      }
    } catch (e) {
      await this.logout(token);
      throw e;
    }
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private hashPrincipal(principal: string) {
    return authLookupDigest(principal.trim().toLowerCase());
  }

  private hashRecoveryCode(userId: string, code: string) {
    return authLookupDigest(`${userId}:${code.trim().toUpperCase()}`);
  }

  private newRecoveryCode() {
    const bytes = randomBytes(12);
    const value = Array.from(bytes, (byte) => RECOVERY_ALPHABET[byte & 31]).join('');
    return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}`;
  }

  private async requirePassword(email: string, password: string) {
    const user = await this.passwordAccount(email);
    const throttleKey = 'password:' + (user?.email ?? email.trim().toLowerCase());
    if (await this.isCredentialLocked(throttleKey)) {
      await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
      return this.invalidCredentials();
    }
    const passwordMatches = await verifyPassword(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || user.status !== 'active' || !user.passwordHash || !passwordMatches) {
      if (user) await this.recordCredentialFailure(throttleKey);
      return this.invalidCredentials();
    }
    return user;
  }
}
