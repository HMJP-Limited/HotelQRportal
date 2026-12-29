import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export async function stockAlerts(db: Prisma.TransactionClient, p: string, user: StaffUserData) {
  const roles = user.roles.filter(
    (r) => r.propertyId === p && ['stock_keeper', 'property_admin', 'group_admin'].includes(r.role),
  );
  if (user.lockedStation || !roles.length) throw new ForbiddenException();
  const all = roles.some((r) => !r.outletId);
  const outlets = roles.map((r) => r.outletId).filter((id): id is string => !!id);
  return db.$queryRaw<
    { id: string; product: string; location: string; available: number; minimum: number }[]
  >`
 select id,coalesce(product,sku) product,location,"onHand"-reserved available,minimum
 from operational_balances where "propertyId"=${p} and (${all} or "locationKey"=any(${outlets}::text[]))
 and alerts and location is not null and "onHand"-reserved<=minimum order by available,location,product`;
}
