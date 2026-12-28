import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { deviceCookie } from './mobile-device.js';
import {
  Controller,
  Delete,
  ForbiddenException,
  Param,
  ParseUUIDPipe,
  Post,
  Body,
  Get,
  Header,
  HttpCode,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ConfigService } from '@nestjs/config';
import {
  MfaConfirmationSchema,
  MfaEnrollmentSchema,
  MfaStepUpSchema,
  AcceptStaffCredentialSchema,
  BadgeLoginSchema,
  ChangeStaffPasswordSchema,
  PasskeySignInSchema,
  PasskeyRegistrationSchema,
  RefreshSessionSchema,
  StaffCredentialTokenSchema,
  SsoExchangeSchema,
  StaffLoginSchema,
  MobileStaffLoginSchema,
  MobileStaffRefreshSchema,
  StaffSuperAdminSetupSchema,
  ChangeOwnBadgePinSchema,
} from '@hotelqr/contracts';
import type {
  MfaConfirmation,
  MfaEnrollment,
  MfaStepUp,
  AcceptStaffCredential,
  BadgeLogin,
  ChangeStaffPassword,
  PasskeySignIn,
  PasskeyRegistration,
  RefreshSession,
  StaffCredentialToken,
  SsoExchange,
  StaffLogin,
  MobileStaffLogin,
  MobileStaffRefresh,
  StaffSuperAdminSetup,
} from '@hotelqr/contracts';
import { AuthService } from './auth.service.js';
import { Public } from './public.decorator.js';
import { SsoService } from './sso.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { Throttle } from '@nestjs/throttler';
import { ModernAuthService } from './modern-auth.service.js';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { StaffManagementService } from './staff-management.service.js';
import { StaffSetupService } from './staff-setup.service.js';
import { StaffAuthThemeService } from './staff-auth-theme.service.js';
import { StaffCardsService } from './staff-cards.service.js';
import { AuthBrandingService } from './auth-branding.service.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly ssoService: SsoService,
    private readonly modernAuth: ModernAuthService,
    private readonly staffManagement: StaffManagementService,
    private readonly staffSetup: StaffSetupService,
    private readonly config: ConfigService,
    private readonly authThemes: StaffAuthThemeService,
    private readonly authBranding: AuthBrandingService,
    private readonly staffCards: StaffCardsService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Post('assistance/start')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async startAssistance(
    @Req() req: FastifyRequest,
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            propertyId: z.string().uuid(),
            staffId: z.string().uuid(),
            reason: z.string().trim().min(8).max(300),
          })
          .strict(),
      ),
    )
    body: { propertyId: string; staffId: string; reason: string },
  ) {
    const origin = this.config.get<string>('superAdmin.publicOrigin'),
      staff = this.config.get<string>('staff.publicOrigin');
    if (!origin || req.headers.origin !== origin || !staff?.startsWith('https://'))
      throw new ForbiddenException();
    const proof = req.headers['x-step-up-token'];
    return {
      ...(await this.authService.assist(
        actor,
        body,
        typeof proof === 'string' ? proof : undefined,
      )),
      staff,
    };
  }
  @Public()
  @Post('assistance/claim')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  claimAssistance(
    @Req() req: FastifyRequest,
    @Body(new ZodValidationPipe(z.object({ code: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) })))
    body: { code: string },
  ) {
    if (!req.headers.origin || req.headers.origin !== this.config.get<string>('staff.publicOrigin'))
      throw new ForbiddenException();
    return this.authService.claim(body.code);
  }
  @Public()
  @Post('assistance/end')
  @HttpCode(200)
  endAssistance(@Req() req: FastifyRequest) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer assist_')) throw new ForbiddenException();
    return this.authService.endAssistance(auth.slice(7));
  }
  @Public()
  @Get('setup/status')
  @Throttle({ default: { limit: 30, ttl: 60_000, blockDuration: 60_000 } })
  staffSetupStatus() {
    return this.staffSetup.status();
  }

  @Public()
  @Post('setup')
  @HttpCode(201)
  @Throttle({ default: { limit: 5, ttl: 60_000, blockDuration: 15 * 60_000 } })
  createStaffSuperAdmin(
    @Req() request: FastifyRequest,
    @Body(new ZodValidationPipe(StaffSuperAdminSetupSchema)) body: StaffSuperAdminSetup,
  ) {
    return this.staffSetup.create(body, {
      ip: request.ip,
      userAgent: String(request.headers['user-agent'] ?? ''),
    });
  }

  private posDevice(req: FastifyRequest) {
    const agent = req.headers['user-agent'] ?? '';
    const cookie = req.cookies[deviceCookie] ?? '';
    const version = agent.match(/^HotelQRStaff\/(\d{1,4}\.\d{1,4}\.\d{1,4}) Android$/)?.[1];
    if (version && Number(version.split('.')[0]) >= 3) return { cookie, version };
    if (!/HotelQRDesktop\/\d+/.test(agent))
      throw new ForbiddenException('Use an approved staff station.');
    return cookie;
  }

  @Public()
  @Get('profiles')
  @Header('Cache-Control', 'no-store')
  profiles(@Req() req: FastifyRequest) {
    return this.authService.profiles(this.posDevice(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('profiles')
  @Throttle({ default: { limit: 10, ttl: 60000, blockDuration: 60000 } })
  saveProfile(
    @Req() req: FastifyRequest,
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z.discriminatedUnion('action', [
          z
            .object({
              action: z.literal('save'),
              password: z.string().min(1).max(256),
              pin: z.string().regex(/^\d{6}$/),
            })
            .strict(),
          z.object({ action: z.literal('remove'), password: z.string().min(1).max(256) }).strict(),
        ]),
      ),
    )
    body: { password: string; pin?: string },
  ) {
    return this.authService.saveProfile(this.posDevice(req), actor, body.password, body.pin);
  }

  @Public()
  @Post('profiles/login')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60000, blockDuration: 60000 } })
  async profileLogin(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            id: z.string().uuid(),
            printProfileId: z.string().uuid().optional(),
            pin: z.string().regex(/^\d{6}$/),
            mfaCode: z.string().max(64).optional(),
          })
          .strict(),
      ),
    )
    body: { id: string; pin: string; mfaCode?: string; printProfileId?: string },
  ) {
    return this.attachRefreshCookie(
      await this.authService.profileLogin(
        this.posDevice(req),
        body.id,
        body.pin,
        body.mfaCode,
        body.printProfileId,
      ),
      reply,
    );
  }

  @Public()
  @Post('login')
  // Hotel staff commonly share one NAT address. Credential-level lockout in
  // AuthService remains the primary brute-force control, while this wider
  // source limit prevents a handful of legitimate MFA sign-ins from blocking
  // every employee on the property network.
  @Throttle({ default: { limit: 60, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(StaffLoginSchema)) body: StaffLogin,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.attachRefreshCookie(
      await this.authService.login(body.email, body.password, body.mfaCode),
      reply,
    );
  }

  @Public()
  @Post('mobile/login')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  async mobileLogin(@Body(new ZodValidationPipe(MobileStaffLoginSchema)) body: MobileStaffLogin) {
    const session = await this.authService.login(body.email, body.password, body.mfaCode);
    if (!session.user.roles.some((role) => role.role === body.appRole)) {
      await this.authService.logout(session.refreshToken);
      throw new ForbiddenException({
        error: {
          code: 'APP_ROLE_REQUIRED',
          message: `This account is not assigned to the ${body.appRole} app`,
        },
      });
    }
    return session;
  }

  @Public()
  @Post('mfa/enroll')
  @Throttle({ default: { limit: 5, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  enrollMfa(@Body(new ZodValidationPipe(MfaEnrollmentSchema)) body: MfaEnrollment) {
    return this.authService.startMfaEnrollment(body.email, body.password);
  }

  @Public()
  @Post('mfa/confirm')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  async confirmMfa(
    @Body(new ZodValidationPipe(MfaConfirmationSchema)) body: MfaConfirmation,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.attachRefreshCookie(
      await this.authService.confirmMfaEnrollment(body.email, body.password, body.code),
      reply,
    );
  }

  @Get('session/clock')
  @UseGuards(JwtAuthGuard)
  clock(@CurrentUser() user: StaffUserData) {
    return this.authService.clock(user);
  }
  @Post('session/activity')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  activity(@CurrentUser() user: StaffUserData) {
    return this.authService.clock(user, true);
  }

  @Post('mfa/step-up')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  stepUp(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(MfaStepUpSchema)) body: MfaStepUp,
  ) {
    return this.authService.stepUp(user.id, body.code, user.mfaAt, user.familyId);
  }

  @Public()
  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000, blockDuration: 60_000 } })
  @HttpCode(200)
  async refresh(
    @Body(new ZodValidationPipe(RefreshSessionSchema)) body: RefreshSession,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.attachRefreshCookie(
      await this.authService.refresh(body.refreshToken ?? request.cookies.hqr_staff_refresh ?? ''),
      reply,
    );
  }

  @Public()
  @Post('mobile/refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000, blockDuration: 60_000 } })
  @HttpCode(200)
  async mobileRefresh(
    @Body(new ZodValidationPipe(MobileStaffRefreshSchema)) body: MobileStaffRefresh,
  ) {
    const session = await this.authService.refresh(body.refreshToken);
    if (!session.user.roles.some((role) => role.role === body.appRole)) {
      await this.authService.logout(session.refreshToken);
      throw new ForbiddenException({
        error: {
          code: 'APP_ROLE_REQUIRED',
          message: `This account is not assigned to the ${body.appRole} app`,
        },
      });
    }
    return session;
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(
    @Body(new ZodValidationPipe(RefreshSessionSchema)) body: RefreshSession,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.logout(
      body.refreshToken ?? request.cookies.hqr_staff_refresh ?? '',
    );
    reply.clearCookie('hqr_staff_refresh', this.refreshCookieOptions());
    return result;
  }

  @Public()
  @Get('sso/status')
  @Header('Cache-Control', 'no-store')
  async ssoStatus() {
    return {
      nativeTransfer: true,
      androidPasskeys: this.modernAuth.capabilities().androidPasskeys,
      ...(await this.ssoService.status()),
      hotelName: (await this.authBranding.read()).hotelName,
      theme: await this.authThemes.publicTheme(),
    };
  }

  @Public()
  @Get('branding')
  @Header('Cache-Control', 'no-store')
  publicBranding() {
    return this.authBranding.read();
  }

  @Public()
  @Get('guest-appearance')
  @Header('Cache-Control', 'no-store')
  publicGuestAppearance() {
    return this.authBranding.guestAppearance();
  }

  @UseGuards(JwtAuthGuard)
  @Post('passkeys/registration/options')
  @HttpCode(200)
  passkeyRegistrationOptions(@CurrentUser() user: StaffUserData, @Query('portal') portal?: string) {
    return this.modernAuth.registrationOptions(user.id, portal);
  }

  @UseGuards(JwtAuthGuard)
  @Post('passkeys/registration/verify')
  @HttpCode(200)
  verifyPasskeyRegistration(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(PasskeyRegistrationSchema)) body: PasskeyRegistration,
    @Query('portal') portal?: string,
  ) {
    return this.modernAuth.verifyRegistration(
      user.id,
      body.challengeId,
      body.response as unknown as RegistrationResponseJSON,
      body.name,
      portal,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('passkeys')
  listPasskeys(@CurrentUser() user: StaffUserData) {
    return this.modernAuth.listPasskeys(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('passkeys/:id')
  removePasskey(@CurrentUser() user: StaffUserData, @Param('id') id: string) {
    return this.modernAuth.removePasskey(user.id, id);
  }

  @Public()
  @Post('passkeys/authentication/options')
  @Throttle({ default: { limit: 20, ttl: 60_000, blockDuration: 60_000 } })
  @HttpCode(200)
  passkeyAuthenticationOptions(@Query('portal') portal?: string) {
    return this.modernAuth.authenticationOptions(portal);
  }

  @Public()
  @Post('passkeys/authentication/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async verifyPasskeyAuthentication(
    @Body(new ZodValidationPipe(PasskeySignInSchema)) body: PasskeySignIn,
    @Query('portal') portal: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if ('authenticatorChallenge' in body) {
      const session = await this.modernAuth.finishPasskeySignIn(
        body.authenticatorChallenge,
        body.mfaCode,
      );
      return this.attachRefreshCookie(session, reply);
    }
    const result = await this.modernAuth.verifyAuthentication(
      body.challengeId,
      body.response as unknown as AuthenticationResponseJSON,
      portal,
    );
    if ('authenticatorChallenge' in result) return result;
    return this.attachRefreshCookie(result, reply);
  }

  @Public()
  @Post('badge/login')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  async loginWithBadge(
    @Body(new ZodValidationPipe(BadgeLoginSchema)) body: BadgeLogin,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.modernAuth.loginWithBadge(body.credential, body.pin, body.mfaCode);
    if ('enrollment' in session) return session;
    return this.attachRefreshCookie(session, reply);
  }

  @Public()
  @Post('credentials/inspect')
  @Throttle({ default: { limit: 20, ttl: 60_000, blockDuration: 60_000 } })
  @HttpCode(200)
  inspectStaffCredential(
    @Body(new ZodValidationPipe(StaffCredentialTokenSchema)) body: StaffCredentialToken,
  ) {
    return this.staffManagement.inspectCredential(body.token);
  }

  @Public()
  @Post('credentials/complete')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  completeStaffCredential(
    @Body(new ZodValidationPipe(AcceptStaffCredentialSchema)) body: AcceptStaffCredential,
  ) {
    return this.staffManagement.acceptCredential(
      body.token,
      body.password,
      body.profile,
      body.badgePin,
    );
  }

  @Public()
  @Post('credentials/badge-pin')
  @Throttle({ default: { limit: 10, ttl: 60000, blockDuration: 300000 } })
  @HttpCode(200)
  completeBadgePin(
    @Body(
      new ZodValidationPipe(
        StaffCredentialTokenSchema.extend({ badgePin: z.string().regex(/^\d{6}$/) }).strict(),
      ),
    )
    body: {
      token: string;
      badgePin: string;
    },
  ) {
    return this.staffManagement.completeBadgeSetup(body.token, body.badgePin);
  }

  @UseGuards(JwtAuthGuard)
  @Post('password/change')
  @HttpCode(200)
  async changePassword(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(ChangeStaffPasswordSchema)) body: ChangeStaffPassword,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.staffManagement.changePassword(
      user.id,
      body.currentPassword,
      body.newPassword,
    );
    reply.clearCookie('hqr_staff_refresh', this.refreshCookieOptions());
    return result;
  }

  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  listSessions(@CurrentUser() user: StaffUserData) {
    return this.staffManagement.listOwnSessions(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('sessions')
  async revokeOwnSessions(
    @CurrentUser() user: StaffUserData,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.staffManagement.revokeOwnSessions(user.id);
    reply.clearCookie('hqr_staff_refresh', this.refreshCookieOptions());
    return result;
  }

  @Public()
  @Get('sso/start')
  async startSso(@Res() reply: FastifyReply) {
    const start = await this.ssoService.start();
    reply.setCookie('hqr_sso_browser', start.browser, {
      path: '/api/v1/auth/sso',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 600,
    });
    return reply.redirect(start.url);
  }

  @UseGuards(JwtAuthGuard)
  @Get('badges')
  ownBadges(@CurrentUser() user: StaffUserData) {
    return this.modernAuth.listOwnBadges(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('badges/:id/pdf')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async ownBadgePdf(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() reply: FastifyReply,
  ) {
    const file = await this.staffCards.ownBadgePdf(user.id, id);
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', 'attachment; filename="hotelqr-staff-badge.pdf"')
      .type('application/pdf')
      .send(Buffer.from(file.data));
  }

  @UseGuards(JwtAuthGuard)
  @Post('badges/:id/pin')
  ownBadgePin(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ChangeOwnBadgePinSchema))
    body: { currentPin: string; newPin: string },
  ) {
    return this.modernAuth.changeOwnBadgePin(user.id, id, body.currentPin, body.newPin);
  }

  @Public()
  @Get('sso/callback')
  async ssoCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    if (providerError)
      return reply.redirect(`/sso/callback?error=${encodeURIComponent(providerError)}`);
    try {
      const exchangeCode = await this.ssoService.callback(
        code,
        state,
        request.cookies.hqr_sso_browser,
      );
      return reply.redirect(`/sso/callback?code=${encodeURIComponent(exchangeCode)}`);
    } catch {
      return reply.redirect('/sso/callback?error=verification_failed');
    }
  }

  @Public()
  @Post('sso/exchange')
  @HttpCode(200)
  async exchangeSso(
    @Body(new ZodValidationPipe(SsoExchangeSchema)) body: SsoExchange,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.ssoService.exchange(
      body.code,
      request.cookies.hqr_sso_browser,
      body.mfaCode,
    );
    if ('enrollment' in session) return session;
    reply.clearCookie('hqr_sso_browser', {
      path: '/api/v1/auth/sso',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
    });
    return this.attachRefreshCookie(session, reply);
  }

  @Post('native/transfer')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async transfer(
    @CurrentUser() user: StaffUserData,
    @Req() req: FastifyRequest,
    @Body(
      new ZodValidationPipe(z.object({ challenge: z.string().regex(/^[a-f0-9]{64}$/) }).strict()),
    )
    body: { challenge: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const grant = await this.authService.startNativeTransfer(
      user,
      req.cookies.hqr_staff_refresh ?? '',
      body.challenge,
    );
    reply.clearCookie('hqr_staff_refresh', this.refreshCookieOptions());
    return grant;
  }

  @Public()
  @Post('native/exchange')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async exchangeNative(
    @Body(
      new ZodValidationPipe(
        z.object({ code: z.string().length(64), verifier: z.string().length(64) }).strict(),
      ),
    )
    body: { code: string; verifier: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (!/HotelQRStaff\/\d+/.test(String(reply.request.headers['user-agent'] ?? '')))
      throw new ForbiddenException('Use the native staff app.');
    return this.attachRefreshCookie(
      await this.authService.exchangeNativeTransfer(body.code, body.verifier),
      reply,
    );
  }

  @Post('native/remember')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  rememberNative(@CurrentUser() user: StaffUserData, @Req() req: FastifyRequest) {
    this.nativePlatform(req);
    return this.authService.rememberNative(
      user,
      req.cookies[deviceCookie] ?? '',
      req.cookies.hqr_staff_refresh ?? '',
    );
  }

  private nativePlatform(req: FastifyRequest) {
    const match = /^HotelQRStaff\/\d+\.\d+\.\d+ (Android|iOS)$/.exec(
      req.headers['user-agent'] ?? '',
    );
    if (!match) throw new ForbiddenException('Use the native staff app.');
    return match[1]!.toLowerCase();
  }

  @Public()
  @Post('native/resume')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async resumeNative(
    @Body(
      new ZodValidationPipe(
        z.object({ refreshToken: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
      ),
    )
    body: { refreshToken: string },
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.attachRefreshCookie(
      await this.authService.resumeNative(
        body.refreshToken,
        req.cookies[deviceCookie] ?? '',
        this.nativePlatform(req),
      ),
      reply,
    );
  }
  private async attachRefreshCookie<T extends { refreshToken: string }>(
    session: T,
    reply: FastifyReply,
  ): Promise<Omit<T, 'refreshToken'>> {
    const ua = String(reply.request?.headers['user-agent'] ?? '');
    const desktop = /HotelQRDesktop\/\d+/.test(ua);
    const sku = ua.match(/^HotelSKU\/(\d{1,4}\.\d{1,4}\.\d{1,4}) Android/);
    if (sku || desktop || /HotelQRStaff\/\d+/.test(ua)) {
      const previous = reply.request.cookies[deviceCookie] ?? '';
      const key = /^[A-Za-z0-9_-]{43}$/.test(previous)
        ? previous
        : randomBytes(32).toString('base64url');
      reply.setCookie(deviceCookie, key, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/',
        maxAge: 31536000,
      });
      await this.authService.bindMobileDevice(
        session.refreshToken,
        key,
        desktop ? 'windows' : /Android/i.test(ua) ? 'android' : 'ios',
        sku
          ? 'sku-' + sku[1]
          : desktop
            ? ua.match(/HotelQRDesktop\/([0-9a-z.-]{1,32})/)?.[1]
            : ua.match(/HotelQRStaff\/(\d{1,4}\.\d{1,4}\.\d{1,4})\b/)?.[1],
      );
    }
    reply.setCookie('hqr_staff_refresh', session.refreshToken, {
      ...this.refreshCookieOptions(),
      maxAge: 7 * 24 * 60 * 60,
    });
    const { refreshToken: _secret, ...publicSession } = session;
    return publicSession;
  }

  private refreshCookieOptions() {
    return {
      path: '/api/v1/auth',
      httpOnly: true,
      secure: true,
      sameSite: 'strict' as const,
      domain: this.config.get<string>('staff.cookieDomain') || undefined,
    };
  }
}
