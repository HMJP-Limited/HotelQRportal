import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_RETENTION_POLICY,
  RetentionPolicySchema,
  type RetentionPolicy,
} from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';

const DAY_MS = 86_400_000;

@Injectable()
export class RetentionPolicyService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async get(propertyId: string): Promise<RetentionPolicy> {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { retentionPolicy: true },
    });
    if (!property) throw new NotFoundException('Property not found');
    return this.resolve(property.retentionPolicy);
  }

  async update(propertyId: string, policy: RetentionPolicy, actorId: string) {
    const before = await this.get(propertyId);
    await this.prisma.property.update({
      where: { id: propertyId },
      data: { retentionPolicy: policy as unknown as Prisma.InputJsonValue },
    });

    const now = new Date();
    const phoneCutoff = new Date(now.getTime() + policy.guestContactDays * DAY_MS);
    await this.prisma.$executeRaw`
      UPDATE "guest_sessions" AS session
      SET "notifyPhonePurgeAt" = LEAST(session."notifyPhonePurgeAt", ${phoneCutoff})
      FROM "outlets" AS outlet
      WHERE session."outletId" = outlet."id"
        AND outlet."propertyId" = ${propertyId}
        AND session."notifyPhoneEnc" IS NOT NULL
        AND session."notifyPhonePurgeAt" IS NOT NULL
    `;
    await this.prisma.$executeRaw`
      UPDATE "delivery_proofs" AS proof
      SET "expiresAt" = LEAST(
        proof."expiresAt",
        proof."createdAt" + (${policy.deliveryProofDays} * INTERVAL '1 day')
      )
      FROM "orders" AS order_record
      WHERE proof."orderId" = order_record."id"
        AND order_record."propertyId" = ${propertyId}
    `;

    await this.audit.log({
      actorId,
      actorType: 'staff',
      propertyId,
      action: 'admin.retention_policy.updated',
      targetType: 'property',
      targetId: propertyId,
      before,
      after: policy,
    });
    return policy;
  }

  async forGuestSession(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      select: { outlet: { select: { property: { select: { retentionPolicy: true } } } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    return this.resolve(session.outlet.property.retentionPolicy);
  }

  async purgeOperationalData(at = new Date(), limitPerProperty = 500) {
    const properties = await this.prisma.property.findMany({
      select: { id: true, retentionPolicy: true },
    });
    let abandonedCarts = 0;
    let pushSubscriptions = 0;
    for (const property of properties) {
      const policy = this.resolve(property.retentionPolicy);
      const cartCutoff = new Date(at.getTime() - policy.abandonedCartDays * DAY_MS);
      const carts = await this.prisma.cart.findMany({
        where: {
          outlet: { propertyId: property.id },
          status: 'open',
          updatedAt: { lte: cartCutoff },
        },
        select: { id: true },
        take: limitPerProperty,
      });
      const cartIds = carts.map((cart) => cart.id);
      if (cartIds.length) {
        await this.prisma.$transaction([
          this.prisma.cartItem.deleteMany({ where: { cartId: { in: cartIds } } }),
          this.prisma.cart.deleteMany({ where: { id: { in: cartIds }, status: 'open' } }),
        ]);
        abandonedCarts += cartIds.length;
      }

      const pushCutoff = new Date(at.getTime() - policy.pushSubscriptionDays * DAY_MS);
      const removed = await this.prisma.pushSubscription.deleteMany({
        where: {
          guestSession: { outlet: { propertyId: property.id } },
          OR: [{ expiresAt: { lte: at } }, { updatedAt: { lte: pushCutoff } }],
        },
      });
      pushSubscriptions += removed.count;
    }
    return { abandonedCarts, pushSubscriptions };
  }

  purgeAiActivity(at = new Date()) {
    const cutoff = new Date(at.getTime() - 90 * DAY_MS);
    return this.prisma.$executeRaw`
      DELETE FROM staff_ai_activity
      WHERE id IN (
        SELECT id FROM staff_ai_activity
        WHERE created_at < ${cutoff}
        ORDER BY created_at LIMIT 5000
      )
    `;
  }

  resolve(value: Prisma.JsonValue | null | undefined): RetentionPolicy {
    if (value === null || value === undefined) return { ...DEFAULT_RETENTION_POLICY };
    const parsed = RetentionPolicySchema.safeParse(value);
    if (!parsed.success) throw new Error('Stored property retention policy is invalid');
    return parsed.data;
  }
}
