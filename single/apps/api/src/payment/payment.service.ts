import { requireRelease } from './paystack-compliance.js';
import { reserve } from './distribution-ledger.js';
import { assertNoPendingCorrection } from '../finance/bill-balance.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  PaymentIntentResponseSchema,
  type CreatePaymentIntentInput,
  type PaymentIntentResponse,
} from '@hotelqr/contracts';
import { createHash } from 'node:crypto';
import {
  FlutterwaveAdapter,
  PaystackAdapter,
  StripeAdapter,
  type PspAdapter,
} from './psp.adapters.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import {
  deploymentGatewayFields,
  deploymentGatewayReady,
} from '../integrations/integration-keys.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';

export const PSP_ADAPTER = Symbol('PSP_ADAPTER');

export function configuredPspAdapter(config: ConfigService, selectedProvider?: string): PspAdapter {
  const provider = selectedProvider ?? config.get<string>('psp.provider') ?? 'paystack';
  const { secretKey, webhookSecret } = deploymentGatewayFields(config, provider);
  if (provider === 'flutterwave') return new FlutterwaveAdapter(secretKey, webhookSecret);
  if (provider === 'stripe') return new StripeAdapter(secretKey, webhookSecret);
  return new PaystackAdapter(secretKey);
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly guestOrigin: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @Optional() @Inject(PSP_ADAPTER) private readonly adapter = configuredPspAdapter(config),
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {
    this.guestOrigin =
      this.config.get<string>('hotel.guestOrigin') ?? 'http://hotelqrportal-guest:3000';
    if (this.config.get('psp.propertyOnly') === true) {
      // Only a scoped credential from QR Admin may authorize online payments.
      // scopedAdapter rejects unconfigured providers before creating an intent.
      if (!this.integrations?.keys) throw new Error('Property payment settings are required');
    } else if (this.config.get<string>('nodeEnv') === 'production') {
      if (
        !this.config.get<string>('psp.secretKey') &&
        !this.config.get<string>(`psp.${this.adapter.provider}SecretKey`)
      ) {
        throw new Error('The selected PSP secret key is required');
      }
      if (
        ['flutterwave', 'stripe'].includes(this.adapter.provider) &&
        !this.config.get<string>('psp.webhookSecret') &&
        !this.config.get<string>(`psp.${this.adapter.provider}WebhookSecret`)
      ) {
        throw new Error('The selected PSP webhook secret is required');
      }
    }
  }

  /** Create one hosted checkout per request key; guest email is relayed, never stored. */
  async createIntent(
    input: CreatePaymentIntentInput,
    guestSessionId: string,
    idempotencyKey: string,
    assisted: boolean | 'open_check' = false,
  ): Promise<PaymentIntentResponse> {
    const order = await this.prisma.order.findUnique({ where: { id: input.orderId } });
    if (!order || order.guestSessionId !== guestSessionId) this.orderNotFound();
    if (order.directChannel)
      throw new ConflictException('Use the original collection instructions.');
    const tablePayment =
      assisted === 'open_check' &&
      order.paymentMethod === 'cash_on_delivery' &&
      !!order.diningCheckId &&
      order.trackCashCollection;
    if (order.paymentMethod !== 'card' && !tablePayment) {
      throw new BadRequestException({
        error: { code: 'WRONG_METHOD', message: 'Hosted checkout is only for online payments' },
      });
    }
    if (['cancelled', 'voided'].includes(order.status)) {
      throw new ConflictException({
        error: { code: 'ORDER_NOT_PAYABLE', message: 'The order can no longer be paid' },
      });
    }

    const scope = `payment-intent:${guestSessionId}:${order.id}`;
    const requestHash = hashJson(input);
    const replay = await this.replayIntent(scope, idempotencyKey, requestHash);
    if (replay) return replay;

    const ledger = await this.prisma.payment.findMany({ where: { orderId: order.id } });
    if (ledger.some((entry) => ['initializing', 'pending'].includes(entry.status))) {
      throw new ConflictException({
        error: {
          code: 'PAYMENT_ALREADY_PENDING',
          message: 'A hosted checkout is already pending for this order',
        },
      });
    }
    const fundedMinor = ledger
      .filter((entry) =>
        [
          'authorised',
          'captured',
          'refund_initiating',
          'refund_pending',
          'refund_unknown',
          'refunded',
        ].includes(entry.status),
      )
      .reduce((sum, entry) => sum + entry.amountMinor - (entry.refundedAmountMinor ?? 0), 0);
    const outstandingMinor = order.totalMinor - fundedMinor;
    if (outstandingMinor <= 0) {
      throw new ConflictException({
        error: { code: 'ORDER_ALREADY_PAID', message: 'The order has no outstanding balance' },
      });
    }
    if (ledger.length >= 10) {
      throw new ConflictException({
        error: {
          code: 'PAYMENT_SPLIT_LIMIT',
          message: 'An order supports at most ten payment parts',
        },
      });
    }
    const requestedMinor = input.amountMinor ?? outstandingMinor;
    const adapter = await this.adapterForProperty(order.propertyId);
    if (adapter.provider === 'paystack') await requireRelease(this.prisma, order.propertyId, true);
    if (requestedMinor > outstandingMinor) {
      throw new ConflictException({
        error: {
          code: 'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
          message: 'Payment part exceeds the outstanding order balance',
          details: { outstandingMinor: String(outstandingMinor) },
        },
      });
    }

    let split: unknown;
    let payment;
    try {
      payment = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(Prisma.sql`
          SELECT pg_advisory_xact_lock(hashtext(${order.id}))
        `);
        if (tablePayment) {
          await assertNoPendingCorrection(tx, order.id);
          await tx.$queryRaw`SELECT id FROM orders WHERE id=${order.id} FOR UPDATE`;
          if (
            await tx.collectionAllocation.count({
              where: { orderId: order.id, state: { in: ['starting', 'active'] } },
            })
          )
            throw new ConflictException('A collection is already in progress.');
        }
        const payableOrder = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
        if (['cancelled', 'voided'].includes(payableOrder.status))
          throw new ConflictException({
            error: { code: 'ORDER_NOT_PAYABLE', message: 'The order can no longer be paid' },
          });
        const [freshLedger, sameRequest] = await Promise.all([
          tx.payment.findMany({ where: { orderId: order.id } }),
          tx.idempotencyRecord.findUnique({
            where: { scope_key: { scope, key: idempotencyKey } },
          }),
        ]);
        if (
          !sameRequest &&
          freshLedger.some((entry) => ['initializing', 'pending'].includes(entry.status))
        ) {
          throw new ConflictException({
            error: {
              code: 'PAYMENT_ALREADY_PENDING',
              message: 'A hosted checkout is already pending for this order',
            },
          });
        }
        if (freshLedger.length >= 10) {
          throw new ConflictException({
            error: {
              code: 'PAYMENT_SPLIT_LIMIT',
              message: 'An order supports at most ten payment parts',
            },
          });
        }
        const freshFundedMinor = freshLedger
          .filter((entry) =>
            [
              'authorised',
              'captured',
              'refund_initiating',
              'refund_pending',
              'refund_unknown',
              'refunded',
            ].includes(entry.status),
          )
          .reduce((sum, entry) => sum + entry.amountMinor - (entry.refundedAmountMinor ?? 0), 0);
        if (requestedMinor > order.totalMinor - freshFundedMinor) {
          throw new ConflictException({
            error: {
              code: 'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
              message: 'Payment part exceeds the outstanding order balance',
              details: { outstandingMinor: String(order.totalMinor - freshFundedMinor) },
            },
          });
        }
        if (tablePayment) {
          const bill = await tx.order.findFirst({
            where: { id: order.id, isSynthetic: false, diningCheck: { closedAt: null } },
            include: billPayments,
          });
          if (
            !bill ||
            freshLedger.some((p) =>
              ['authorised', 'refund_initiating', 'refund_pending', 'refund_unknown'].includes(
                p.status,
              ),
            ) ||
            requestedMinor > dueOnBill(bill)
          )
            throw new ConflictException('This part exceeds the available check balance.');
        }
        const created = await tx.payment.create({
          data: {
            orderId: order.id,
            method:
              input.channels?.length === 1 && input.channels[0] === 'bank_transfer'
                ? 'bank_transfer'
                : 'card',
            provider: adapter.provider,
            amountMinor: requestedMinor,
            currency: order.currency,
            status: 'initializing',
            idempotencyKey: `intent:${guestSessionId}:${idempotencyKey}`,
          },
        });
        await tx.idempotencyRecord.create({
          data: {
            scope,
            key: idempotencyKey,
            requestHash,
            resourceType: 'payment',
            resourceId: created.id,
          },
        });
        if (
          adapter.provider === 'paystack' &&
          created.currency === 'NGN' &&
          !payableOrder.isSynthetic
        ) {
          const plan = await reserve(
            tx,
            order.propertyId,
            order.id,
            'hqr-' + created.id.replaceAll('-', ''),
            requestedMinor,
            'hosted',
            assisted ? 'staff' : 'guest',
          );
          if (plan?.plan.route === 'native') split = plan.plan.split;
        }
        return created;
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.replayIntent(scope, idempotencyKey, requestHash);
      if (raced) return raced;
      throw error;
    }

    const providerRef = `hqr-${payment.id.replaceAll('-', '')}`;
    try {
      const intent = await adapter.createIntent({
        reference: providerRef,
        split,
        orderId: order.id,
        amountMinor: requestedMinor,
        currency: order.currency,
        email: input.email,
        callbackUrl: assisted
          ? new URL(
              '/api/v1/staff/assisted-orders/payment-return',
              this.config.getOrThrow<string>('staff.publicOrigin'),
            ).toString()
          : new URL(
              `/payment/return?orderId=${encodeURIComponent(order.id)}`,
              this.guestOrigin,
            ).toString(),
        channels: input.channels ?? ['card', 'bank', 'ussd', 'bank_transfer'],
      });
      const response = PaymentIntentResponseSchema.parse({
        paymentId: payment.id,
        provider: adapter.provider,
        providerRef: intent.providerRef,
        clientSecret: intent.clientSecret,
        checkoutUrl: intent.checkoutUrl,
        status: 'pending',
        amountMinor: String(requestedMinor),
        currency: order.currency,
      });
      await this.prisma.$transaction([
        this.prisma.payment.update({
          where: { id: payment.id },
          data: { providerRef: intent.providerRef, status: 'pending' },
        }),
        this.prisma.idempotencyRecord.update({
          where: { scope_key: { scope, key: idempotencyKey } },
          data: { response: response as Prisma.InputJsonValue },
        }),
      ]);
      return response;
    } catch {
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: 'initializing' },
        data: { providerRef, status: 'failed' },
      });
      this.logger.error(`PSP initialization failed for payment ${payment.id}`);
      throw new BadGatewayException({
        error: { code: 'PSP_UNAVAILABLE', message: 'Hosted checkout could not be initialized' },
      });
    }
  }

  async assistedCheckout(orderId: string, guestSessionId: string, email: string) {
    const ledger = await this.prisma.payment.findMany({
      where: { orderId },
      select: { id: true, status: true },
    });
    const pending = ledger.find((p) => p.status === 'pending');
    if (pending) {
      const record = await this.prisma.idempotencyRecord.findFirst({
        where: {
          scope: 'payment-intent:' + guestSessionId + ':' + orderId,
          resourceId: pending.id,
        },
      });
      if (record?.response) return PaymentIntentResponseSchema.parse(record.response);
    }
    const key = 'assisted-card-' + ledger.filter((p) => p.status === 'failed').length;
    return this.createIntent({ orderId, email, channels: ['card'] }, guestSessionId, key, true);
  }

  /** Verify the raw signature, then independently re-query money before ledger capture. */
  async handleWebhook(
    rawBody: Buffer,
    body: unknown,
    signature: string,
    provider?: 'paystack' | 'flutterwave' | 'stripe',
    verifiedProperty?: string,
  ) {
    // Resolve only the key owner before verification. Nothing is recorded until the signature passes.
    const parser = this.adapterForProvider(provider ?? this.adapter.provider);
    const event = parser.parseWebhook(body);
    const payment = event.providerRef
      ? await this.prisma.payment.findUnique({
          where: { providerRef: event.providerRef },
          include: { order: { select: { propertyId: true } } },
        })
      : null;
    const adapter =
      payment?.order && payment.provider === parser.provider
        ? await this.scopedAdapter(payment.order.propertyId, payment.provider)
        : parser;
    if (
      !(
        verifiedProperty &&
        provider === 'paystack' &&
        payment?.order.propertyId === verifiedProperty &&
        payment.provider === 'paystack'
      ) &&
      !adapter.verifyWebhook(rawBody, signature)
    ) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature is invalid' },
      });
    }
    const key = event.eventId ?? createHash('sha256').update(rawBody).digest('hex');
    const scope =
      `psp-webhook:${adapter.provider}` +
      (payment?.order && payment.provider === adapter.provider
        ? ':' + payment.order.propertyId
        : '');
    const requestHash = createHash('sha256').update(rawBody).digest('hex');
    const prior = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });
    if (prior) return { received: true, duplicate: true };

    if (!payment || payment.provider !== adapter.provider || event.status === 'ignored') {
      await this.recordWebhook(scope, key, requestHash, payment?.id, { ignored: true });
      if (!payment && event.providerRef) this.logger.warn('Webhook for unknown payment reference');
      return { received: true };
    }

    if (event.status === 'authorised' || event.status === 'captured') {
      const verified = await adapter.verifyPayment(event.providerRef!, event.providerTransactionId);
      if (
        verified.status !== event.status ||
        verified.providerRef !== payment.providerRef ||
        verified.amountMinor !== payment.amountMinor ||
        verified.currency !== payment.currency
      ) {
        throw new ConflictException({
          error: {
            code: 'PSP_RECONCILIATION_MISMATCH',
            message: 'Verified provider data does not match the payment ledger',
          },
        });
      }
      const promoted = await this.applyWebhook(scope, key, requestHash, payment.id, {
        status: verified.status,
        ...(verified.status === 'authorised'
          ? { authorisedAt: new Date() }
          : { paidAt: verified.paidAt ?? new Date(), capturedAt: new Date() }),
        cardLastFour: verified.cardLastFour,
        providerTransactionId: verified.providerTransactionId,
      });
      if (promoted) await this.realtime?.publishPlacedOrder(payment.orderId);
    } else {
      await this.applyWebhook(scope, key, requestHash, payment.id, { status: 'failed' });
    }
    return { received: true };
  }

  /** Backup reconciliation for missed webhooks; safe to run repeatedly. */
  async reconcilePending(limit = 100) {
    const payments = await this.prisma.payment.findMany({
      where: {
        status: 'pending',
        providerRef: { not: null },
      },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
    let captured = 0;
    let failed = 0;
    for (const payment of payments) {
      try {
        const verified = await (
          await this.paymentAdapter(payment)
        ).verifyPayment(payment.providerRef!, payment.providerTransactionId);
        if (
          verified.providerRef !== payment.providerRef ||
          verified.amountMinor !== payment.amountMinor ||
          verified.currency !== payment.currency
        ) {
          this.logger.error(`PSP reconciliation mismatch for payment ${payment.id}`);
          continue;
        }
        if (verified.status === 'authorised' || verified.status === 'captured') {
          const count = await this.prisma.$transaction(async (tx) => {
            const result = await tx.payment.updateMany({
              where: { id: payment.id, status: 'pending' },
              data: {
                status: verified.status,
                ...(verified.status === 'authorised'
                  ? { authorisedAt: new Date() }
                  : { paidAt: verified.paidAt ?? new Date(), capturedAt: new Date() }),
                cardLastFour: verified.cardLastFour,
                providerTransactionId: verified.providerTransactionId,
              },
            });
            const promoted =
              result.count === 1 ? await this.promotePaidOrder(tx, payment.id) : false;
            return { count: result.count, promoted };
          });
          captured += verified.status === 'captured' ? count.count : 0;
          if (count.promoted) await this.realtime?.publishPlacedOrder(payment.orderId);
        } else if (verified.status === 'failed') {
          const result = await this.prisma.payment.updateMany({
            where: { id: payment.id, status: 'pending' },
            data: { status: 'failed', providerTransactionId: verified.providerTransactionId },
          });
          failed += result.count;
        }
      } catch {
        this.logger.warn(`PSP reconciliation deferred for payment ${payment.id}`);
      }
    }
    return { checked: payments.length, captured, failed };
  }

  /** Capture an authorised payment exactly once at the provider and in the ledger. */
  async capture(paymentId: string, idempotencyKey: string) {
    const payment = await this.requirePayment(paymentId);
    const scope = `payment-capture:${paymentId}`;
    const hash = hashJson({ paymentId });
    const prior = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: idempotencyKey } },
    });
    if (prior) {
      this.assertHash(prior.requestHash, hash);
      return payment;
    }
    if (payment.status === 'captured') {
      await this.writeActionRecord(scope, idempotencyKey, hash, paymentId);
      return payment;
    }
    if (payment.status !== 'authorised' || !payment.providerRef) {
      this.paymentConflict('PAYMENT_NOT_AUTHORISED');
    }
    const verified = await (
      await this.paymentAdapter(payment)
    ).capture(payment.providerRef, payment.providerTransactionId, payment.amountMinor);
    if (
      verified.status !== 'captured' ||
      verified.amountMinor !== payment.amountMinor ||
      verified.currency !== payment.currency
    ) {
      this.paymentConflict('PAYMENT_NOT_CAPTURED');
    }
    await this.writeActionRecord(scope, idempotencyKey, hash, paymentId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: 'captured',
          paidAt: payment.paidAt ?? verified.paidAt ?? new Date(),
          capturedAt: payment.capturedAt ?? new Date(),
          cardLastFour: verified.cardLastFour,
          providerTransactionId: verified.providerTransactionId,
        },
      });
      const promoted = await this.promotePaidOrder(tx, paymentId);
      return { updated, promoted };
    });
    if (updated.promoted) await this.realtime?.publishPlacedOrder(payment.orderId);
    return updated.updated;
  }

  async captureAuthorisedForOrder(orderId: string, trigger: 'delivered' | 'tip_after_delivery') {
    const payments = await this.prisma.payment.findMany({
      where: { orderId, status: 'authorised' },
      orderBy: { createdAt: 'asc' },
    });
    for (const payment of payments) {
      await this.capture(payment.id, `${trigger}:${orderId}:${payment.id}`);
    }
    return { captured: payments.length };
  }

  async voidAuthorization(paymentId: string, idempotencyKey: string) {
    const payment = await this.requirePayment(paymentId);
    const scope = `payment-void:${paymentId}`;
    const requestHash = hashJson({ paymentId });
    const prior = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: idempotencyKey } },
    });
    if (prior) {
      this.assertHash(prior.requestHash, requestHash);
      return this.requirePayment(paymentId);
    }
    if (payment.status === 'voided') return payment;
    if (payment.status !== 'authorised' || !payment.providerRef) {
      this.paymentConflict('PAYMENT_NOT_AUTHORISED');
    }
    await (
      await this.paymentAdapter(payment)
    ).voidAuthorization(payment.providerRef, payment.providerTransactionId);
    await this.writeActionRecord(scope, idempotencyKey, requestHash, paymentId);
    return this.prisma.payment.update({ where: { id: paymentId }, data: { status: 'voided' } });
  }

  /** Initiate a full or partial provider refund once under the request key. */
  async refund(paymentId: string, amountMinor: number | undefined, idempotencyKey: string) {
    const payment = await this.requirePayment(paymentId);
    if (payment.provider === 'paystack' && payment.providerRef?.startsWith('allocation-'))
      throw new ConflictException(
        'Review the original transfer in Paystack exceptions before a refund.',
      );
    const scope = `payment-refund:${paymentId}`;
    const requestHash = hashJson({ amountMinor: amountMinor ?? null });
    const prior = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: idempotencyKey } },
    });
    if (prior) {
      this.assertHash(prior.requestHash, requestHash);
      return payment;
    }
    const refundAmount = amountMinor ?? payment.amountMinor - (payment.refundedAmountMinor ?? 0);
    if (
      payment.status !== 'captured' ||
      !Number.isSafeInteger(refundAmount) ||
      refundAmount <= 0 ||
      refundAmount > payment.amountMinor - (payment.refundedAmountMinor ?? 0)
    ) {
      this.paymentConflict('INVALID_REFUND');
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const reserved = await tx.payment.updateMany({
          where: {
            id: paymentId,
            status: 'captured',
            refundedAmountMinor: payment.refundedAmountMinor,
          },
          data: { status: 'refund_initiating' },
        });
        if (reserved.count !== 1) this.paymentConflict('REFUND_IN_PROGRESS');
        await tx.idempotencyRecord.create({
          data: {
            scope,
            key: idempotencyKey,
            requestHash,
            resourceType: 'payment',
            resourceId: paymentId,
          },
        });
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.prisma.idempotencyRecord.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      this.assertHash(raced?.requestHash ?? null, requestHash);
      return this.requirePayment(paymentId);
    }
    try {
      const result = await (
        await this.paymentAdapter(payment)
      ).refund(payment.providerRef!, payment.providerTransactionId, refundAmount);
      const updated = await this.prisma.$transaction(async (tx) => {
        const value = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: result.status === 'refunded' ? 'refunded' : 'refund_pending',
            refundedAmountMinor: (payment.refundedAmountMinor ?? 0) + refundAmount,
          },
        });
        await tx.idempotencyRecord.update({
          where: { scope_key: { scope, key: idempotencyKey } },
          data: { response: { status: result.status, amountMinor: refundAmount } },
        });
        return value;
      });
      return updated;
    } catch {
      await this.prisma.payment.updateMany({
        where: { id: paymentId, status: 'refund_initiating' },
        data: { status: 'refund_unknown' },
      });
      throw new BadGatewayException({
        error: {
          code: 'REFUND_STATUS_UNKNOWN',
          message: 'Refund outcome is unknown and requires provider reconciliation',
        },
      });
    }
  }

  private async adapterForProperty(propertyId: string) {
    if (!this.integrations) return this.adapter;
    const provider = (await this.integrations.get(propertyId)).pspProvider;
    return this.scopedAdapter(propertyId, provider);
  }

  private async scopedAdapter(propertyId: string, provider: string) {
    if (!['paystack', 'stripe', 'flutterwave'].includes(provider))
      throw new Error('Unsupported online provider');
    const keys = await this.integrations?.keys?.credentials(propertyId, provider);
    if (!keys) {
      if (this.integrations?.keys && !deploymentGatewayReady(this.config, provider))
        throw new ServiceUnavailableException('The online provider has not been configured.');
      return this.adapterForProvider(provider);
    }
    return configuredPspAdapter(
      new ConfigService({
        psp: { provider, secretKey: keys.secretKey, webhookSecret: keys.webhookSecret },
      }),
      provider,
    );
  }

  private async paymentAdapter(payment: { provider: string; orderId: string }) {
    if (!this.integrations?.keys) return this.adapterForProvider(payment.provider);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: payment.orderId },
      select: { propertyId: true },
    });
    return this.scopedAdapter(order.propertyId, payment.provider);
  }

  private adapterForProvider(provider: string) {
    if (provider === this.adapter.provider) return this.adapter;
    if (provider !== 'paystack' && provider !== 'flutterwave' && provider !== 'stripe') {
      throw new Error(`Unsupported PSP provider: ${provider}`);
    }
    return configuredPspAdapter(this.config, provider);
  }

  private async replayIntent(scope: string, key: string, requestHash: string) {
    const record = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });
    if (!record) return null;
    this.assertHash(record.requestHash, requestHash);
    if (record.response) return PaymentIntentResponseSchema.parse(record.response);
    const payment = record.resourceId
      ? await this.prisma.payment.findUnique({ where: { id: record.resourceId } })
      : null;
    throw new ConflictException({
      error: {
        code: payment?.status === 'failed' ? 'PSP_INITIALIZATION_FAILED' : 'PAYMENT_INITIALIZING',
        message:
          payment?.status === 'failed'
            ? 'The original checkout initialization failed; use a new request key'
            : 'The original checkout initialization is still in progress',
      },
    });
  }

  private async applyWebhook(
    scope: string,
    key: string,
    requestHash: string,
    paymentId: string,
    data: Prisma.PaymentUpdateManyMutationInput,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const funded = data.status === 'captured' || data.status === 'authorised';
        const allowedStatuses = funded
          ? ['initializing', 'pending', 'failed']
          : ['initializing', 'pending'];
        await tx.payment.updateMany({
          where: { id: paymentId, status: { in: allowedStatuses } },
          data,
        });
        const promoted = funded ? await this.promotePaidOrder(tx, paymentId) : false;
        await tx.idempotencyRecord.create({
          data: {
            scope,
            key,
            requestHash,
            resourceType: 'payment',
            resourceId: paymentId,
            response: { received: true },
          },
        });
        return promoted;
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      return false;
    }
  }

  private async promotePaidOrder(tx: Prisma.TransactionClient, paymentId: string) {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });
    if (!payment || payment.order.status !== 'cart_pending') return;
    const ledger = await tx.payment.findMany({ where: { orderId: payment.orderId } });
    const fundedMinor = ledger
      .filter((entry) =>
        [
          'authorised',
          'captured',
          'refund_initiating',
          'refund_pending',
          'refund_unknown',
          'refunded',
        ].includes(entry.status),
      )
      .reduce((sum, entry) => sum + entry.amountMinor - (entry.refundedAmountMinor ?? 0), 0);
    if (fundedMinor < payment.order.totalMinor) return false;
    const revision = payment.order.revision + 1;
    const promoted = await tx.order.updateMany({
      where: {
        id: payment.orderId,
        status: 'cart_pending',
        revision: payment.order.revision,
      },
      data: { status: 'placed', revision },
    });
    if (promoted.count !== 1) return false;
    await tx.orderEvent.create({
      data: {
        orderId: payment.orderId,
        fromStatus: 'cart_pending',
        toStatus: 'placed',
        actorType: 'system',
        note: `Verified ${payment.provider} payment ${payment.status}`,
        revision,
      },
    });
    return true;
  }

  private async recordWebhook(
    scope: string,
    key: string,
    requestHash: string,
    paymentId: string | undefined,
    response: Prisma.InputJsonObject,
  ) {
    try {
      await this.prisma.idempotencyRecord.create({
        data: {
          scope,
          key,
          requestHash,
          resourceType: paymentId ? 'payment' : null,
          resourceId: paymentId,
          response,
        },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
    }
  }

  private async writeActionRecord(
    scope: string,
    key: string,
    requestHash: string,
    paymentId: string,
  ) {
    try {
      await this.prisma.idempotencyRecord.create({
        data: {
          scope,
          key,
          requestHash,
          resourceType: 'payment',
          resourceId: paymentId,
        },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const prior = await this.prisma.idempotencyRecord.findUnique({
        where: { scope_key: { scope, key } },
      });
      this.assertHash(prior?.requestHash ?? null, requestHash);
    }
  }

  private requirePayment(paymentId: string) {
    return this.prisma.payment.findUnique({ where: { id: paymentId } }).then((payment) => {
      if (!payment) {
        throw new NotFoundException({
          error: { code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' },
        });
      }
      return payment;
    });
  }

  private assertHash(existing: string | null, expected: string) {
    if (!existing || existing !== expected) {
      throw new ConflictException({
        error: {
          code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          message: 'Idempotency key was reused with a different request',
        },
      });
    }
  }

  private orderNotFound(): never {
    throw new NotFoundException({
      error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
    });
  }

  private paymentConflict(code: string): never {
    throw new ConflictException({ error: { code, message: 'Payment action is not valid' } });
  }
}

function hashJson(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
