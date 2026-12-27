import { documentOrder } from '../finance/order-financials.js';
import { billPaymentState, billPayments } from '../finance/bill-balance.js';
import { storedBrand, invoiceName } from '../common/hotel-identity.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import {
  FirsSandboxAdapter,
  NibssNinvoiceAdapter,
  type FirsInvoicePayload,
  type FirsProviderAdapter,
} from './firs.adapters.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';

export const FIRS_ADAPTER = Symbol('FIRS_ADAPTER');

export function configuredFirsAdapter(config: ConfigService): FirsProviderAdapter {
  const mode = config.get<string>('firs.mode') ?? 'disabled';
  const provider = config.get<string>('firs.provider') ?? 'none';
  if (mode === 'sandbox' && provider === 'nibss_ninvoicex') {
    return new NibssNinvoiceAdapter(config);
  }
  if (mode === 'sandbox' && provider === 'local_sandbox') return new FirsSandboxAdapter();
  if (mode === 'live' && provider === 'nibss_ninvoicex') return new NibssNinvoiceAdapter(config);
  if (mode === 'disabled') return new FirsSandboxAdapter();
  throw new Error(
    'FIRS_PROVIDER must be nibss_ninvoicex for live/provider sandbox or local_sandbox for local tests',
  );
}

@Injectable()
export class FirsService {
  private readonly logger = new Logger(FirsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Optional()
    @Inject(FIRS_ADAPTER)
    private readonly adapter: FirsProviderAdapter = configuredFirsAdapter(config),
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {
    const mode = this.config.get<string>('firs.mode') ?? 'disabled';
    const provider = this.config.get<string>('firs.provider') ?? 'none';
    if (!['disabled', 'sandbox', 'live'].includes(mode)) {
      throw new Error('FIRS_MODE must be disabled, sandbox, or live');
    }
    if (mode !== 'disabled' && !this.config.get<string>('firs.merchantTin')) {
      throw new Error('FIRS_MERCHANT_TIN is required when FIRS is enabled');
    }
    if (mode !== 'disabled') this.logger.log(`FIRS adapter fallback: ${provider} (${mode})`);
  }

  /** Create the immutable compliance record; B2B/B2G immediately attempts pre-clearance. */
  async prepareOrder(orderId: string) {
    const order = await this.requireOrder(orderId);
    if (order.paymentMethod === 'owner_internal') return { skipped: true, reason: 'internal' };
    const providerConfig = await this.providerConfig(order.propertyId);
    if (providerConfig.mode === 'disabled') return { skipped: true };
    if (order.isSynthetic) return { skipped: true, reason: 'synthetic' };
    const record = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`select id from orders where id=${orderId} for update`;
      const order = await this.requireOrder(orderId, tx);
      if (order.paymentMethod === 'owner_internal')
        return { skipped: true as const, reason: 'internal' };
      const payload = this.buildPayload(order, providerConfig.merchantTin ?? '');
      const idempotencyKey = `firs_${orderId}_${order.invoiceType}_${order.financialRevision}`;
      return tx.firsInvoiceRecord.upsert({
        where: { idempotencyKey },
        update: {},
        create: {
          orderId,
          provider: providerConfig.provider,
          invoiceType: order.invoiceType,
          merchantTin: payload.merchantTin,
          buyerTin: order.buyerTin,
          buyerName: order.buyerName,
          invoiceNumber: payload.invoiceNumber,
          invoiceRevision: order.financialRevision,
          payload: payload as unknown as Prisma.InputJsonValue,
          payloadHash: payloadHash(payload),
          status: 'pending',
          idempotencyKey,
          sandbox: providerConfig.mode === 'sandbox',
        },
      });
    });
    return 'skipped' in record || record.invoiceType === 'b2c'
      ? record
      : this.transmitRecord(record.id);
  }

  async transmitB2C(orderId: string) {
    const prepared = await this.prepareOrder(orderId);
    if ('skipped' in prepared) return prepared;
    return this.transmitRecord(prepared.id);
  }

  async transmitB2B(orderId: string, _buyerTin?: string, _buyerName?: string) {
    return this.prepareOrder(orderId);
  }

  async transmitRecord(recordId: string) {
    const record = await this.prisma.firsInvoiceRecord.findUnique({
      where: { id: recordId },
      include: { order: { select: { propertyId: true } } },
    });
    if (!record) throw new NotFoundException('FIRS record not found');
    const currentConfig = await this.providerConfig(record.order.propertyId);
    if (currentConfig.mode === 'disabled') return record;
    if (['reported', 'cleared'].includes(record.status)) return record;
    if (record.nextAttemptAt && record.nextAttemptAt > new Date()) return record;
    if (
      record.status === 'transmitted' &&
      record.lastAttemptAt &&
      Date.now() - record.lastAttemptAt.getTime() < 2 * 60_000
    ) {
      return record;
    }

    const payload = record.payload
      ? (record.payload as unknown as FirsInvoicePayload)
      : this.buildPayload(await this.requireOrder(record.orderId), currentConfig.merchantTin ?? '');
    if (payloadHash(payload) !== record.payloadHash) {
      return this.prisma.firsInvoiceRecord.update({
        where: { id: record.id },
        data: {
          status: 'failed',
          errorCode: 'PAYLOAD_CHANGED',
          errorMessage: 'Order financial snapshot changed after invoice record creation',
          nextAttemptAt: null,
        },
      });
    }

    const attempts = record.attempts + 1;
    const claimed = await this.prisma.firsInvoiceRecord.updateMany({
      where: {
        id: record.id,
        status: record.status,
        attempts: record.attempts,
        updatedAt: record.updatedAt,
      },
      data: {
        status: 'transmitted',
        attempts,
        lastAttemptAt: new Date(),
        nextAttemptAt: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    if (claimed.count !== 1) {
      return this.prisma.firsInvoiceRecord.findUniqueOrThrow({ where: { id: record.id } });
    }
    try {
      if (
        currentConfig.provider !== record.provider ||
        record.sandbox !== (currentConfig.mode === 'sandbox') ||
        record.merchantTin !== currentConfig.merchantTin
      )
        throw new Error(
          'Invoice provider, mode or TIN changed. Reconcile this invoice before retrying.',
        );
      const adapter = await this.adapterFor(
        record.provider,
        record.order.propertyId,
        currentConfig.mode,
      );
      const result = await adapter.transmit(payload);
      const finalStatus = record.invoiceType === 'b2c' ? 'reported' : 'cleared';
      const now = new Date();
      return this.prisma.firsInvoiceRecord.update({
        where: { id: record.id },
        data: {
          status: finalStatus,
          firsReference: result.firsReference,
          firsQr: result.firsQr,
          transmittedAt: now,
          ...(finalStatus === 'reported' ? { reportedAt: now } : { clearedAt: now }),
          providerRawResponse: result.providerResponse as Prisma.InputJsonValue,
        },
      });
    } catch {
      const terminal = attempts >= 5;
      return this.prisma.firsInvoiceRecord.update({
        where: { id: record.id },
        data: {
          status: 'failed',
          errorCode: terminal ? 'DLQ' : 'PROVIDER_UNAVAILABLE',
          errorMessage: terminal
            ? 'Provider transmission exhausted automatic retries'
            : 'Provider transmission will be retried',
          nextAttemptAt: terminal
            ? null
            : new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000),
        },
      });
    }
  }

  async reconcilePending(limit = 100) {
    const records = await this.prisma.firsInvoiceRecord.findMany({
      where: {
        status: { in: ['pending', 'failed', 'transmitted'] },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
        attempts: { lt: 5 },
      },
      include: { order: true },
      take: limit,
      orderBy: { createdAt: 'asc' },
    });
    let completed = 0;
    for (const record of records) {
      if (record.invoiceType === 'b2c' && !record.order.deliveredAt) continue;
      const result = await this.transmitRecord(record.id);
      if (['reported', 'cleared'].includes(result.status)) completed += 1;
    }
    return { checked: records.length, completed };
  }

  queryRecords(filters: {
    propertyId?: string;
    status?: string;
    orderId?: string;
    limit?: number;
  }) {
    return this.prisma.firsInvoiceRecord.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.propertyId ? { order: { propertyId: filters.propertyId } } : {}),
      },
      take: filters.limit ?? 100,
      orderBy: { createdAt: 'desc' },
    });
  }

  async retryTransmission(recordId: string) {
    const current = await this.prisma.firsInvoiceRecord.findUnique({ where: { id: recordId } });
    if (!current) throw new NotFoundException('FIRS record not found');
    if (['reported', 'cleared'].includes(current.status)) {
      throw new ConflictException({
        error: {
          code: 'FIRS_ALREADY_FINAL',
          message: 'A cleared or reported invoice cannot be retransmitted',
        },
      });
    }
    if (current.status !== 'failed' || current.errorCode === 'PAYLOAD_CHANGED')
      throw new ConflictException('Review invoice before retry.');
    const claim = await this.prisma.firsInvoiceRecord.updateMany({
      where: { id: recordId, status: 'failed', updatedAt: current.updatedAt },
      data: { status: 'pending', attempts: 0, nextAttemptAt: null },
    });
    if (!claim.count) throw new ConflictException('Invoice has changed');
    return this.transmitRecord(recordId);
  }

  async overrideClearance(recordId: string, reason: string, user: StaffUserData) {
    const record = await this.prisma.firsInvoiceRecord.findUnique({
      where: { id: recordId },
      include: { order: true },
    });
    if (!record) throw new NotFoundException('FIRS record not found');
    if (record.invoiceType === 'b2c') {
      throw new BadRequestException({
        error: {
          code: 'FIRS_OVERRIDE_NOT_APPLICABLE',
          message: 'Clearance override applies only to B2B/B2G invoices',
        },
      });
    }
    if (record.status === 'cleared') {
      throw new ConflictException({
        error: {
          code: 'FIRS_ALREADY_CLEARED',
          message: 'A cleared invoice does not require an emergency override',
        },
      });
    }
    const now = new Date();
    const updated = await this.prisma.firsInvoiceRecord.update({
      where: { id: recordId },
      data: {
        clearanceOverrideAt: now,
        clearanceOverrideBy: user.id,
        clearanceOverrideReason: reason,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff',
      propertyId: record.order.propertyId,
      action: 'firs.clearance_overridden',
      targetType: 'firs_invoice_record',
      targetId: record.id,
      reason,
      before: { status: record.status },
      after: { status: updated.status, clearanceOverrideAt: now },
    });
    return updated;
  }

  private requireOrder(orderId: string, db: Prisma.TransactionClient = this.prisma) {
    return db.order
      .findUnique({
        where: { id: orderId },
        include: {
          ...billPayments,
          items: { orderBy: { id: 'asc' } },
          property: true,
          managerActions: {
            where: { action: { in: ['discount', 'partial_void', 'void'] }, status: 'completed' },
            select: { amountMinor: true, action: true },
          },
        },
      })
      .then((order) => {
        if (!order) throw new NotFoundException('Order not found');
        return documentOrder(db, order, true);
      });
  }

  private buildPayload(
    order: Awaited<ReturnType<FirsService['requireOrder']>>,
    merchantTin: string,
  ): FirsInvoicePayload {
    const discount = order.managerActions.reduce((sum, action) => sum + action.amountMinor, 0);
    const itemPrices = order.items.map((item) => item.linePriceMinor);
    const netSubtotal = order.subtotalMinor - discount;
    const netPrices = discount
      ? allocateTaxExclusive(itemPrices, netSubtotal, order.subtotalMinor)
      : itemPrices;
    const exclusiveAllocations = allocateTaxExclusive(
      netPrices,
      netSubtotal - order.taxMinor,
      netSubtotal,
    );
    const lineItems = order.items.map((item, index) => {
      const taxExclusive = exclusiveAllocations[index]!;
      return {
        description: snapshotName(item.menuItemSnapshot),
        quantity: item.quantity,
        unitPriceExclMinor: roundHalfUp(BigInt(taxExclusive), BigInt(item.quantity)),
        lineTaxExclusiveMinor: taxExclusive,
        vatRate:
          order.appliedVatRate != null
            ? Number(order.appliedVatRate)
            : order.property.taxConfig
              ? Number((order.property.taxConfig as Record<string, unknown>).vatRate ?? 0.075)
              : 0.075,
        vatMinor: netPrices[index]! - taxExclusive,
        lineTotalMinor: netPrices[index]!,
      };
    });
    if (order.serviceChargeMinor > 0) {
      lineItems.push({
        description: 'Service charge',
        quantity: 1,
        unitPriceExclMinor: order.serviceChargeMinor,
        lineTaxExclusiveMinor: order.serviceChargeMinor,
        vatRate: 0,
        vatMinor: 0,
        lineTotalMinor: order.serviceChargeMinor,
      });
    }
    if ((order.tipMinor ?? 0) > 0) {
      lineItems.push({
        description: 'Gratuity',
        quantity: 1,
        unitPriceExclMinor: order.tipMinor!,
        lineTaxExclusiveMinor: order.tipMinor!,
        vatRate: 0,
        vatMinor: 0,
        lineTotalMinor: order.tipMinor!,
      });
    }
    return {
      paid: billPaymentState(order) === 'paid',
      merchantTin,
      merchantName: invoiceName(order.property),
      ...(order.property.receiptRegistration
        ? { registration: order.property.receiptRegistration }
        : {}),
      contact: storedBrand(order.property).identity,
      invoiceNumber:
        order.financialRevision === 1
          ? order.number
          : `${order.number}-R${order.financialRevision}`,
      invoiceType: order.invoiceType as 'b2c' | 'b2b' | 'b2g',
      buyerTin: order.buyerTin ?? undefined,
      buyerName: order.buyerName ?? undefined,
      lineItems,
      totalMinor: order.totalMinor - discount,
      vatMinor: order.taxMinor,
      currency: order.currency,
      issuedAt: order.placedAt.toISOString(),
    };
  }

  private async adapterFor(provider: string, propertyId: string, mode: string) {
    if (provider === 'local_sandbox' && mode === 'sandbox') return new FirsSandboxAdapter();
    if (provider === 'nibss_ninvoicex') {
      const managed = await this.integrations?.keys?.invoice(propertyId, mode);
      if (managed) return new NibssNinvoiceAdapter(managed);
      if (this.config.get('firs.provider') === provider && this.config.get('firs.mode') === mode)
        return this.adapter;
    }
    throw new Error('Invoice credentials are unavailable for this mode.');
  }

  async readiness(propertyId: string) {
    const c = await this.providerConfig(propertyId);
    let configured = false;
    if (c.mode !== 'disabled' && c.merchantTin) {
      try {
        await this.adapterFor(c.provider, propertyId, c.mode);
        configured = true;
      } catch {
        configured = false;
      }
    }
    return { mode: c.mode, provider: c.provider, tin: Boolean(c.merchantTin), configured };
  }
  private providerConfig(propertyId: string) {
    if (this.integrations) return this.integrations.getFirs(propertyId);
    const mode = this.config.get<string>('firs.mode') ?? 'disabled';
    return Promise.resolve({
      provider: mode === 'disabled' ? 'none' : (this.config.get<string>('firs.provider') ?? 'none'),
      mode,
      merchantTin: this.config.get<string>('firs.merchantTin') || null,
    });
  }
}

