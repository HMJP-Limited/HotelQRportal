import { menuSection } from '../menu/menu-section.js';
import { productCatalogueGroup } from '@hotelqr/contracts';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { MenuItem, OutletMenuItem, Prisma, StockBalance } from '@prisma/client';

type StockLink = Pick<OutletMenuItem, 'stockMode' | 'supplyLocation'>;
// Recipes may override the ingredient's own supplying location on the finished item.
export function saleStockLocation(outlet: string, sale: StockLink, stock: StockLink | undefined) {
  return (
    sale.supplyLocation ??
    stock?.supplyLocation ??
    (stock?.stockMode === 'outlet' ? outlet : 'shared')
  );
}

export function canSellProduct(
  item: Pick<MenuItem, 'isActive' | 'reviewRequired' | 'catalogManaged' | 'catalogOutletId'> &
    Partial<Pick<MenuItem, 'catalogAssignmentMode' | 'catalogOutletIds'>>,
  outletId: string,
) {
  return item.isActive && !item.reviewRequired && productAssignedToOutlet(item, outletId);
}

/** Assignment is independent from an outlet's temporary pause/availability. */
export function productAssignedToOutlet(
  item: Pick<MenuItem, 'catalogManaged' | 'catalogOutletId'> &
    Partial<Pick<MenuItem, 'catalogAssignmentMode' | 'catalogOutletIds'>>,
  outletId: string,
) {
  return item.catalogAssignmentMode === 'selected'
    ? Boolean(item.catalogOutletIds?.includes(outletId))
    : !item.catalogManaged || !item.catalogOutletId || item.catalogOutletId === outletId;
}

export function productPriceMode(
  item: Pick<MenuItem, 'catalogManaged'>,
  binding: Pick<OutletMenuItem, 'priceOverrideMinor'> &
    Partial<Pick<OutletMenuItem, 'priceSource'>>,
): 'default' | 'custom' {
  if (binding.priceSource === 'default' || binding.priceSource === 'custom')
    return binding.priceSource;
  return item.catalogManaged && binding.priceOverrideMinor === null ? 'default' : 'custom';
}

