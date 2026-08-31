import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

/** PMS adapter interface (05 §4). */
export interface PmsAdapter {
  postFolio(posting: PmsPostingInput): Promise<PmsPostingResult>;
  reverseFolio(posting: PmsPostingInput): Promise<PmsPostingResult>;
}

export interface PmsPostingInput {
  orderId: string;
  folioRef?: string;
  amountMinor: number;
  currency: string;
  roomNumber: string;
  guestName?: string;
  description: string;
}

export interface PmsPostingResult {
  success: boolean;
  folioRef?: string;
  error?: string;
  rawResponse?: Record<string, unknown>;
}

/**
 * Local ledger adapter — default for Nigerian properties without a formal PMS.
 * Writes a row to PmsPosting and makes the data available for CSV export.
 */
export class LocalLedgerAdapter implements PmsAdapter {
  async postFolio(posting: PmsPostingInput): Promise<PmsPostingResult> {
    return {
      success: true,
      folioRef: `LL-${posting.orderId.slice(0, 8)}-${Date.now()}`,
    };
  }

  async reverseFolio(posting: PmsPostingInput): Promise<PmsPostingResult> {
    return {
      success: true,
      folioRef: `LL-REV-${posting.orderId.slice(0, 8)}`,
    };
  }
}

@Injectable()
export class PmsService {
  private readonly logger = new Logger(PmsService.name);
  private readonly adapter: PmsAdapter;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {
    // In production, resolve adapter from config
    this.adapter = new LocalLedgerAdapter();
    this.logger.log(`PMS adapter: ${this.config.get<string>('pms.adapter') ?? 'local_ledger'}`);
  }

  /** Post a folio charge for a room-charge order (FR-PA-001). */
  async postFolio(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.paymentMethod !== 'room_charge') return { skipped: true };

    const room = order.roomId
      ? await this.prisma.room.findUnique({ where: { id: order.roomId } })
      : null;

    const idempotencyKey = `pms_${orderId}_post_1`;
    const existing = await this.prisma.pmsPosting.findFirst({ where: { idempotencyKey } });
    if (existing && existing.status === 'posted') return existing;

    const result = await this.adapter.postFolio({
      orderId,
      amountMinor: order.totalMinor,
      currency: order.currency,
      roomNumber: room?.number ?? 'N/A',
      description: `Room Service Order ${order.number}`,
    });

    return this.prisma.pmsPosting.create({
      data: {
        orderId,
        pmsVendor: this.config.get<string>('pms.adapter') ?? 'local_ledger',
        pmsFolioRef: result.folioRef,
        amountMinor: order.totalMinor,
        status: result.success ? 'posted' : 'failed',
        lastError: result.error,
        vendorRawResponse: result.rawResponse as any,
        idempotencyKey,
      },
    });
  }

  /** Reverse a folio charge (FR-PA-004, on refund/void). */
  async reverseFolio(orderId: string) {
    const posting = await this.prisma.pmsPosting.findFirst({
      where: { orderId, status: 'posted' },
    });
    if (!posting) return { skipped: true, reason: 'No posted folio to reverse' };

    const result = await this.adapter.reverseFolio({
      orderId,
      folioRef: posting.pmsFolioRef ?? undefined,
      amountMinor: posting.amountMinor,
      currency: 'NGN',
      roomNumber: 'N/A',
      description: `Reversal for Order ${orderId.slice(0, 8)}`,
    });

    return this.prisma.pmsPosting.update({
      where: { id: posting.id },
      data: { status: result.success ? 'reversed' : 'failed', lastError: result.error },
    });
  }

  /** Query postings for reconciliation view. */
  async queryPostings(filters: { status?: string; limit?: number }) {
    return this.prisma.pmsPosting.findMany({
      where: filters.status ? { status: filters.status } : {},
      take: filters.limit ?? 100,
      orderBy: { createdAt: 'desc' },
    });
  }
}
