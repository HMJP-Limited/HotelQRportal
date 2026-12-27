import { z } from 'zod';
import { appOrderToken } from '../promotion/app-order-handoff.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  Header,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  QrTokenSchema,
  UpdateSessionLanguageSchema,
  UpdateSessionCurrencySchema,
  UpdateSessionPreferencesSchema,
} from '@hotelqr/contracts';
import type {
  QrToken,
  SessionResponse,
  UpdateSessionLanguage,
  UpdateSessionCurrency,
  UpdateSessionPreferences,
} from '@hotelqr/contracts';
import type { FastifyReply } from 'fastify';
import { SessionService } from './session.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Public } from '../auth/public.decorator.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';

@Controller('api/v1/session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  /** POST /api/v1/session — exchange a signed QR reference for a guest session. */
  @Public()
  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  async createSession(
    @Body(new ZodValidationPipe(QrTokenSchema)) body: QrToken,
    @Req() req: any,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    const acceptLanguage = req.headers['accept-language'];
    const result = await this.sessionService.createSession(
      body,
      acceptLanguage,
      req.ip ?? 'unknown',
    );
    reply.setCookie('sid', result.guestSessionToken, {
      httpOnly: true,
      secure: req.protocol === 'https',
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60,
    });
    reply.header('Cache-Control', 'no-store');
    return result;
  }

  @Public()
  @Get('app-order')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  appOrderOutlets(
    @Query('token', new ZodValidationPipe(z.string().regex(appOrderToken))) token: string,
  ) {
    return this.sessionService.appOrderOutlets(token);
  }

  @Public()
  @Post('app-order')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  exchangeAppOrder(
    @Body(
      new ZodValidationPipe(
        z.strictObject({ token: z.string().regex(appOrderToken), outletId: z.uuid() }),
      ),
    )
    body: { token: string; outletId: string },
    @Req() req: { headers: { 'accept-language'?: string } },
  ) {
    return this.sessionService.exchangeAppOrder(
      body.token,
      body.outletId,
      req.headers['accept-language'],
    );
  }

  /** PATCH /api/v1/session/language — persist a manual choice (FR-GS-004). */
  @Patch('language')
  @UseGuards(GuestSessionGuard)
  async updateLanguage(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(UpdateSessionLanguageSchema)) body: UpdateSessionLanguage,
  ) {
    return this.sessionService.updateLanguage(session.id, body.language);
  }

  @Get('context')
  @UseGuards(GuestSessionGuard)
  getContext(@GuestSession() session: GuestSessionData) {
    return this.sessionService.getContext(session.id);
  }

  @Patch('currency')
  @UseGuards(GuestSessionGuard)
  updateCurrency(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(UpdateSessionCurrencySchema)) body: UpdateSessionCurrency,
  ) {
    return this.sessionService.updateCurrency(session.id, body.currency);
  }

  /** PATCH /api/v1/session/preferences — persist the guest's safety filters (FR-CO-002). */
  @Patch('preferences')
  @UseGuards(GuestSessionGuard)
  async updatePreferences(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(UpdateSessionPreferencesSchema)) body: UpdateSessionPreferences,
  ) {
    return this.sessionService.updatePreferences(session.id, body);
  }
}
