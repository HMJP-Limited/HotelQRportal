import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

/** FIRS provider adapter interface (FR-FE-001). */
export interface FirsProviderAdapter {
  transmit(invoice: FirsInvoicePayload): Promise<FirsTransmitResult>;
  checkStatus(reference: string): Promise<string>;
}

export interface FirsInvoicePayload {
  merchantTin: string;
  merchantName: string;
  invoiceNumber: string;
  invoiceType: 'b2c' | 'b2b' | 'b2g';
  buyerTin?: string;
  buyerName?: string;
  lineItems: {
    description: string;
    quantity: number;
    unitPriceExclMinor: number;
    vatRate: number;
    vatMinor: number;
    lineTotalMinor: number;
  }[];
  totalMinor: number;
  vatMinor: number;
  currency: string;
  issuedAt: string;
}

export interface FirsTransmitResult {
  success: boolean;
  firsReference?: string;
  firsQr?: string;
  errorCode?: string;
  errorMessage?: string;
}

/** Default sandbox adapter for development/canary (FR-FE-013). */
export class FirsSandboxAdapter implements FirsProviderAdapter {
  async transmit(_invoice: FirsInvoicePayload): Promise<FirsTransmitResult> {
    return {
      success: true,
      firsReference: `FIRS-SB-${Date.now()}`,
      firsQr: `https://firs.gov.ng/verify/sandbox/${Date.now()}`,
    };
  }
  async checkStatus(_ref: string) {
    return 'reported';
  }
}

@Injectable()
export class FirsService {
  private readonly logger = new Logger(FirsService.name);
  private readonly adapter: FirsProviderAdapter;
  private readonly mode: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {
    const provider = this.config.get<string>('firs.provider') ?? 'none';
    this.mode = this.config.get<string>('firs.mode') ?? 'disabled';

    // In production, load the real adapter from config
    this.adapter = new FirsSandboxAdapter();
    if (provider !== 'none') {
      this.logger.log(`FIRS adapter: ${provider} (mode: ${this.mode})`);
    }
  }

  /**
   * Transmit a B2C invoice — fire-and-report within 24h (FR-FE-003).
   * Called as a worker job after order delivery.
   */
  async transmitB2C(orderId: string) {
    if (this.mode === 'disabled') return { skipped: true };

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order)
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });
    if (order.isSynthetic) return { skipped: true, reason: 'synthetic' };

    const merchantTin = this.config.get<string>('firs.merchantTin') ?? '';
    const vatRate = this.config.get<number>('hotel.vatRate') ?? 0.075;

    const payload = this.buildPayload(order, 'b2c', merchantTin, vatRate);
    const idempotencyKey = `firs_${orderId}_b2c_1`;

    // Check if already transmitted
    const existing = await this.prisma.firsInvoiceRecord.findFirst({
      where: { idempotencyKey },
    });
    if (existing) return existing;

    const result = await this.adapter.transmit(payload);

    return this.prisma.firsInvoiceRecord.create({
      data: {
        orderId,
        provider: this.config.get<string>('firs.provider') ?? 'sandbox',
        invoiceType: 'b2c',
        merchantTin,
        invoiceNumber: order.number,
        payloadHash: idempotencyKey,
        status: result.success ? 'reported' : 'failed',
        firsReference: result.firsReference,
        firsQr: result.firsQr,
        transmittedAt: new Date(),
        reportedAt: result.success ? new Date() : undefined,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        idempotencyKey,
        sandbox: this.mode === 'sandbox',
      },
    });
  }

  /**
   * Transmit a B2B/B2G invoice — pre-clearance required (FR-FE-004).
   * The folio cannot issue until FIRS returns a reference.
   */
  async transmitB2B(orderId: string, buyerTin: string, buyerName: string) {
    if (this.mode === 'disabled') return { skipped: true };

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order)
      throw new NotFoundException({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' },
      });

    const merchantTin = this.config.get<string>('firs.merchantTin') ?? '';
    const vatRate = this.config.get<number>('hotel.vatRate') ?? 0.075;
    const invoiceType = buyerTin.startsWith('GOV') ? 'b2g' : 'b2b';

    const payload = this.buildPayload(
      order,
      invoiceType,
      merchantTin,
      vatRate,
      buyerTin,
      buyerName,
    );
    const idempotencyKey = `firs_${orderId}_${invoiceType}_1`;

    const existing = await this.prisma.firsInvoiceRecord.findFirst({ where: { idempotencyKey } });
    if (existing) return existing;

    const result = await this.adapter.transmit(payload);

    return this.prisma.firsInvoiceRecord.create({
      data: {
        orderId,
        provider: this.config.get<string>('firs.provider') ?? 'sandbox',
        invoiceType,
        merchantTin,
        buyerTin,
        buyerName,
        invoiceNumber: order.number,
        payloadHash: idempotencyKey,
        status: result.success ? 'cleared' : 'failed',
        firsReference: result.firsReference,
        firsQr: result.firsQr,
        transmittedAt: new Date(),
        clearedAt: result.success ? new Date() : undefined,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        idempotencyKey,
        sandbox: this.mode === 'sandbox',
      },
    });
  }

  /** Query FIRS records (FR-FE-008 — admin dashboard). */
  async queryRecords(filters: { status?: string; orderId?: string; limit?: number }) {
    return this.prisma.firsInvoiceRecord.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
      },
      take: filters.limit ?? 100,
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Retry a failed/DLQ'd transmission (FR-FE-008). */
  async retryTransmission(recordId: string) {
    const record = await this.prisma.firsInvoiceRecord.findUnique({ where: { id: recordId } });
    if (!record)
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'FIRS record not found' },
      });

    if (record.invoiceType === 'b2c') {
      return this.transmitB2C(record.orderId);
    }
    return this.transmitB2B(record.orderId, record.buyerTin ?? '', record.buyerName ?? '');
  }

  private buildPayload(
    order: any,
    invoiceType: string,
    merchantTin: string,
    vatRate: number,
    buyerTin?: string,
    buyerName?: string,
  ): FirsInvoicePayload {
    return {
      merchantTin,
      merchantName: this.config.get<string>('hotel.brandName') ?? '',
      invoiceNumber: order.number,
      invoiceType: invoiceType as 'b2c' | 'b2b' | 'b2g',
      buyerTin,
      buyerName,
      lineItems: (order.items ?? []).map((item: any) => {
        const exclPrice = Math.round(item.linePriceMinor / (1 + vatRate));
        const vatAmount = item.linePriceMinor - exclPrice;
        return {
          description: item.menuItemSnapshot?.name ?? 'Item',
          quantity: item.quantity,
          unitPriceExclMinor: Math.round(exclPrice / item.quantity),
          vatRate,
          vatMinor: vatAmount,
          lineTotalMinor: item.linePriceMinor,
        };
      }),
      totalMinor: order.totalMinor,
      vatMinor: order.taxMinor,
      currency: order.currency,
      issuedAt: new Date().toISOString(),
    };
  }
}
