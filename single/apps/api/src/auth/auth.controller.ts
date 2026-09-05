import { Controller, Post, Body, Get, HttpCode, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  MfaConfirmationSchema,
  MfaEnrollmentSchema,
  MfaStepUpSchema,
  RefreshSessionSchema,
  SsoExchangeSchema,
  StaffLoginSchema,
} from '@hotelqr/contracts';
import type {
  MfaConfirmation,
  MfaEnrollment,
  MfaStepUp,
  RefreshSession,
  SsoExchange,
  StaffLogin,
} from '@hotelqr/contracts';
import { AuthService } from './auth.service.js';
import { Public } from './public.decorator.js';
import { SsoService } from './sso.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { Throttle } from '@nestjs/throttler';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly ssoService: SsoService,
  ) {}

  @Public()
  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @HttpCode(200)
  async login(@Body(new ZodValidationPipe(StaffLoginSchema)) body: StaffLogin) {
    return this.authService.login(body.email, body.password, body.mfaCode);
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
  confirmMfa(@Body(new ZodValidationPipe(MfaConfirmationSchema)) body: MfaConfirmation) {
    return this.authService.confirmMfaEnrollment(body.email, body.password, body.code);
  }

  @Post('mfa/step-up')
  @Throttle({ default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  stepUp(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(MfaStepUpSchema)) body: MfaStepUp,
  ) {
    return this.authService.stepUp(user.id, body.code, user.mfaAt);
  }

  @Public()
  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000, blockDuration: 60_000 } })
  @HttpCode(200)
  async refresh(@Body(new ZodValidationPipe(RefreshSessionSchema)) body: RefreshSession) {
    return this.authService.refresh(body.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Body(new ZodValidationPipe(RefreshSessionSchema)) body: RefreshSession) {
    return this.authService.logout(body.refreshToken);
  }

  @Public()
  @Get('sso/status')
  ssoStatus() {
    return this.ssoService.status();
  }

  @Public()
  @Get('sso/start')
  async startSso(@Res() reply: FastifyReply) {
    return reply.redirect(await this.ssoService.start());
  }

  @Public()
  @Get('sso/callback')
  async ssoCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Res() reply: FastifyReply,
  ) {
    if (providerError)
      return reply.redirect(`/staff/sso/callback?error=${encodeURIComponent(providerError)}`);
    const exchangeCode = await this.ssoService.callback(code, state);
    return reply.redirect(`/staff/sso/callback?code=${encodeURIComponent(exchangeCode)}`);
  }

  @Public()
  @Post('sso/exchange')
  @HttpCode(200)
  exchangeSso(@Body(new ZodValidationPipe(SsoExchangeSchema)) body: SsoExchange) {
    return this.ssoService.exchange(body.code);
  }
}
