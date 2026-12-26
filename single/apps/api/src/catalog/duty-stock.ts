import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { productCatalogueGroup, type StaffTask } from '@hotelqr/contracts';
import { z } from 'zod';
import type { StaffUserData as User } from '../common/decorators/request.decorators.js';
import { reportingRoles } from '../manager/oversight-access.js';
import { guardLocation } from './catalog-inventory.js';
import { requireDirectAllowed } from './stores.js';

const id = z.string().uuid(),
  qty = z.number().int().min(0).max(1000000000);
const item = z.strictObject({ id, quantity: qty, revision: qty });
export const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('configure'), enabled: z.boolean(), revision: qty }),
  z.strictObject({
    action: z.literal('count'),
    phase: z.enum(['opening', 'closing']),
    shift: id,
    lines: z.array(item).min(1).max(2000),
    note: z.string().trim().max(400),
  }),
  z.strictObject({
    action: z.literal('adjust'),
    mode: z.enum(['add', 'reduce', 'set']),
    line: item,
    request: id,
    reason: z.string().trim().min(4).max(300),
  }),
]);
type Tx = Prisma.TransactionClient;
async function scope(db: Tx, p: string, u: User) {
  if (
    u.lockedStation ||
    u.roles.some((r) => r.role === 'director') ||
    !u.roles.some((r) => r.propertyId === p)
  )
    throw new ForbiddenException();
  const { roles, config } = await reportingRoles(db, u, p);
  const outlets = await db.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: { id: true, nameI18n: true },
  });
  const settings = await db.$queryRaw<
    { outlet_id: string; enabled: boolean; revision: number }[]
  >`select * from outlet_stock_controls where property_id=${p}`;
  return outlets.flatMap((o) => {
    const has = (...names: string[]) =>
      roles.some((r) => (!r.outletId || r.outletId === o.id) && names.includes(r.role));
    const task = (key: StaffTask) =>
      u.grants?.some(
        (g) => g.propertyId === p && (!g.outletId || g.outletId === o.id) && g.tasks.includes(key),
      ) ?? false;
    const configure =
      has('group_admin', 'property_admin', 'accountant') ||
      (has('manager') && config.profile !== 'supervisor');
    const adjust = configure || task('stock.adjust') || task('stock.manage');
    const count = has('cashier', 'stock_keeper') || task('stock.count') || adjust;
    const setting = settings.find((s) => s.outlet_id === o.id);
    const enabled = !!setting?.enabled;
    const review = adjust || has('manager', 'supervisor', 'stock_keeper') || task('stock.view');
    if (!configure && (!enabled || (!count && !review))) return [];
    return [
      {
        id: o.id,
        name: (o.nameI18n as Record<string, string>).en || o.id,
        configure,
        adjust,
        count,
        review,
        enabled,
        revision: setting?.revision ?? 0,
      },
    ];
  });
}
async function state(tx: Tx, p: string, o: string, u: User) {
  const [bindings, stock, shifts] = await Promise.all([
    tx.outletMenuItem.findMany({
      where: { outletId: o, menuItem: { propertyId: p } },
      select: {
        stockMode: true,
        supplyLocation: true,
        menuItem: {
          select: {
            id: true,
            stockUnit: true,
            sku: true,
            stockTracked: true,
            isActive: true,
            baseNameI18n: true,
            sourceData: true,
          },
        },
      },
    }),
    tx.stockBalance.findMany({ where: { locationKey: o, propertyId: p } }),
    tx.staffShift.findMany({
      where: {
        userId: u.id,
        propertyId: p,
        status: { not: 'cancelled' },
        OR: [{ outletId: null }, { outletId: o }],
        startsAt: { lte: new Date() },
        endsAt: { gt: new Date(Date.now() - 3600000) },
      },
      orderBy: { startsAt: 'desc' },
      select: { id: true, startsAt: true, endsAt: true },
    }),
  ]);
  const byId = new Map(stock.map((b) => [b.menuItemId, b]));
  const items = bindings
    .flatMap(({ menuItem: i, stockMode, supplyLocation }) => {
      const b = byId.get(i.id);
      if (productCatalogueGroup(i) === 'services' || (!i.isActive && !b)) return [];
      const local = supplyLocation
        ? supplyLocation === o
        : !i.stockTracked || stockMode === 'outlet';
      return [
        {
          id: i.id,
          name: (i.baseNameI18n as Record<string, string>).en || i.sku,
          sku: i.sku,
          unit: i.stockUnit,
          local,
          active: !!b || (local && i.stockTracked),
          onHand: b?.onHand ?? 0,
          reserved: b?.reserved ?? 0,
          revision: b?.revision ?? 0,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { items, shifts };
}
export async function dutyRead(db: PrismaClient, p: string, u: User, outlet?: string) {
  const outlets = await scope(db, p, u);
  if (!outlet) return { outlets };
  const site = outlets.find((x) => x.id === outlet);
  if (!site) throw new ForbiddenException();
  const { items, shifts } = site.enabled
    ? await state(db, p, outlet, u)
    : { items: [], shifts: [] };
  const counts =
    await db.$queryRaw`select c.shift_id as shift,c.phase,c.recorded_at as at,c.details,u.name as staff,c.staff_id=${u.id} as own
 from duty_stock_counts c join users u on u.id=c.staff_id where c.property_id=${p} and c.outlet_id=${outlet}
 and (${site.review} or c.staff_id=${u.id}) order by c.recorded_at desc limit 100`;
  const movements = site.review
    ? await db.stockMovement.findMany({
        where: {
          propertyId: p,
          balance: { locationKey: outlet },
          eventKey: { startsWith: 'duty:' },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          quantity: true,
          reason: true,
          createdAt: true,
          actorId: true,
          balance: { select: { menuItem: { select: { sku: true } } } },
        },
      })
    : [];
  const staff = await db.user.findMany({
    where: { id: { in: movements.flatMap((m) => (m.actorId ? [m.actorId] : [])) } },
    select: { id: true, name: true },
  });
  return {
    outlets,
    site,
    items: items.filter((i) => site.adjust || i.active),
    shifts,
    counts,
    movements: movements.map((m) => ({ ...m, actor: staff.find((s) => s.id === m.actorId)?.name })),
  };
}
export async function dutyWrite(
  db: PrismaClient,
  p: string,
  o: string,
  u: User,
  b: z.infer<typeof command>,
) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`select id from outlets where id=${o} and "propertyId"=${p} for update`;
      const site = (await scope(tx, p, u)).find((x) => x.id === o);
      if (!site) throw new ForbiddenException();
      const audit = (after: Prisma.InputJsonObject) =>
        tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: u.id,
            propertyId: p,
            action: 'duty-stock.' + b.action,
            targetId: o,
            targetType: 'outlet',
            after,
          },
        });
      if (b.action === 'configure') {
        if (!site.configure) throw new ForbiddenException();
        if (site.revision !== b.revision)
          throw new ConflictException('Outlet changed. Refresh first.');
        await tx.$executeRaw`insert into outlet_stock_controls(property_id,outlet_id,enabled) values(${p},${o},${b.enabled})
      on conflict(outlet_id) do update set enabled=excluded.enabled,revision=outlet_stock_controls.revision+1`;
        await audit({ enabled: b.enabled, previous: site.enabled });
        return { ok: true };
      }
      if (!site.enabled) throw new ForbiddenException();
      if (b.action === 'count' ? !site.count : !site.adjust) throw new ForbiddenException();
      await tx.$queryRaw`select id from stock_balances where "propertyId"=${p} and "locationKey"=${o} order by id for update`;
      const { items, shifts } = await state(tx, p, o, u);
      const check = (line: z.infer<typeof item>) => {
        const i = items.find((v) => v.id === line.id && v.local);
        if (!i || i.revision !== line.revision)
          throw new ConflictException('Stock changed. Refresh and check the quantities.');
        return i;
      };
      if (b.action === 'count') {
        const shift = shifts.find((s) => s.id === b.shift);
        if (!shift || (b.phase === 'opening' && shift.endsAt <= new Date()))
          throw new ForbiddenException('Choose your active shift.');
        const active = items.filter((i) => i.local && i.active);
        if (
          b.lines.length !== active.length ||
          new Set(b.lines.map((l) => l.id)).size !== active.length
        )
          throw new BadRequestException('Count each outlet item once.');
        const lines = b.lines.map((line) => {
          const i = check(line);
          if (!i.active) throw new BadRequestException('Select a stocked item.');
          return {
            ...line,
            sku: i.sku,
            name: i.name,
            unit: i.unit,
            expected: i.onHand,
            variance: line.quantity - i.onHand,
          };
        });
        const [closed] = await tx.$queryRaw<
          unknown[]
        >`select 1 from duty_stock_counts where outlet_id=${o} and shift_id=${shift.id} and phase='closing'`;
        if (closed) throw new ConflictException('This shift already has a closing count.');
        const inserted =
          await tx.$executeRaw`insert into duty_stock_counts(property_id,outlet_id,shift_id,staff_id,phase,details)
      values(${p},${o},${shift.id},${u.id},${b.phase},${JSON.stringify({ lines, note: b.note, from: shift.startsAt, to: shift.endsAt })}::jsonb) on conflict do nothing`;
        if (!inserted) throw new ConflictException('This count was already submitted.');
        await audit({
          phase: b.phase,
          shift: shift.id,
          items: lines.length,
          variances: lines.filter((l) => l.variance).length,
        });
        return { ok: true };
      }
      const key = 'duty:' + p + ':' + b.request;
      const previous = await tx.stockMovement.findUnique({ where: { eventKey: key } });
      if (previous)
        throw new ConflictException('This change was already recorded. Refresh to review it.');
      const i = check(b.line);
      await requireDirectAllowed(tx, p);
      await guardLocation(tx, p, o, i.id);
      const bal = await tx.stockBalance.upsert({
        where: { menuItemId_locationKey: { menuItemId: i.id, locationKey: o } },
        create: { propertyId: p, menuItemId: i.id, locationKey: o },
        update: {},
      });
      const [lot] = await tx.$queryRaw<
        unknown[]
      >`select 1 from sku_lots where balance_id=${bal.id} limit 1`;
      if (lot) throw new ConflictException('Use the store documents for lot-controlled stock.');
      const delta =
        b.mode === 'set'
          ? b.line.quantity - i.onHand
          : b.mode === 'add'
            ? b.line.quantity
            : -b.line.quantity;
      const next = i.onHand + delta;
      if ((i.active && !delta) || next < i.reserved || next > 1000000000)
        throw new BadRequestException('Check the quantity and reserved stock.');
      const change = await tx.stockBalance.updateMany({
        where: { id: bal.id, propertyId: p, revision: i.revision },
        data: { onHand: next, revision: { increment: 1 } },
      });
      if (!change.count) throw new ConflictException('Refresh before changing stock.');
      await tx.stockMovement.create({
        data: {
          propertyId: p,
          balanceId: bal.id,
          actorId: u.id,
          reason: b.reason,
          quantity: delta,
          kind: 'adjustment',
          eventKey: key,
        },
      });
      await audit({
        item: i.id,
        sku: i.sku,
        previous: i.onHand,
        next,
        reason: b.reason,
        mode: b.mode,
      });
      return { ok: true };
    },
    { timeout: 20000 },
  );
}
