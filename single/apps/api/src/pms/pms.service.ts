import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';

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
      folioRef: posting.folioRef ?? `LL-${posting.orderId.slice(0, 8)}`,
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
  private readonly adapterName: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {
    this.adapterName = this.config.get<string>('pms.adapter') ?? 'local_ledger';
    if (!['local_ledger', 'none'].includes(this.adapterName)) {
      throw new Error(
        `PMS_ADAPTER=${this.adapterName} is not available in this build; use local_ledger or none`,
      );
    }
    this.adapter = new LocalLedgerAdapter();
    this.logger.log(`PMS adapter: ${this.adapterName}`);
  }

  async supportsRoomCharge(guestSessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: guestSessionId },
      select: { outlet: { select: { propertyId: true } } },
    });
    if (!session) return false;
    return (await this.providerForProperty(session.outlet.propertyId)) !== 'none';
  }

  /** Post a folio charge for a room-charge order (FR-PA-001). */
  async postFolio(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        roomStay: { include: { room: true } },
        payments: true,
        firsRecords: { orderBy: { invoiceRevision: 'desc' }, take: 1 },
      },
    });
    if (!order || order.paymentMethod !== 'room_charge') return { skipped: true };
    const provider = await this.providerForProperty(order.propertyId);
    if (provider === 'none') return { blocked: true, reason: 'pms_disabled' };
    if (provider !== 'local_ledger') return { blocked: true, reason: 'pms_adapter_unavailable' };
    if (order.isSynthetic) return { skipped: true, reason: 'synthetic' };
    if (!order.roomStay || !order.roomId || order.roomStay.roomId !== order.roomId) {
      return { blocked: true, reason: 'room_verification_missing' };
    }
    if (
      order.invoiceType !== 'b2c' &&
      (await this.firsModeForProperty(order.propertyId)) !== 'disabled' &&
      order.firsRecords[0]?.status !== 'cleared' &&
      !order.firsRecords[0]?.clearanceOverrideAt
    ) {
      return { blocked: true, reason: 'awaiting_firs_clearance' };
    }

    const posted = await this.prisma.pmsPosting.findMany({
      where: { orderId, status: 'posted' },
      orderBy: { createdAt: 'asc' },
    });
    const postedMinor = posted.reduce((sum, entry) => sum + entry.amountMinor, 0);
    const capturedMinor = order.payments
      .filter((entry) =>
        ['captured', 'refund_initiating', 'refund_pending', 'refund_unknown', 'refunded'].includes(
          entry.status,
        ),
      )
      .reduce((sum, entry) => sum + entry.amountMinor - (entry.refundedAmountMinor ?? 0), 0);
    const outstandingMinor = order.totalMinor - capturedMinor - postedMinor;
    if (outstandingMinor <= 0) return posted.at(-1) ?? { skipped: true, reason: 'no_balance' };

    const idempotencyKey = `pms_${orderId}_post_${order.financialRevision}`;
    const pending = await this.prisma.pmsPosting.upsert({
      where: { idempotencyKey },
      update: {},
      create: {
        orderId,
        pmsVendor: provider,
        pmsFolioRef: order.roomStay.folioRef,
        amountMinor: outstandingMinor,
        status: 'pending',
        attempts: 0,
        idempotencyKey,
      },
    });
    if (['posted', 'reversed', 'dlq'].includes(pending.status)) return pending;
    if (pending.nextAttemptAt && pending.nextAttemptAt > new Date()) return pending;
    if (pending.status === 'processing' && Date.now() - pending.updatedAt.getTime() < 2 * 60_000) {
      return pending;
    }

    const attempts = pending.attempts + 1;
    const claimed = await this.prisma.pmsPosting.updateMany({
      where: {
        id: pending.id,
        status: pending.status,
        attempts: pending.attempts,
        updatedAt: pending.updatedAt,
      },
      data: {
        status: 'processing',
        attempts,
        lastError: null,
        nextAttemptAt: null,
        amountMinor: outstandingMinor,
      },
    });
    if (claimed.count !== 1) {
      return this.prisma.pmsPosting.findUniqueOrThrow({ where: { id: pending.id } });
    }

    const result = await this.adapter.postFolio({
      orderId,
      folioRef: order.roomStay.folioRef,
      amountMinor: outstandingMinor,
      currency: order.currency,
      roomNumber: order.roomStay.room.number,
      description: `Room Service Order ${order.number}`,
    });

    const terminalFailure = !result.success && attempts >= 5;
    return this.prisma.pmsPosting.update({
      where: { id: pending.id },
      data: {
        pmsFolioRef: result.folioRef,
        amountMinor: outstandingMinor,
        status: result.success ? 'posted' : terminalFailure ? 'dlq' : 'failed',
        lastError: result.error,
        vendorRawResponse: result.rawResponse as any,
        nextAttemptAt:
          result.success || terminalFailure
            ? null
            : new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000),
      },
    });
  }

  private async providerForProperty(propertyId: string) {
    return this.integrations
      ? (await this.integrations.get(propertyId)).pmsProvider
      : this.adapterName;
  }

  private async firsModeForProperty(propertyId: string) {
    return this.integrations
      ? (await this.integrations.getFirs(propertyId)).mode
      : (this.config.get<string>('firs.mode') ?? 'disabled');
  }

  async reconcilePending(limit = 100) {
    const orders = await this.prisma.order.findMany({
      where: {
        paymentMethod: 'room_charge',
        isSynthetic: false,
        OR: [
          { pmsPostings: { none: {} } },
          {
            pmsPostings: {
              some: {
                status: 'failed',
                OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
              },
            },
          },
        ],
      },
      take: limit,
      orderBy: { placedAt: 'asc' },
    });
    let posted = 0;
    let blocked = 0;
    for (const order of orders) {
      const result = await this.postFolio(order.id);
      if ('status' in result && result.status === 'posted') posted += 1;
      if ('blocked' in result && result.blocked) blocked += 1;
    }
    return { checked: orders.length, posted, blocked };
  }

  /** Reverse a folio charge (FR-PA-004, on refund/void). */
  async reverseFolio(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        roomStay: { include: { room: true } },
        pmsPostings: { where: { status: 'posted' }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order?.roomStay || order.pmsPostings.length === 0) {
      return { skipped: true, reason: 'No posted folio to reverse' };
    }

    const results = [];
    for (const posting of order.pmsPostings) {
      const claimed = await this.prisma.pmsPosting.updateMany({
        where: { id: posting.id, status: 'posted', updatedAt: posting.updatedAt },
        data: { status: 'reversing', lastError: null },
      });
      if (claimed.count !== 1) continue;
      const result = await this.adapter.reverseFolio({
        orderId,
        folioRef: posting.pmsFolioRef ?? order.roomStay.folioRef,
        amountMinor: posting.amountMinor,
        currency: order.currency,
        roomNumber: order.roomStay.room.number,
        description: `Reversal for Room Service Order ${order.number}`,
      });
      results.push(
        await this.prisma.pmsPosting.update({
          where: { id: posting.id },
          data: { status: result.success ? 'reversed' : 'failed', lastError: result.error },
        }),
      );
    }
    return { reversed: results.filter((entry) => entry.status === 'reversed').length, results };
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
