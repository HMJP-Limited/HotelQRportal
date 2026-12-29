import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { productCatalogueGroup, type StaffTask } from '@hotelqr/contracts';
import { z } from 'zod';
import type { StaffUserData as User } from '../common/decorators/request.decorators.js';
import { reportingRoles } from '../manager/oversight-access.js';
import { guardLocation } from './catalog-inventory.js';
import { requireDirectAllowed } from './stores.js';

import { menuSection } from '../menu/menu-section.js';
import { splitRoutes } from '../manager/pos-operations.js';

const menuScope = z.enum(['all', 'drinks', 'food']);
type MenuScope = z.infer<typeof menuScope>;
const id = z.string().uuid(),
  qty = z.number().int().min(0).max(1000000000);
const item = z.strictObject({ id, quantity: qty, revision: qty });
export const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('destroy'),
    shift: id,
    line: item,
    request: id,
    reason: z.string().trim().min(5).max(300),
    deduct: z.boolean(),
    routingRevision: qty,
  }),
  z.strictObject({
    action: z.literal('configure'),
    enabled: z.boolean(),
    revision: qty,
    menuScope: menuScope.optional(),
  }),
  z.strictObject({
    action: z.literal('count'),
    routingRevision: qty.optional(),
    siteRevision: qty.optional(),
    phase: z.enum(['opening', 'closing']),
    shift: id,
    lines: z.array(item).min(1).max(2000),
    note: z.string().trim().max(400),
  }),
  z.strictObject({
    action: z.literal('adjust'),
    routingRevision: qty.optional(),
    siteRevision: qty.optional(),
    mode: z.enum(['add', 'reduce', 'set']),
    line: item,
    request: id,
    reason: z.string().trim().min(4).max(300),
  }),
]);
type Tx = Prisma.TransactionClient;
async function scope(db: Tx, p: string, u: User, overview = false) {
  if (
    (
      await db.$queryRaw<
        { blocked: boolean }[]
      >`select exists(select from store_delegations where property_id=${p} and staff=${u.id} and duty='Counter') blocked`
    )[0]?.blocked
  )
    throw new ForbiddenException();
  if (
    u.lockedStation ||
    (u.roles.some((r) => r.role === 'director') &&
      !u.roles.some(
        (r) => r.propertyId === p && r.role === 'group_admin' && !r.outletId && u.mfaAt,
      )) ||
    !u.roles.some((r) => r.propertyId === p)
  )
    throw new ForbiddenException();
  const { roles, config } = await reportingRoles(db, u, p);
  const outlets = await db.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: { id: true, nameI18n: true },
  });
  const routes = await splitRoutes(db, p);
  const settings = await db.$queryRaw<
    { outlet_id: string; enabled: boolean; revision: number; menu_scope: MenuScope }[]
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
    const rule = routes.rules.find((r) => r.source === o.id);
    const location = (section: 'drinks' | 'food') => {
      const target = rule?.[section] ?? o.id;
      const site = outlets.find((s) => s.id === target);
      const receiving = settings.find((s) => s.outlet_id === target);
      return {
        id: target,
        name: (site?.nameI18n as Record<string, string> | undefined)?.en ?? 'Unavailable outlet',
        enabled:
          !!site &&
          !!receiving?.enabled &&
          (receiving.menu_scope === 'all' || receiving.menu_scope === section),
        sources: routes.rules
          .filter((r) => r.source !== o.id && r[section] === o.id)
          .map(
            (r) =>
              (
                outlets.find((s) => s.id === r.source)?.nameI18n as
                  Record<string, string> | undefined
              )?.en,
          )
          .filter(Boolean),
      };
    };
    const review = adjust || has('manager', 'supervisor', 'stock_keeper') || task('stock.view');
    if (!overview && !configure && (!enabled || (!count && !review))) return [];
    return [
      {
        assigned:
          has(
            'group_admin',
            'property_admin',
            'accountant',
            'manager',
            'cashier',
            'stock_keeper',
          ) ||
          task('stock.view') ||
          task('stock.manage') ||
          task('stock.count') ||
          task('stock.adjust'),
        id: o.id,
        name: (o.nameI18n as Record<string, string>).en || o.id,
        configure,
        adjust,
        count,
        review,
        enabled,
        revision: setting?.revision ?? 0,
        menuScope: setting?.menu_scope ?? ('all' as MenuScope),
        routes: { revision: routes.revision, food: location('food'), drinks: location('drinks') },
      },
    ];
  });
}
async function state(tx: Tx, p: string, site: Awaited<ReturnType<typeof scope>>[number], u: User) {
  const o = site.id;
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
            category: { select: { code: true } },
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
      const section = menuSection(i);
      if ((site.menuScope !== 'all' && section !== site.menuScope) || site.routes[section].id !== o)
        return [];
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
          initialized: !!b,
          tracked: i.stockTracked,
          active: !!b || (local && (i.stockTracked || site.menuScope !== 'all')),
          section,
          onHand: b?.onHand ?? 0,
          reserved: b?.reserved ?? 0,
          revision: b?.revision ?? 0,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { items, shifts };
}
// Only include staff assigned to the supplying outlet or the whole property.
async function onDuty(db: Tx, p: string, o: string, u: User) {
  const permitted = await scope(db, p, u);
  const sites = permitted.filter(
    (s) => s.adjust && (s.id === o || s.routes.drinks.id === o || s.routes.food.id === o),
  );
  const ids = sites.map((s) => s.id);
  const now = new Date();
  const shifts = await db.staffShift.findMany({
    where: {
      propertyId: p,
      status: { not: 'cancelled' },
      startsAt: { lte: now },
      endsAt: { gt: now },
      OR: [{ outletId: null }, { outletId: { in: ids } }],
      user: {
        status: 'active',
        isTestAccount: false,
        roleAssignments: {
          none: { role: 'group_admin' },
          some: { propertyId: p, OR: [{ outletId: null }, { outletId: { in: ids } }] },
        },
      },
    },
    select: {
      id: true,
      userId: true,
      outletId: true,
      startsAt: true,
      endsAt: true,
      user: {
        select: {
          name: true,
          roleAssignments: { where: { propertyId: p }, select: { outletId: true } },
        },
      },
    },
    orderBy: { startsAt: 'desc' },
  });
  return shifts.flatMap((s) => {
    const assigned = sites.filter(
      (site) =>
        (!s.outletId || site.id === s.outletId) &&
        s.user.roleAssignments.some((a) => !a.outletId || a.outletId === site.id),
    );
    const sections = (['drinks', 'food'] as const).filter((k) =>
      assigned.some((site) => site.routes[k].id === o),
    );
    if (!sections.length) return [];
    return [
      {
        id: s.id,
        staff: s.userId,
        name: s.user.name,
        from: s.startsAt,
        to: s.endsAt,
        sections,
        location: s.outletId ? assigned[0]?.name : 'All assigned outlets',
      },
    ];
  });
}

