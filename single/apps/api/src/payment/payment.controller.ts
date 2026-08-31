import { Controller, Post, Body, HttpCode, Headers, UseGuards } from '@nestjs/common';
import { PaymentService } from './payment.service.js';
import { Public } from '../auth/public.decorator.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';

@Controller('api/v1/payments')
@UseGuards(GuestSessionGuard)
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  /** POST /api/v1/payments/intent — create PSP payment intent. */
  @Post('intent')
  async createIntent(@GuestSession() session: GuestSessionData, @Body() body: { orderId: string }) {
    return this.paymentService.createIntent(body.orderId, session.id);
  }

  /** POST /api/v1/payments/webhook — PSP callback (FR-PA-005). */
  @Public()
  @Post('webhook')
  @HttpCode(200)
  async handleWebhook(
    @Body() body: any,
    @Headers('x-paystack-signature') paystackSig?: string,
    @Headers('verif-hash') flutterwaveSig?: string,
  ) {
    return this.paymentService.handleWebhook(body, paystackSig ?? flutterwaveSig ?? '');
  }
}