function payloadHash(value: FirsInvoicePayload) {
  return createHash('sha256')
    .update(JSON.stringify(canonicalJson(value)))
    .digest('hex');
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalJson(entry)]),
    );
  }
  return value;
}

function roundHalfUp(numerator: bigint, denominator: bigint) {
  return Number((numerator * 2n + denominator) / (denominator * 2n));
}

/** Largest-remainder allocation keeps invoice lines equal to the order's exact VAT disclosure. */
export function allocateTaxExclusive(
  inclusiveLines: number[],
  totalExclusive: number,
  totalInclusive: number,
) {
  if (
    !inclusiveLines.every((line) => Number.isSafeInteger(line) && line >= 0) ||
    !Number.isSafeInteger(totalExclusive) ||
    totalExclusive < 0 ||
    !Number.isSafeInteger(totalInclusive) ||
    totalInclusive < 0 ||
    inclusiveLines.reduce((sum, line) => sum + line, 0) !== totalInclusive ||
    totalExclusive > totalInclusive
  ) {
    throw new RangeError('Invalid invoice allocation totals');
  }
  if (totalInclusive === 0) return inclusiveLines.map(() => 0);

  const denominator = BigInt(totalInclusive);
  const allocations = inclusiveLines.map((line, index) => {
    const numerator = BigInt(line) * BigInt(totalExclusive);
    return {
      index,
      amount: Number(numerator / denominator),
      remainder: numerator % denominator,
    };
  });
  let undistributed = totalExclusive - allocations.reduce((sum, entry) => sum + entry.amount, 0);
  for (const entry of [...allocations].sort((left, right) =>
    left.remainder === right.remainder
      ? left.index - right.index
      : left.remainder > right.remainder
        ? -1
        : 1,
  )) {
    if (undistributed === 0) break;
    entry.amount += 1;
    undistributed -= 1;
  }
  return allocations.sort((left, right) => left.index - right.index).map((entry) => entry.amount);
}

function snapshotName(value: Prisma.JsonValue) {
  const snapshot = value as Record<string, unknown>;
  return typeof snapshot.name === 'string' ? snapshot.name : 'Item';
}
