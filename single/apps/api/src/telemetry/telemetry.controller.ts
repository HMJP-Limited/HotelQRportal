import { Body, Controller, HttpCode, Logger, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { WebVitalSchema } from '@hotelqr/contracts';
import type { WebVital } from '@hotelqr/contracts';
import { Public } from '../auth/public.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Controller('api/v1/telemetry')
export class TelemetryController {
  private readonly logger = new Logger(TelemetryController.name);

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
