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
 with balances as (
 select b.id,coalesce(i."baseNameI18n"->>'en',i.sku) product,
 case when b."locationKey"='shared' then 'Shared stock' else coalesce(o."nameI18n"->>'en',s.name) end location,
 b."onHand"-b.reserved available,coalesce(r.minimum,(v.settings->>'stock')::int,5) minimum
 from stock_balances b
 join menu_items i on i.id=b."menuItemId" and i."propertyId"=b."propertyId" and i."stockTracked" and i."isActive"
 left join outlets o on o.id=b."locationKey" and o."propertyId"=b."propertyId" and o.status='active'
 left join store_locations s on s.id=b."locationKey" and s.property_id=b."propertyId"
 left join hotel_view_options v on v.property_id=b."propertyId"
 left join store_rules r on r.property_id=b."propertyId" and r.item=i.id and r.location=b."locationKey"
 where b."propertyId"=${p} and (${all} or o.id=any(${outlets}::text[]))
 and coalesce((v.settings->>'alertStock')::boolean,true))
 select * from balances where location is not null and available<=minimum order by available,location,product,id`;
}
