import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Audit log service — immutable, append-only (NFR-SEC-013, FR-AC-011).
 * Logs every sensitive action with before/after JSONB snapshots.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaClient) {}

  async log(entry: {
    actorId?: string;
    actorType: string;
    propertyId?: string;
    action: string;
    targetType?: string;
    targetId?: string;
    before?: any;
    after?: any;
    reason?: string;
    ip?: string;
    userAgent?: string;
  }) {
    return this.prisma.auditLog.create({ data: entry });
  }

  async query(filters: {
    propertyId?: string;
    actorId?: string;
    action?: string;
    targetType?: string;
    limit?: number;
    offset?: number;
  }) {
    return this.prisma.auditLog.findMany({
      where: {
        ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
        ...(filters.actorId ? { actorId: filters.actorId } : {}),
        ...(filters.action ? { action: filters.action } : {}),
        ...(filters.targetType ? { targetType: filters.targetType } : {}),
      },
      take: filters.limit ?? 100,
      skip: filters.offset ?? 0,
      orderBy: { createdAt: 'desc' },
    });
  }
}