// Bind computed availability only to this request's Prisma records. This keeps
// raw ingredients, costs and stock locations out of all guest responses.
const supply = new WeakMap<object, number>();
export async function loadSupply(
  tx: Prisma.TransactionClient,
  p: string,
  outlet: string,
  bindings: { id: string }[],
  lines: { outletMenuItemId: string; quantity: number }[] = [],
) {
  const short = new Set<string>();
  if (!bindings.length || !p || !tx.$queryRaw) return short;
  // Resolve stock at the supplying outlet while keeping the guest-facing binding and price.
  const [rule] =
    (await tx.$queryRaw<{ food: string; drinks: string }[]>`
   select r->>'food' as food,r->>'drinks' as drinks from pos_options c cross join lateral jsonb_array_elements(c.settings->'rules') r
   where c.property_id=${p} and c.area='routing' and c.settings->>'enabled'='true' and r->>'source'=${outlet}`) ??
    [];
  const aliases = new Map<string, string>();
  const locations = new Set([outlet]);
  if (rule?.food && rule.drinks) {
    const source = await tx.outletMenuItem.findMany({
      where: {
        id: { in: bindings.map((i) => i.id) },
        outletId: outlet,
        menuItem: { propertyId: p },
      },
      select: {
        id: true,
        menuItem: {
          select: {
            sku: true,
            sourceData: true,
            category: { select: { code: true } },
            outletMenuItems: {
              where: {
                outletId: { in: [rule.food, rule.drinks] },
                outlet: { propertyId: p, status: 'active' },
              },
              select: { id: true, outletId: true },
            },
          },
        },
      },
    });
    for (const b of source) {
      if (productCatalogueGroup(b.menuItem) === 'services') continue;
      const destination = rule[menuSection(b.menuItem)];
      if (destination === outlet) continue;
      const target = b.menuItem.outletMenuItems.find((i) => i.outletId === destination);
      if (target) {
        aliases.set(target.id, b.id);
        locations.add(destination);
      }
    }
  }
  const routed = new Set(aliases.values());
  const parts = (
    (await tx.$queryRaw<
      {
        binding: string;
        component: string;
        location: string;
        needed: number;
        free: number;
        site: string;
      }[]
    >`
    select site,binding,component,location,sum(needed)::float8 needed,min(free) free from unnest(${[...locations]}::text[]) site
    cross join lateral store_supply28(${p},site) group by site,binding,component,location`) ?? []
  ).flatMap((row) => {
    const source = aliases.get(row.binding);
    if (source) return [{ ...row, binding: source }];
    return (!row.site || row.site === outlet) && !routed.has(row.binding) ? [row] : [];
  });
  const capacities = new Map<string, number>(),
    demand = new Map<string, number>(),
    quantities = new Map<string, number>();
  for (const l of lines)
    quantities.set(l.outletMenuItemId, (quantities.get(l.outletMenuItemId) ?? 0) + l.quantity);
  for (const part of parts ?? []) {
    const key = JSON.stringify([part.component, part.location]);
    demand.set(key, (demand.get(key) ?? 0) + (quantities.get(part.binding) ?? 0) * part.needed);
    capacities.set(
      part.binding,
      Math.min(
        capacities.get(part.binding) ?? Infinity,
        part.needed > 0 ? Math.floor(part.free / part.needed) : 0,
      ),
    );
  }
  for (const part of parts ?? [])
    if ((demand.get(JSON.stringify([part.component, part.location])) ?? 0) > part.free)
      short.add(part.binding);
  for (const item of bindings) {
    const capacity = capacities.get(item.id);
    if (capacity !== undefined) supply.set(item, capacity);
  }
  return short;
}
export function availableStock(
  item: Pick<MenuItem, 'stockTracked'> & { stockBalances: StockBalance[] },
  binding: Pick<OutletMenuItem, 'outletId' | 'stockMode'> & { supplyLocation?: string | null },
): number | null {
  if (supply.has(binding)) return supply.get(binding)!;
  if (!item.stockTracked) return null;
  const balance = item.stockBalances.find(
    (entry) =>
      entry.locationKey ===
      (binding.supplyLocation ?? (binding.stockMode === 'outlet' ? binding.outletId : 'shared')),
  );
  return balance ? balance.onHand - balance.reserved : 0;
}

/** Copy the default only into inheriting outlets. Explicit price overrides survive edits. */
export async function syncProductOutlets(
  tx: Prisma.TransactionClient,
  item: MenuItem,
  options: { createMissing?: boolean } = {},
) {
  if (item.catalogManaged && item.basePriceMinor === null)
    throw new BadRequestException('Enter a shared selling price for this product');
  const property = await tx.property.findUniqueOrThrow({ where: { id: item.propertyId } });
  if (item.catalogAssignmentMode !== 'selected' && item.catalogOutletId) {
    const target = await tx.outlet.findFirst({
      where: { id: item.catalogOutletId, propertyId: item.propertyId, status: 'active' },
    });
    if (!target)
      throw new BadRequestException('The selected outlet must be active and belong to this hotel');
  }
  const outlets = await tx.outlet.findMany({
    where: { propertyId: item.propertyId, status: 'active' },
  });
  const allowed = outlets.filter((outlet) => productAssignedToOutlet(item, outlet.id));
  // Assignment and global product publication are enforced by canSellProduct.
  // Neither operation overwrites an outlet's independent pause state.
  for (const outlet of item.catalogManaged && options.createMissing ? allowed : []) {
    await tx.outletMenuItem.upsert({
      where: { outletId_menuItemId: { outletId: outlet.id, menuItemId: item.id } },
      create: {
        outletId: outlet.id,
        menuItemId: item.id,
        priceMinor: item.basePriceMinor!,
        currency: property.baseCurrency,
        kitchenStation: item.kitchenStation,
        availabilityWindows: ['all_day'],
        isAvailable: true,
      },
      update: {},
    });
  }
  if (item.basePriceMinor !== null)
    await tx.outletMenuItem.updateMany({
      where: {
        menuItemId: item.id,
        currency: property.baseCurrency,
        priceMinor: { not: item.basePriceMinor },
        OR: [
          { priceSource: 'default' },
          ...(item.catalogManaged ? [{ priceSource: 'legacy', priceOverrideMinor: null }] : []),
        ],
      },
      data: { priceMinor: item.basePriceMinor, revision: { increment: 1 } },
    });
}

