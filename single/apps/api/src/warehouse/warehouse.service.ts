import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { WarehouseDataset, WarehouseExportQuery } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

interface CursorValue {
  at: Date;
  id: string;
}

interface ExportRow {
  at: Date;
  id: string;
  record: Record<string, unknown>;
}

@Injectable()
export class WarehouseService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async export(propertyId: string, query: WarehouseExportQuery, actor: StaffUserData) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true },
    });
    if (!property) throw new NotFoundException('Property not found');
    const cursor = query.cursor ? this.decodeCursor(query.cursor) : null;
    const rows = await this.dataset(query.dataset, propertyId, cursor, query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const nextCursor = hasMore && last ? this.encodeCursor(last.at, last.id) : null;
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'warehouse.exported',
      targetType: query.dataset,
      after: { recordCount: page.length, hasMore },
    });
    return {
      schemaVersion: '2026-09-01' as const,
      propertyId,
      dataset: query.dataset,
      generatedAt: new Date().toISOString(),
      records: page.map((row) => row.record),
      nextCursor,
    };
  }

  private dataset(
    dataset: WarehouseDataset,
    propertyId: string,
    cursor: CursorValue | null,
    take: number,
  ) {
    switch (dataset) {
      case 'order_events':
        return this.orderEvents(propertyId, cursor, take);
      case 'payments':
        return this.payments(propertyId, cursor, take);
      case 'service_requests':
        return this.serviceRequests(propertyId, cursor, take);
      case 'loyalty_entries':
        return this.loyaltyEntries(propertyId, cursor, take);
    }
  }

  private async orderEvents(propertyId: string, cursor: CursorValue | null, take: number) {
    const events = await this.prisma.orderEvent.findMany({
      where: {
        order: { propertyId },
        ...this.after('createdAt', cursor),
      } as Prisma.OrderEventWhereInput,
      include: { order: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
    return events.map((event): ExportRow => ({
      at: event.createdAt,
      id: event.id,
      record: {
        eventId: event.id,
        occurredAt: event.createdAt.toISOString(),
        orderId: event.orderId,
        outletId: event.order.outletId,
        orderNumber: event.order.number,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        revision: event.revision,
        actorType: event.actorType,
        subtotalMinor: event.order.subtotalMinor,
        taxMinor: event.order.taxMinor,
        serviceChargeMinor: event.order.serviceChargeMinor,
        tipMinor: event.order.tipMinor ?? 0,
        totalMinor: event.order.totalMinor,
        currency: event.order.currency,
        paymentMethod: event.order.paymentMethod,
        invoiceType: event.order.invoiceType,
        scheduledFor: event.order.scheduledFor?.toISOString() ?? null,
        isSynthetic: event.order.isSynthetic,
      },
    }));
  }

  private async payments(propertyId: string, cursor: CursorValue | null, take: number) {
    const payments = await this.prisma.payment.findMany({
      where: {
        order: { propertyId },
        ...this.after('updatedAt', cursor),
      } as Prisma.PaymentWhereInput,
      include: { order: { select: { outletId: true } } },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take,
    });
    return payments.map((payment): ExportRow => ({
      at: payment.updatedAt,
      id: payment.id,
      record: {
        paymentId: payment.id,
        orderId: payment.orderId,
        outletId: payment.order.outletId,
        method: payment.method,
        provider: payment.provider,
        status: payment.status,
        amountMinor: payment.amountMinor,
        refundedAmountMinor: payment.refundedAmountMinor ?? 0,
        currency: payment.currency,
        capturedAt: payment.capturedAt?.toISOString() ?? null,
        updatedAt: payment.updatedAt.toISOString(),
      },
    }));
  }

  private async serviceRequests(propertyId: string, cursor: CursorValue | null, take: number) {
    const requests = await this.prisma.serviceRequest.findMany({
      where: {
        propertyId,
        ...this.after('updatedAt', cursor),
      } as Prisma.ServiceRequestWhereInput,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take,
    });
    return requests.map((request): ExportRow => ({
      at: request.updatedAt,
      id: request.id,
      record: {
        requestId: request.id,
        outletId: request.outletId,
        type: request.type,
        status: request.status,
        assignedSection: request.assignedSection,
        quantity: request.quantity,
        requestedFor: request.requestedFor?.toISOString() ?? null,
        claimedAt: request.claimedAt?.toISOString() ?? null,
        completedAt: request.completedAt?.toISOString() ?? null,
        createdAt: request.createdAt.toISOString(),
        updatedAt: request.updatedAt.toISOString(),
      },
    }));
  }

  private async loyaltyEntries(propertyId: string, cursor: CursorValue | null, take: number) {
    const entries = await this.prisma.loyaltyEntry.findMany({
      where: {
        account: { propertyId },
        ...this.after('createdAt', cursor),
      } as Prisma.LoyaltyEntryWhereInput,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
    return entries.map((entry): ExportRow => ({
      at: entry.createdAt,
      id: entry.id,
      record: {
        entryId: entry.id,
        orderId: entry.orderId,
        type: entry.type,
        points: entry.points,
        valueMinor: entry.valueMinor,
        createdAt: entry.createdAt.toISOString(),
      },
    }));
  }

  private after(field: 'createdAt' | 'updatedAt', cursor: CursorValue | null) {
    if (!cursor) return {};
    return {
      OR: [{ [field]: { gt: cursor.at } }, { [field]: cursor.at, id: { gt: cursor.id } }],
    } as Record<string, unknown>;
  }

  private encodeCursor(at: Date, id: string) {
    return Buffer.from(JSON.stringify({ at: at.toISOString(), id }), 'utf8').toString('base64url');
  }

  private decodeCursor(value: string): CursorValue {
    try {
      const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
        at?: unknown;
        id?: unknown;
      };
      const at = typeof parsed.at === 'string' ? new Date(parsed.at) : new Date(Number.NaN);
      if (!Number.isFinite(at.getTime()) || typeof parsed.id !== 'string' || !parsed.id) throw 0;
      return { at, id: parsed.id };
    } catch {
      throw new BadRequestException({
        error: { code: 'INVALID_WAREHOUSE_CURSOR', message: 'Warehouse cursor is invalid' },
      });
    }
  }
}
