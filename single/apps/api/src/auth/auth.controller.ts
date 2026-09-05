import { Controller, Post, Body, Get, HttpCode, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { SsoExchangeSchema } from '@hotelqr/contracts';
import type { SsoExchange } from '@hotelqr/contracts';
import { AuthService } from './auth.service.js';
import { Public } from './public.decorator.js';
import { SsoService } from './sso.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly ssoService: SsoService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: { email: string; password: string }) {
    return this.authService.login(body.email, body.password);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() body: { refreshToken: string }) {
    return this.authService.refresh(body.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Body() body: { refreshToken: string }) {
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