/** Reserve in the checkout transaction; serializable retries cannot oversell the shared pool. */
export async function reserveOrderStock(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { outletMenuItem: { include: { menuItem: true } } } } },
  });
  if (order.isSynthetic) return;
  for (const line of [...order.items].sort((a, b) =>
    a.outletMenuItem.menuItemId.localeCompare(b.outletMenuItem.menuItemId),
  )) {
    await reserveStockLine(tx, order, line.outletMenuItemId, line.id, line.quantity);
  }
}

export async function reserveStockLine(
  tx: Prisma.TransactionClient,
  order: { id: string; propertyId: string; outletId: string; number: string },
  bindingId: string,
  reservationKey: string,
  quantity: number,
) {
  const [routed] = await tx.$queryRaw<
    { destination: string; binding: string }[]
  >`select s.destination,d.id as binding from (
       select destination from split_sales where order_id=${order.id} and ${reservationKey}=any(line_ids)
       union
       select destination from prep_tickets where order_id=${order.id} and stage<>'cancelled' and lines @> jsonb_build_array(jsonb_build_object('id',${reservationKey}::text))
     ) s join outlet_menu_items b on b.id=${bindingId} left join outlet_menu_items d on d."menuItemId"=b."menuItemId" and d."outletId"=s.destination`;
  if (routed && !routed.binding)
    throw new ConflictException('Check the stock binding at the supplying outlet.');
  if (routed) {
    order = { ...order, outletId: routed.destination };
    bindingId = routed.binding;
  }
  const binding = await tx.outletMenuItem.findFirst({
    where: { id: bindingId, outletId: order.outletId, outlet: { propertyId: order.propertyId } },
    include: { menuItem: true },
  });
  if (!binding || !binding.isAvailable || !canSellProduct(binding.menuItem, order.outletId))
    throw new ConflictException('This product is no longer available in this outlet');
  // Only explicitly activated profiles consume ingredients. Existing estimates remain inert.
  const [recipe] = await tx.$queryRaw<
    {
      payload: {
        consume?: boolean;
        ingredients?: Array<{ item: string; quantity: number; unit: string }>;
      };
    }[]
  >`select payload from store_recipe_for25(${order.propertyId},${binding.menuItemId})`;
  if (recipe?.payload.consume) {
    for (const part of [...(recipe.payload.ingredients ?? [])].sort((a, b) =>
      a.item.localeCompare(b.item),
    )) {
      const ingredient = await tx.menuItem.findFirst({
        where: { propertyId: order.propertyId, id: part.item, stockTracked: true },
        select: {
          stockUnit: true,
          outletMenuItems: {
            where: { outletId: order.outletId },
            select: { stockMode: true, supplyLocation: true },
          },
        },
      });
      if (!ingredient || ingredient.stockUnit !== part.unit)
        throw new ConflictException('Review the recipe stock unit before selling.');
      await hold(
        tx,
        order,
        part.item,
        saleStockLocation(order.outletId, binding, ingredient.outletMenuItems[0]),
        reservationKey + '#ingredient#' + part.item,
        part.quantity * quantity,
      );
    }
  }
  if (!binding.menuItem.stockTracked) return;
  await hold(
    tx,
    order,
    binding.menuItemId,
    saleStockLocation(order.outletId, binding, binding),
    reservationKey,
    quantity,
  );
}