// Cross-outlet visibility is limited to quantities. Never reuse this list for writes.
export async function stockOverview(db: Tx, p: string, u: User) {
  const permitted = await scope(db, p, u, true);
  const across = u.roles.some(
    (r) =>
      r.propertyId === p &&
      ['cashier', 'group_admin', 'property_admin', 'accountant', 'manager'].includes(r.role),
  );
  const sites = permitted.filter((s) => across || s.assigned);
  if (!sites.some((s) => s.assigned)) throw new ForbiddenException();
  const balances = await db.stockBalance.findMany({
    where: {
      propertyId: p,
      locationKey: { in: sites.map((s) => s.id) },
      menuItem: { propertyId: p },
    },
    select: {
      locationKey: true,
      onHand: true,
      reserved: true,
      menuItem: { select: { sku: true, baseNameI18n: true, stockUnit: true } },
    },
  });
  const bindings = await db.outletMenuItem.findMany({
    where: {
      outletId: { in: sites.map((s) => s.id) },
      menuItem: { propertyId: p },
      supplyLocation: { not: null },
    },
    select: { outletId: true, supplyLocation: true },
  });
  return sites.map((s) => ({
    id: s.id,
    name: s.name,
    assigned: s.assigned,
    suppliers: sites
      .filter(
        (t) =>
          t.id !== s.id &&
          ([s.routes.food.id, s.routes.drinks.id].includes(t.id) ||
            bindings.some((b) => b.outletId === s.id && b.supplyLocation === t.id)),
      )
      .map((t) => t.id),
    items: balances
      .filter((b) => b.locationKey === s.id)
      .map((b) => ({
        sku: b.menuItem.sku,
        name: (b.menuItem.baseNameI18n as Record<string, string>).en || b.menuItem.sku,
        unit: b.menuItem.stockUnit,
        onHand: b.onHand,
        reserved: b.reserved,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}
export async function dutyRead(db: PrismaClient, p: string, u: User, outlet?: string) {
  const outlets = await scope(db, p, u);
  if (!outlet) return { outlets };
  const site = outlets.find((x) => x.id === outlet);
  if (!site) throw new ForbiddenException();
  const { items, shifts } =
    site.enabled || site.adjust ? await state(db, p, site, u) : { items: [], shifts: [] };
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
    onDuty: site.adjust ? await onDuty(db, p, outlet, u) : [],
    losses:
      await db.$queryRaw`select l.id, l.recorded_at as at, s.name as staff, u.name as actor, l.name,l.sku,l.unit,l.quantity,l.reason,l.movement_id is not null as deducted
      from duty_stock_losses l join users s on s.id=l.staff_id join users u on u.id=l.recorded_by
      where l.property_id=${p} and l.outlet_id=${outlet} and (${site.review} or l.staff_id=${u.id}) order by l.recorded_at desc limit 100`,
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
      await tx.$queryRaw`select revision from pos_options where property_id=${p} and area='routing' for share`;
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
        const nextScope = b.menuScope ?? site.menuScope;
        await tx.$executeRaw`insert into outlet_stock_controls(property_id,outlet_id,enabled,menu_scope) values(${p},${o},${b.enabled},${nextScope})
      on conflict(outlet_id) do update set menu_scope=excluded.menu_scope,enabled=excluded.enabled,revision=outlet_stock_controls.revision+1`;
        await audit({
          enabled: b.enabled,
          previous: site.enabled,
          menuScope: nextScope,
          previousMenuScope: site.menuScope,
          routingRevision: site.routes.revision,
        });
        return { ok: true };
      }
      if (
        b.action !== 'destroy' &&
        ((b.routingRevision !== undefined && b.routingRevision !== site.routes.revision) ||
          (b.siteRevision !== undefined && b.siteRevision !== site.revision))
      )
        throw new ConflictException('Stock scope or split routing changed. Refresh this outlet.');
      if (!site.enabled && b.action !== 'destroy') throw new ForbiddenException();
      if (b.action === 'count' ? !site.count : !site.adjust) throw new ForbiddenException();
      await tx.$queryRaw`select id from stock_balances where "propertyId"=${p} and "locationKey"=${o} order by id for update`;
      const { items, shifts } = await state(tx, p, site, u);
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
            section: i.section,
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
      values(${p},${o},${shift.id},${u.id},${b.phase},${JSON.stringify({ lines, menuScope: site.menuScope, routingRevision: site.routes.revision, note: b.note, from: shift.startsAt, to: shift.endsAt })}::jsonb) on conflict do nothing`;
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
      let subject: Awaited<ReturnType<typeof onDuty>>[number] | undefined;
      if (b.action === 'destroy') {
        if (
          b.line.quantity <= 0 ||
          b.routingRevision !== site.routes.revision ||
          b.deduct !== i.initialized
        )
          throw new ConflictException(
            'Refresh and review the quantity, supplier and stock balance.',
          );
        await tx.$queryRaw`select id from staff_shifts where id=${b.shift} and "propertyId"=${p} for share`;
        subject = (await onDuty(tx, p, o, u)).find(
          (s) => s.id === b.shift && s.sections.includes(i.section),
        );
        if (!subject)
          throw new ForbiddenException(
            'Choose staff on duty at an outlet supplied by this location.',
          );
        if (i.tracked && !i.initialized)
          throw new ConflictException('Confirm the opening balance first.');
      }
      const saveLoss = async (movement?: string) => {
        if (b.action !== 'destroy' || !subject) throw new ForbiddenException();
        const result =
          await tx.$executeRaw`insert into duty_stock_losses(id,property_id,outlet_id,shift_id,staff_id,recorded_by,item_id,sku,name,unit,quantity,reason,movement_id)
         values(${b.request},${p},${o},${subject.id},${subject.staff},${u.id},${i.id},${i.sku},${i.name},${i.unit},${b.line.quantity},${b.reason},${movement ?? null}) on conflict do nothing`;
        if (!result) throw new ConflictException('Incident already recorded.');
        await audit({
          request: b.request,
          staff: subject.staff,
          shift: subject.id,
          item: i.id,
          sku: i.sku,
          quantity: b.line.quantity,
          reason: b.reason,
          movement: movement ?? null,
          routingRevision: b.routingRevision,
        });
        return { ok: true };
      };
      if (b.action === 'destroy' && !i.initialized) return saveLoss();
      if (!site.enabled)
        throw new ConflictException(
          'Stock already exists. Enable counting or use Stores to post waste.',
        );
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
      const mode = b.action === 'destroy' ? 'reduce' : b.mode;
      const delta =
        mode === 'set'
          ? b.line.quantity - i.onHand
          : mode === 'add'
            ? b.line.quantity
            : -b.line.quantity;
      const next = i.onHand + delta;
      if ((i.initialized && !delta) || next < i.reserved || next > 1000000000)
        throw new BadRequestException('Check the quantity and reserved stock.');
      const change = await tx.stockBalance.updateMany({
        where: { id: bal.id, propertyId: p, revision: i.revision },
        data: { onHand: next, revision: { increment: 1 } },
      });
      if (!change.count) throw new ConflictException('Refresh before changing stock.');
      const movement = await tx.stockMovement.create({
        data: {
          propertyId: p,
          balanceId: bal.id,
          actorId: u.id,
          reason: b.reason,
          quantity: delta,
          kind: b.action === 'destroy' ? 'waste' : 'adjustment',
          eventKey: key,
        },
      });
      if (b.action === 'destroy') return saveLoss(movement.id);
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
