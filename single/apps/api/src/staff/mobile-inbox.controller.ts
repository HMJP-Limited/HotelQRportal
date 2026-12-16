import {
  Body,
  Controller,
  ForbiddenException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const request = z
  .object({
    kind: z.enum(['placed', 'ready', 'payment']),
    ids: z.array(z.string().uuid()).max(200),
    read: z.array(z.string().uuid()).max(200),
  })
  .strict();
const roles: Record<string, string[]> = {
  placed: ['kitchen', 'bar', 'waiter', 'manager', 'property_admin', 'group_admin'],
  ready: ['waiter', 'runner', 'manager', 'group_admin'],
  payment: ['cashier'],
};

// Only exchange acknowledgements for the authenticated actor's own queue.
// No order details or other users' read state are returned.
@Controller('api/v1/staff/mobile/inbox')
@UseGuards(JwtAuthGuard)
export class MobileInboxController {
  constructor(private db: PrismaClient) {}
  @Post(':outletId')
  async sync(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(request)) { kind, ids, read }: z.infer<typeof request>,
  ) {
    const properties = actor.roles
      .filter(
        (r) =>
          roles[kind]!.includes(r.role) &&
          (!r.outletId || (r.outletId === outletId && r.role !== 'group_admin')),
      )
      .map((r) => r.propertyId);
    if (
      !properties.length ||
      !(await this.db.outlet.findFirst({
        where: { id: outletId, status: 'active', propertyId: { in: properties } },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const acknowledged = read.filter((id) => ids.includes(id));
    if (acknowledged.length)
      await this.db.$executeRaw`
 INSERT INTO "mobile_alert_reads" ("userId","outletId","kind","orderId")
 SELECT ${actor.id},${outletId},${kind},id FROM orders WHERE "outletId"=${outletId}
 AND id IN (${Prisma.join(acknowledged)}) AND NOT "isSynthetic"
 ON CONFLICT DO NOTHING`;
    const rows = ids.length
      ? await this.db.$queryRaw<{ orderId: string }[]>`
 SELECT "orderId" FROM "mobile_alert_reads" WHERE "userId"=${actor.id} AND "outletId"=${outletId} AND kind=${kind}
 AND "orderId" IN (${Prisma.join(ids)})`
      : [];
    return { read: rows.map((r) => r.orderId) };
  }
}