async function hold(
  tx: Prisma.TransactionClient,
  order: { id: string; propertyId: string; number: string },
  menuItemId: string,
  locationKey: string,
  reservationKey: string,
  quantity: number,
) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647)
    throw new ConflictException('Invalid recipe quantity');
  const existing = await tx.stockReservation.findUnique({ where: { orderItemId: reservationKey } });
  if (existing) return;
  const balance = await tx.stockBalance.findUnique({
    where: {
      menuItemId_locationKey: {
        menuItemId: menuItemId,
        locationKey,
      },
    },
  });
  await guardLocation(tx, order.propertyId, locationKey, menuItemId);
  const [expired] = balance
    ? await tx.$queryRaw<
        { units: number }[]
      >`select coalesce(sum(l.remaining),0)::int units from sku_lots l join properties p on p.id=l.property_id where balance_id=${balance.id} and remaining>0 and (expires<(now() at time zone p."timeZone")::date or exists(select from store_isolated h where h.batch=l.id))`
    : [];
  if (!balance || balance.onHand - balance.reserved - (expired?.units ?? 0) < quantity)
    throw new ConflictException({
      error: {
        code: 'INSUFFICIENT_STOCK',
        message: 'A product has insufficient stock. Refresh your cart.',
        details: { menuItemId: menuItemId },
      },
    });
  const changed = await tx.stockBalance.updateMany({
    where: { id: balance.id, revision: balance.revision },
    data: { reserved: { increment: quantity }, revision: { increment: 1 } },
  });
  if (changed.count !== 1) throw new ConflictException('Stock changed; refresh and retry');
  await tx.stockReservation.create({
    data: {
      propertyId: order.propertyId,
      orderId: order.id,
      orderItemId: reservationKey,
      balanceId: balance.id,
      quantity,
    },
  });
  await tx.stockMovement.create({
    data: {
      propertyId: order.propertyId,
      balanceId: balance.id,
      kind: 'reserve',
      quantity: 0,
      reservedDelta: quantity,
      reason: `Order ${order.number}`,
      eventKey: `reserve:${reservationKey}`,
    },
  });
}

/** Use the original reservation's location even if an admin changes the outlet's mode. */
export async function settleOrderStock(
  tx: Prisma.TransactionClient,
  orderId: string,
  mode: 'release' | 'fulfill',
  actorId?: string,
) {
  const reservations = await tx.stockReservation.findMany({
    where: { orderId, status: 'reserved' },
    orderBy: { balanceId: 'asc' },
  });
  for (const reservation of reservations) {
    await settleOne(tx, reservation.orderItemId, mode, actorId);
  }
}

export async function settleStockReservation(
  tx: Prisma.TransactionClient,
  orderItemId: string,
  mode: 'release' | 'fulfill',
  actorId?: string,
  reason?: string,
) {
  const parts = await tx.stockReservation.findMany({
    where: { orderItemId: { startsWith: orderItemId + '#ingredient#' }, status: 'reserved' },
    orderBy: { balanceId: 'asc' },
    select: { orderItemId: true },
  });
  for (const part of parts) await settleOne(tx, part.orderItemId, mode, actorId, reason);
  await settleOne(tx, orderItemId, mode, actorId, reason);
}
async function settleOne(
  tx: Prisma.TransactionClient,
  orderItemId: string,
  mode: 'release' | 'fulfill',
  actorId?: string,
  reason?: string,
) {
  const reservation = await tx.stockReservation.findUnique({ where: { orderItemId } });
  if (!reservation || reservation.status !== 'reserved') return;
  const claimed = await tx.stockReservation.updateMany({
    where: { id: reservation.id, status: 'reserved' },
    data: { status: mode === 'fulfill' ? 'fulfilled' : 'released' },
  });
  if (claimed.count !== 1) return;
  const changed = await tx.stockBalance.updateMany({
    where: {
      id: reservation.balanceId,
      reserved: { gte: reservation.quantity },
      ...(mode === 'fulfill' ? { onHand: { gte: reservation.quantity } } : {}),
    },
    data: {
      reserved: { decrement: reservation.quantity },
      ...(mode === 'fulfill' ? { onHand: { decrement: reservation.quantity } } : {}),
      revision: { increment: 1 },
    },
  });
  if (changed.count !== 1)
    throw new ConflictException('Stock reservation is inconsistent; contact an administrator');
  await tx.stockMovement.create({
    data: {
      propertyId: reservation.propertyId,
      balanceId: reservation.balanceId,
      kind: mode,
      quantity: mode === 'fulfill' ? -reservation.quantity : 0,
      reservedDelta: -reservation.quantity,
      reason:
        reason ?? `${mode === 'fulfill' ? 'Fulfilled' : 'Cancelled'} order ${reservation.orderId}`,
      actorId,
      eventKey: `${mode}:${orderItemId}`,
    },
  });
}

