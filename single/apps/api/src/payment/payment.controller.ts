import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  CreatePaymentIntentInputSchema,
  IdempotencyKeySchema,
  type CreatePaymentIntentInput,
} from '@hotelqr/contracts';
import { Public } from '../auth/public.decorator.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { PaymentService } from './payment.service.js';

@Controller('api/v1/payments')
@UseGuards(GuestSessionGuard)
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post('intent')
  createIntent(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CreatePaymentIntentInputSchema)) body: CreatePaymentIntentInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentService.createIntent(body, session.id, validKey(idempotencyKey));
  }

  @Public()
  @Post('webhook')
  @HttpCode(200)
  handleWebhook(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Body() body: unknown,
    @Headers('x-paystack-signature') paystackSignature?: string,
    @Headers('flutterwave-signature') flutterwaveSignature?: string,
    @Headers('stripe-signature') stripeSignature?: string,
  ) {
    if (!request.rawBody) {
      throw new BadRequestException({
        error: { code: 'RAW_BODY_REQUIRED', message: 'Raw webhook body is unavailable' },
      });
    }
    return this.paymentService.handleWebhook(
      request.rawBody,
      body,
      paystackSignature ?? flutterwaveSignature ?? stripeSignature ?? '',
      paystackSignature
        ? 'paystack'
        : flutterwaveSignature
          ? 'flutterwave'
          : stripeSignature
            ? 'stripe'
            : undefined,
    );
  }
}

function validKey(value?: string) {
  const parsed = IdempotencyKeySchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      error: {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'A valid Idempotency-Key header is required',
      },
    });
  }
  return parsed.data;
}
