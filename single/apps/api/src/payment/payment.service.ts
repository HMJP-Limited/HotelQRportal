import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PaystackAdapter, FlutterwaveAdapter, type PspAdapter } from './psp.adapters.js';

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly pspAdapter: PspAdapter;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {
    const provider = this.config.get<string>('psp.provider') ?? 'paystack';
    const secretKey = this.config.get<string>('psp.secretKey') ?? '';
    const publicKey = this.config.get<string>('psp.publicKey') ?? '';

    this.pspAdapter =
      provider === 'flutterwave'
        ? new FlutterwaveAdapter(secretKey)
        : new PaystackAdapter(secretKey, publicKey);
  }

  /** POST /payments/intent — create payment intent for PSP checkout (FR-PA-002). */
  async createIntent(orderId: string, guestSessionId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.guestSessionId !== guestSessionId) {
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });
    }

    if (order.paymentMethod !== 'card') {
      throw new BadRequestException({
        error: { code: 'WRONG_METHOD', message: 'Payment intent only for card payments' },
      });
    }

    const idempotencyKey = `pi_${orderId}_${Date.now()}`;

    const result = await this.pspAdapter.createIntent({
      orderId,
      amountMinor: order.totalMinor,
      currency: order.currency,
    });

    // Create Payment record
    await this.prisma.payment.create({
      data: {
        orderId,
        method: 'card',
        provider: this.config.get<string>('psp.provider') ?? 'paystack',
        providerRef: result.providerRef,
        amountMinor: order.totalMinor,
        currency: order.currency,
        status: 'pending',
        idempotencyKey,
      },
    });

    return {
      clientSecret: result.clientSecret,
      checkoutUrl: result.checkoutUrl,
      providerRef: result.providerRef,
    };
  }

  /** POST /payments/webhook — handle PSP callback (FR-PA-005). */
  async handleWebhook(body: any, signature: string) {
    // Verify webhook signature
    if (!this.pspAdapter.verifyWebhook(body, signature)) {
      throw new BadRequestException({
        error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature invalid' },
      });
    }

    const providerRef = body.data?.reference ?? body.data?.id;
    if (!providerRef) return { received: true };

    const payment = await this.prisma.payment.findFirst({
      where: { providerRef: String(providerRef) },
    });
    if (!payment) {
      this.logger.warn(`Webhook for unknown payment ref: ${providerRef}`);
      return { received: true };
    }

    const event = body.event ?? body.status;

    if (event === 'charge.success' || event === 'successful') {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'captured', capturedAt: new Date() },
      });
      this.logger.log(`Payment ${payment.id} captured via webhook`);
    } else if (event === 'charge.failed' || event === 'failed') {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'failed' },
      });
    }

    return { received: true };
  }

  /** Capture a deferred payment (FR-PA-003). */
  async capture(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment)
      throw new NotFoundException({ error: { code: 'NOT_FOUND', message: 'Payment not found' } });

    if (payment.providerRef) {
      await this.pspAdapter.capture(payment.providerRef, payment.amountMinor);
    }

    return this.prisma.payment.update({
      where: { id: paymentId },
      data: { status: 'captured', capturedAt: new Date() },
    });
  }

  /** Refund a payment (FR-PA-004). */
  async refund(paymentId: string, amountMinor?: number) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment)
      throw new NotFoundException({ error: { code: 'NOT_FOUND', message: 'Payment not found' } });

    const refundAmount = amountMinor ?? payment.amountMinor;

    if (payment.providerRef) {
      await this.pspAdapter.refund(payment.providerRef, refundAmount);
    }

    return this.prisma.payment.update({
      where: { id: paymentId },
      data: {
        status: 'refunded',
        refundedAmountMinor: (payment.refundedAmountMinor ?? 0) + refundAmount,
      },
    });
  }
}
