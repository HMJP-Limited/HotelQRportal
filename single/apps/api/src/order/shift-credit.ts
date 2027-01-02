import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { myTasks } from '../staff/tasks.js';
import { reloadActor } from '../manager/transaction-policy.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
type Tx = Prisma.TransactionClient;
type Pending = {
  id: string;
  outletId: string;
  number: string;
  current: string | null | undefined;
  version: number;
  totalMinor: number;
  placedAt: Date;
};
type Person = { id: string; name: string; employeeNumber: string | null };
type Change = { staffId: string; reason: string; shiftId?: string; updatedAt?: string };

export async function checkShiftMove(tx: Tx, actor: StaffUserData, p: string, sites: string[]) {
  const user = await reloadActor(tx, actor.id);
  const owners = user.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
  if (owners.length && (await resolveStaffTenantScope(tx, owners)).propertyIds.has(p)) return;
  const grants = (await myTasks(tx, user)).filter(
    (g) => g.propertyId === p && g.tasks.includes('orders.move_shift'),
  );
  if (!sites.every((site) => grants.some((g) => !g.outletId || g.outletId === site)))
    throw new ForbiddenException('Move to Shift permission is required at every selected outlet.');
}

export async function shiftMove(
  tx: Tx,
  actor: StaffUserData,
  p: string,
  rows: Pending[],
  sites: string[],
  staff: Person[],
  change?: Change,
) {
  const ids = rows.map((r) => r.id);
  const target = change?.shiftId;
  if (change && (!target || !change.updatedAt))
    throw new BadRequestException('Choose a shift and review its hours.');
  if (target)
    await tx.$queryRaw`select id from staff_shifts where id=${target} and "propertyId"=${p} for share`;
  const shifts = await tx.staffShift.findMany({
    where: {
      propertyId: p,
      userId: { in: staff.map((s) => s.id) },
      status: { not: 'cancelled' },
      startsAt: { lte: new Date() },
      ...(target ? { id: target } : {}),
      ...(sites.length === 1
        ? { OR: [{ outletId: null }, { outletId: sites[0] }] }
        : { outletId: null }),
    },
    orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
    select: { id: true, userId: true, startsAt: true, endsAt: true, updatedAt: true },
  });
  const { timeZone } = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true },
  });
  const previous = await tx.$queryRaw<
    {
      id: string;
      shiftId: string | null;
      starts: Date | null;
      ends: Date | null;
      explicit: boolean;
    }[]
  >`
 select o.id,s.id "shiftId",s."startsAt" starts,s."endsAt" ends,c.shift_id is not null explicit
 from orders o join unnest(${ids}::text[],${rows.map((r) => r.current!)}::text[]) v(id,staff) on v.id=o.id
 left join order_shift_credit c on c.order_id=o.id
 left join lateral(select * from staff_shifts sh where sh."propertyId"=${p} and sh."userId"=v.staff and sh.status<>'cancelled'
 and (sh."outletId" is null or sh."outletId"=o."outletId")
 and (case when c.shift_id is null then sh."startsAt"<=o."placedAt" and sh."endsAt">o."placedAt" else sh.id=c.shift_id end)
 order by sh."startsAt" desc,sh.id limit 1)s on true where o."propertyId"=${p}`;
  if (!change)
    return {
      staff: staff.filter((person) => shifts.some((s) => s.userId === person.id)),
      shifts,
      timeZone,
      previous,
    };
  const dest = shifts.find((s) => s.userId === change.staffId);
  const person = staff.find((u) => u.id === change.staffId);
  if (
    !person ||
    !dest ||
    dest.endsAt <= dest.startsAt ||
    dest.updatedAt.toISOString() !== change.updatedAt
  )
    throw new ConflictException(
      'Shift unavailable or changed. Refresh and review the staff and shift.',
    );
  const moves = rows.filter(
    (r) => !previous.some((x) => x.id === r.id && x.explicit && x.shiftId === dest.id),
  );
  const moving = moves.map((r) => r.id);
  const batchId = randomUUID();
  if (!moving.length) return { count: 0, unchanged: rows.length, staffName: person.name, batchId };
  const stock = () =>
    tx.$queryRaw<
      {
        order_id: string;
        line_id: string;
        shift_id: string | null;
        staff_id: string | null;
        outlet_id: string;
        item_id: string;
        requested: number;
        deducted: number;
        covered: boolean;
      }[]
    >`select order_id,line_id,shift_id,staff_id,outlet_id,item_id,requested,deducted,covered from shift_stock_lines where order_id=any(${moving}::text[]) order by line_id`;
  const before = await stock();
  if (before.some((line) => !sites.includes(line.outlet_id)))
    throw new ConflictException(
      'Review routed stock at the selling outlet before moving this order.',
    );
  await tx.$executeRaw`with changed as (insert into order_attributions ("orderId","propertyId","staffId",version)
 select id,${p},${person.id},1 from unnest(${moving}::text[]) id
 on conflict ("orderId") do update set "staffId"=excluded."staffId",version=order_attributions.version+1 returning "orderId",version)
 insert into order_shift_moves(order_id,shift_id,version) select "orderId",${dest.id},version from changed
 on conflict(order_id) do update set shift_id=excluded.shift_id,version=excluded.version`;
  // Run the same delta-only trigger as sales and voids before taking the audit snapshot.
  await tx.$executeRawUnsafe('SET CONSTRAINTS shift_attribution IMMEDIATE');
  const after = await stock();
  if (after.some((line) => line.shift_id !== dest.id || line.staff_id !== person.id))
    throw new ConflictException('Stock routing conflicts with the selected shift.');
  const format = (a: Date | null, b: Date | null) =>
    a && b
      ? [a, b]
          .map((d) =>
            d.toLocaleString('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' }),
          )
          .join(' – ')
      : 'Unassigned';
  await tx.auditLog.createMany({
    data: moves.map((r) => {
      const prev = previous.find((x) => x.id === r.id)!;
      return {
        propertyId: p,
        actorId: actor.id,
        actorType: 'staff',
        action: 'order.shift_moved',
        targetType: 'order',
        targetId: r.id,
        reason: change.reason,
        before: {
          outletId: r.outletId,
          staffId: r.current!,
          shiftId: prev.shiftId,
          shift: format(prev.starts, prev.ends),
          explicit: prev.explicit,
          version: r.version,
          stock: before.filter((x) => x.order_id === r.id),
        },
        after: {
          batchId,
          number: r.number,
          outletId: r.outletId,
          placedAt: r.placedAt.toISOString(),
          totalMinor: r.totalMinor,
          staffId: person.id,
          shiftId: dest.id,
          shift: format(dest.startsAt, dest.endsAt),
          timeZone,
          version: r.version + 1,
          stock: after.filter((x) => x.order_id === r.id),
        },
      };
    }),
  });
  await tx.$executeRaw`update shift_report set detail=jsonb_set(detail-'completion','{correction}',to_jsonb(${batchId}::text)) where property_id=${p} and (shift_id=any(${[dest.id, ...previous.flatMap((s) => (s.shiftId ? [s.shiftId] : []))]}::text[]) or (staff_id=any(${moves.map((r) => r.current!)}::text[]) and exists(select from orders o where o.id=any(${moving}::text[]) and o."placedAt">=starts and o."placedAt"<ends)))`;
  return {
    count: moves.length,
    unchanged: rows.length - moves.length,
    staffName: person.name,
    batchId,
  };
}