/** Abandoned, unfunded checkouts release stock; an unresolved PSP payment always keeps its hold. */
export async function expireUnpaidStock(
  prisma: import('@prisma/client').PrismaClient,
  holdMinutes = 30,
) {
  const cutoff = new Date(Date.now() - holdMinutes * 60000);
  const candidates = await prisma.stockReservation.findMany({
    where: {
      status: 'reserved',
      createdAt: { lt: cutoff },
      order: {
        status: 'cart_pending',
        placedAt: { lt: cutoff },
        payments: { none: { status: { notIn: ['failed', 'voided'] } } },
      },
    },
    select: { orderId: true },
    distinct: ['orderId'],
    take: 100,
  });
  // Shift stock is debited at card checkout. Release abandoned attempts through
  // the same locked cancellation path as traditional stock reservations.
  const pending = await prisma.$queryRaw<{ orderId: string }[]>`
    select distinct l.order_id as "orderId" from shift_stock_lines l join orders o on o.id=l.order_id
    where o.status='cart_pending' and o."placedAt"<${cutoff} and l.deducted>0
    and not exists(select from payments t where t."orderId"=o.id and t.status not in ('failed','voided'))
    limit 100`;
  candidates.push(...pending);
  let expired = 0;
  for (const candidate of candidates) {
    const changed = await prisma.$transaction(async (tx) => {
      // The payment-intent writer uses this same lock before creating a PSP attempt.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${candidate.orderId}))`;
      const order = await tx.order.findUnique({
        where: { id: candidate.orderId },
        include: { payments: true },
      });
      if (
        !order ||
        order.status !== 'cart_pending' ||
        order.placedAt >= cutoff ||
        order.payments.some((payment) => !['failed', 'voided'].includes(payment.status))
      )
        return false;
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: 'cart_pending', revision: order.revision },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelReason: 'Unpaid stock hold expired',
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1) return false;
      await settleOrderStock(tx, order.id, 'release');
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          fromStatus: 'cart_pending',
          toStatus: 'cancelled',
          actorType: 'system',
          note: 'Unpaid stock hold expired; no unresolved or successful payment',
          revision: order.revision + 1,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: order.propertyId,
          actorType: 'system',
          action: 'catalog.unpaid_hold.expired',
          targetType: 'order',
          targetId: order.id,
          reason: 'Unpaid stock hold expired; no unresolved or successful payment',
        },
      });
      return true;
    });
    if (changed) expired++;
  }
  return expired;
}

export async function guardLocation(
  tx: Prisma.TransactionClient,
  p: string,
  loc: string,
  item: string,
) {
  const [reason] = await tx.$queryRaw<
    { reason: string }[]
  >`select 'Inventory closed until local midnight' reason from store_periods c join properties h on h.id=c.property_id where c.location=${loc} and h.id=${p} and c.day=(now() at time zone h."timeZone")::date
 union all select 'Stock count in progress' from store_sessions where property_id=${p} and location=${loc} and closed_at is null and frozen_until>now()
 union all select 'Product under quarantine' from store_holds h join stock_balances b on b.id=h.balance where h.property_id=${p} and b."menuItemId"=${item} and b."locationKey"=${loc}`;
  if (reason) throw new ConflictException(reason.reason);
}
