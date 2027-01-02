import { cashierAccess, frontDeskAccount } from '@hotelqr/contracts';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export function assistedOutletScope(
  actor: StaffUserData,
  cashierOnly = false,
): Prisma.OutletWhereInput {
  if (frontDeskAccount(actor)) return { OR: [] };
  return {
    OR: actor.roles
      .filter((assignment) =>
        cashierOnly
          ? cashierAccess(assignment)
          : (assignment.role === 'group_admin' && !assignment.outletId) ||
            ASSISTED_ORDER_ROLES.some((role) => role === assignment.role),
      )
      .map(({ propertyId, outletId }) => ({ propertyId, ...(outletId ? { id: outletId } : {}) })),
  };
}

// Both reference lookup and rendering must use the role at the requested outlet.
export function documentScope(actor: StaffUserData, kind?: string): Prisma.OutletWhereInput {
  if (frontDeskAccount(actor)) return { OR: [] };
  const station =
    kind === 'kot'
      ? 'kitchen'
      : kind === 'bot'
        ? 'bar'
        : kind === 'reconciliation'
          ? 'accountant'
          : null;
  if (!station) return assistedOutletScope(actor);
  return {
    OR: actor.roles
      .filter(
        (r) =>
          (r.role === 'group_admin' && !r.outletId) ||
          ['property_admin', 'manager', station].includes(r.role),
      )
      .map((r) => ({ propertyId: r.propertyId, ...(r.outletId ? { id: r.outletId } : {}) })),
  };
}

// An authorised receiving cashier may issue the one guest document for a
// specific linked order. No additional catalogue, refund or tax permissions.
export async function guestDocumentScope(
  tx: Prisma.TransactionClient,
  actor: StaffUserData,
  outletId: string,
  reference: string,
  kind?: string,
): Promise<Prisma.OrderWhereInput> {
  const base = { outletId, outlet: documentScope(actor, kind), isSynthetic: false };
  if (
    frontDeskAccount(actor) ||
    actor.lockedStation ||
    (kind && !['sales', 'check', 'combined'].includes(kind))
  )
    return base;
  const properties = actor.roles
    .filter((r) => cashierAccess(r) && (!r.outletId || r.outletId === outletId))
    .map((r) => r.propertyId);
  if (!properties.length) return base;
  const [linked] = await tx.$queryRaw<
    { id: string }[]
  >`select o.id from active_orders o join split_sales s on s.order_id=o.id left join pos_options c on c.property_id=o."propertyId" and c.area='routing' where o."propertyId"=any(${properties}::text[]) and o.id=${reference} and s.destination=${outletId} and o."outletId"<>s.destination and not o."isSynthetic" and coalesce((c.settings->'settlement'->>'crossOutlet')::boolean,true) limit 1`;
  return linked ? { id: linked.id, isSynthetic: false, propertyId: { in: properties } } : base;
}