// Keep the original order clock for receipts and replace only its membership in sales windows.
export async function creditWindow(
  tx: Tx,
  p: string,
  start: Date,
  end: Date,
  shiftId?: string,
): Promise<Prisma.OrderWhereInput> {
  const moved = await tx.$queryRaw<
    { order_id: string; inside: boolean }[]
  >`select order_id,case when ${shiftId ?? null}::text is null then effective>=${start} and effective<${end} else shift_id=${shiftId ?? null} end inside from order_shift_credit c join orders o on o.id=c.order_id where property_id=${p}
  and ((o."placedAt">=${start} and o."placedAt"<${end}) or
  (effective>=${start} and effective<${end}) or shift_id=${shiftId ?? null})
  union all
  select r.order_id,r.created>=${start} and r.created<${end}
  from active_owner_orders r join active_orders o on o.id=r.order_id and o."propertyId"=r.property_id
  where r.property_id=${p} and r.snapshot ? 'draft' and r.created<>o."placedAt"
  and ((o."placedAt">=${start} and o."placedAt"<${end}) or (r.created>=${start} and r.created<${end}))
  and not exists(select from order_shift_credit c where c.order_id=o.id)`;
  const placedAt = { gte: start, lt: end };
  if (!moved.length) return { placedAt };
  return {
    OR: [
      { placedAt, id: { notIn: moved.map((r) => r.order_id) } },
      { id: { in: moved.filter((r) => r.inside).map((r) => r.order_id) } },
    ],
  };
}
