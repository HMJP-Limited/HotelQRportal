import { Body, Controller, HttpCode, Logger, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { PaymentMethodSchema, WebVitalSchema } from '@hotelqr/contracts';
import type { WebVital } from '@hotelqr/contracts';
import { Public } from '../auth/public.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const journey = z.union([
  z
    .object({ event: z.literal('first_add'), elapsedMs: z.number().int().min(0).max(86400000) })
    .strict(),
  z
    .object({ event: z.enum(['checkout_submitted', 'order_saved']), method: PaymentMethodSchema })
    .strict(),
]);
@Controller('api/v1/telemetry')
export class TelemetryController {
  private readonly logger = new Logger(TelemetryController.name);

  @Post('order-journey')
  @UseGuards(GuestSessionGuard)
  @HttpCode(202)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  measure(@Body(new ZodValidationPipe(journey)) sample: z.infer<typeof journey>) {
    this.logger.log({ metric: 'guest.order_journey', ...sample });
    return { accepted: true };
  }

  @Public()
  @Post('web-vitals')
  @HttpCode(202)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  record(@Body(new ZodValidationPipe(WebVitalSchema)) vital: WebVital) {
    // No session identifiers, URL query, or guest attributes are accepted.
    this.logger.log({ event: 'guest.web_vital', ...vital });
    return { accepted: true };
  }
}
