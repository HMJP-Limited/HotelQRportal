import { Controller, Post, Body, HttpCode, Req, Res } from '@nestjs/common';
import { SessionService } from './session.service.js';
import { QrTokenSchema } from '@hotelqr/contracts';
import type { QrToken, SessionResponse } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Public } from '../auth/public.decorator.js';
import type { FastifyReply } from 'fastify';

@Controller('api/v1/session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  /** POST /api/v1/session — Exchange QR token for guest session (FR-GS-001). */
  @Public()
  @Post()
  @HttpCode(200)
  async createSession(
    @Body(new ZodValidationPipe(QrTokenSchema)) body: QrToken,
    @Req() req: any,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    const acceptLanguage = req.headers['accept-language'];
    const result = await this.sessionService.createSession(body, acceptLanguage);
    reply.setCookie('sid', result.guestSessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60,
    });
    reply.header('Cache-Control', 'no-store');
    return result;
  }
}
