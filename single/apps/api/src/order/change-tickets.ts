import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { differences } from './revision-log.js';
import { notifyMobile } from '../realtime/mobile-push.js';
import { letterhead, sheet, type SheetRow } from '../printer/sheet.js';
import { copies, profile, profiles } from '../printer/profiles.js';

type Delta = ReturnType<typeof differences>;
type Job = {
  id: string;
  orderId: string;
  station: string;
  revision: number;
  number: string;
  status: string;
  delta: Delta;
  createdAt: Date;
  delivery: string;
  ackAt: Date | null;
  reminders: number;
};
export const changeRoles = [
  'group_admin',
  'property_admin',
  'manager',
  'kitchen',
  'bar',
  'waiter',
  'runner',
  'cashier',
  'front_desk',
] as const;
export function permission(user: StaffUserData, propertyId: string, outlet: string) {
  const roles = user.roles
    .filter((r) => r.propertyId === propertyId && (!r.outletId || r.outletId === outlet))
    .map((r) => r.role);
  const lead =
    !user.lockedStation &&
    roles.some((r) => ['manager', 'group_admin', 'property_admin'].includes(r));
  const kitchen = lead || roles.includes('kitchen'),
    bar = lead || roles.includes('bar');
  const operator =
    !user.lockedStation &&
    roles.some((r) => ['waiter', 'runner', 'cashier', 'front_desk'].includes(r));
  if (!kitchen && !bar && !operator) throw new ForbiddenException();
  return {
    lead,
    operator,
    kitchen,
    bar,
    can: (s: string) =>
      (!user.lockedStation || user.lockedStation === s) && (s === 'bar' ? bar : kitchen),
  };
}
async function scope(db: PrismaClient, user: StaffUserData, outlet: string) {
  const o = await db.outlet.findFirst({
    where: { id: outlet, status: 'active' },
    select: { propertyId: true },
  });
  if (!o) throw new NotFoundException();
  return { ...permission(user, o.propertyId, outlet), propertyId: o.propertyId };
}
export async function enqueueChanges(
  tx: Prisma.TransactionClient,
  outlet: string,
  order: string,
  revision: number,
  audit: string,
  before: unknown,
  after: unknown,
) {
  const delta = differences(
    before as Parameters<typeof differences>[0],
    after as Parameters<typeof differences>[1],
  );
  for (const station of new Set(delta.map((x) => x.station))) {
    const lines = JSON.stringify(delta.filter((x) => x.station === station));
    await tx.$executeRaw`INSERT INTO change_tickets(id,outlet,"orderId",revision,audit,station,delta,"remindAt")
 VALUES(${randomUUID()},${outlet},${order},${revision},${audit},${station},${lines}::jsonb,
 now()+coalesce((SELECT make_interval(mins=>(a.after->>'minutes')::int) FROM audit_logs a WHERE a.action='changes.interval' AND a."targetId"=${outlet} ORDER BY a."createdAt" DESC LIMIT 1),interval '5 min'))
 ON CONFLICT DO NOTHING`;
  }
}
export async function changeQueue(
  db: PrismaClient,
  user: StaffUserData,
  outlet: string,
  order?: string,
) {
  const p = await scope(db, user, outlet);
  const station = user.lockedStation || '';
  const rows = await db.$queryRaw<
    Job[]
  >`SELECT j.id,j."orderId",j.station,j.revision,j."createdAt",j.delivery,j."ackAt",j.reminders,o.number,o.status,
 CASE WHEN o.status IN ('cancelled','expired','voided') THEN '[]'::jsonb ELSE j.delta END delta
 FROM change_tickets j JOIN active_orders o ON o.id=j."orderId" LEFT JOIN order_attributions oa ON oa."orderId"=o.id
 WHERE j.outlet=${outlet} AND o."outletId"=${outlet} AND o."propertyId"=${p.propertyId}
 AND (${station}='' OR j.station=${station})
 AND ((${p.kitchen} AND j.station!='bar') OR (${p.bar} AND j.station='bar') OR (${p.operator} AND (oa."staffId"=${user.id} OR (oa."orderId" IS NULL AND (o."createdByStaff"=${user.id} OR EXISTS (SELECT 1 FROM order_events e WHERE e."orderId"=o.id AND e."actorType"='staff' AND e.revision=1 AND e."actorId"=${user.id}))))))
 AND (${order ?? ''}='' OR j."orderId"=${order ?? ''})
 AND (j."createdAt">now()-interval '24 hours' OR ${order ?? ''}!='' OR (j."ackAt" IS NULL AND o.status IN ('placed','accepted','preparing','ready')))
 ORDER BY (j."ackAt" IS NULL) DESC,j."createdAt" DESC LIMIT 250`;
  const selected = order
    ? await db.order.findFirst({
        where: {
          id: order,
          outletId: outlet,
          propertyId: p.propertyId,
          isSynthetic: false,
          ...(!p.lead && !rows.length
            ? {
                OR: [
                  ...(p.operator
                    ? [
                        { attribution: { is: { staffId: user.id } } },
                        { attribution: null, createdByStaff: user.id },
                        {
                          attribution: null,
                          events: { some: { actorId: user.id, actorType: 'staff', revision: 1 } },
                        },
                      ]
                    : []),
                  ...(p.kitchen || p.bar
                    ? [
                        {
                          items: {
                            some: {
                              outletMenuItem: {
                                kitchenStation:
                                  station ||
                                  (p.kitchen && p.bar ? undefined : p.bar ? 'bar' : { not: 'bar' }),
                              },
                            },
                          },
                        },
                      ]
                    : []),
                ],
              }
            : {}),
        },
        select: { number: true, status: true, revision: true },
      })
    : null;
  const config = await db.auditLog.findFirst({
    where: { action: 'changes.interval', targetId: outlet, propertyId: p.propertyId },
    orderBy: { createdAt: 'desc' },
    select: { after: true },
  });
  const timeline =
    order && selected && p.lead
      ? await db.$queryRaw<{ at: Date; actor: string; event: string }[]>`
 SELECT e.at,coalesce(u.name,e.source) actor,e.event FROM (
 SELECT "createdAt" AS at,"actorId","actorType" AS source,"toStatus" AS event FROM order_events WHERE "orderId"=${order}
 UNION ALL SELECT "createdAt","actorId","actorType",action FROM audit_logs WHERE "propertyId"=${p.propertyId} AND ("targetId"=${order} OR ("targetId"=${selected.number} AND action LIKE 'document.%' AND after->>'outletId'=${outlet})) AND (action LIKE 'document.%' OR action LIKE 'change.%' OR action IN ('order.reassigned','order.shift_moved','order.unpaid_edited','order.service_charge_waived'))
 UNION ALL SELECT "collectedAt","collectorId",'cashier','Cash received' FROM cash_collections WHERE "orderId"=${order}
 UNION ALL SELECT coalesce("capturedAt","paidAt","updatedAt"),NULL,'payment',method||' · '||status FROM payments WHERE "orderId"=${order}
 ) e LEFT JOIN users u ON u.id=e."actorId" AND e.source IN ('staff','cashier')
 ORDER BY e.at LIMIT 200`
      : undefined;
  return {
    selected,
    timeline,
    lead: p.lead,
    minutes: (config?.after as { minutes?: number })?.minutes ?? 5,
    rows: rows.map((r) => ({
      ...r,
      canAct:
        p.can(r.station) && !['cancelled', 'expired', 'voided', 'delivered'].includes(r.status),
    })),
  };
}
export async function interval(
  db: PrismaClient,
  user: StaffUserData,
  outlet: string,
  minutes: number,
) {
  const p = await scope(db, user, outlet);
  if (!p.lead) throw new ForbiddenException();
  await db.auditLog.create({
    data: {
      actorId: user.id,
      actorType: 'staff',
      propertyId: p.propertyId,
      action: 'changes.interval',
      targetType: 'outlet',
      targetId: outlet,
      after: { minutes },
    },
  });
  return { minutes };
}
export async function act(
  db: PrismaClient,
  user: StaffUserData,
  outlet: string,
  id: string,
  action: 'ack' | 'original' | 'copy' | 'submitted' | 'uncertain',
  attempt: string,
) {
  const p = await scope(db, user, outlet);
  const job = await db.$transaction(async (tx) => {
    const [j] = await tx.$queryRaw<
      (Job & { attempt: string; claimedBy: string })[]
    >`SELECT j.*,o.number,o.status FROM change_tickets j JOIN active_orders o ON j."orderId"=o.id WHERE j.id=${id} AND j.outlet=${outlet} AND o."outletId"=${outlet} AND o."propertyId"=${p.propertyId} FOR UPDATE OF j,o`;
    if (!j || !p.can(j.station)) throw new NotFoundException();
    if (['cancelled', 'voided', 'expired', 'delivered'].includes(j.status))
      throw new ConflictException('Order closed');
    if (action === 'ack') {
      if (j.ackAt) return j;
      await tx.$executeRaw`UPDATE change_tickets SET "ackAt"=now(),"ackBy"=${user.id} WHERE id=${id}`;
    } else if (action === 'original' || action === 'copy') {
      if (action === 'copy' && j.delivery === 'claimed') {
        const [flight] = await tx.$queryRaw<
          { busy: boolean }[]
        >`SELECT "claimedAt">now()-interval '45 seconds' AS busy FROM change_tickets WHERE id=${id}`;
        if (flight?.busy)
          throw new ConflictException('Print still in progress. Check paper in 45 seconds.');
      }
      if ((action === 'original') !== (j.delivery === 'waiting') || j.attempt === attempt)
        throw new ConflictException('Check previous output');
      await tx.$executeRaw`UPDATE change_tickets SET delivery='claimed',"claimedAt"=now(),"claimedBy"=${user.id},attempt=${attempt} WHERE id=${id}`;
    } else {
      if (j.attempt !== attempt || j.claimedBy !== user.id || j.delivery !== 'claimed')
        throw new ConflictException();
      await tx.$executeRaw`UPDATE change_tickets SET delivery=${action} WHERE id=${id}`;
    }
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorType: 'staff',
        propertyId: p.propertyId,
        action: 'change.' + action,
        targetType: 'order',
        targetId: j.orderId,
        after: { id, station: j.station, revision: j.revision, attempt },
      },
    });
    return j;
  });
  if (action !== 'original' && action !== 'copy') return null;
  const kind = job.station === 'bar' ? 'bot' : 'kot';
  const lines: SheetRow[] = [
    ['CHANGE ONLY · R' + job.revision, job.station, 'heading'],
    ['Do not repeat the full order', undefined, 'note'],
    ...job.delta.map(
      (d) => [d.item, (d.quantity > 0 ? 'ADD ' : 'REMOVE ') + Math.abs(d.quantity)] as SheetRow,
    ),
  ];
  const head = await letterhead(db, p.propertyId);
  const style = profile(await profiles(db, p.propertyId), kind);
  const bytes = await sheet(
    head,
    kind,
    style,
    job.number,
    lines,
    false,
    (action === 'copy' ? 'REPRINT · ' : '') + job.station + ' amendment · R' + job.revision,
  );
  return {
    paper: style.paper ?? head.paper,
    bytes: await copies(bytes, action === 'copy' ? 1 : style.copies),
  };
}
export async function reminders(db: PrismaClient) {
  const tasks = await db.$queryRaw<{ outlet: string; orderId: string }[]>`WITH due AS (
 SELECT j.id FROM change_tickets j JOIN active_orders o ON o.id=j."orderId" WHERE j."ackAt" IS NULL AND j."remindAt"<=now() AND j.reminders<3 AND o.status IN ('placed','accepted','preparing','ready') AND j."createdAt">now()-interval '12 hours' ORDER BY j."remindAt" LIMIT 50 FOR UPDATE OF j SKIP LOCKED)
 UPDATE change_tickets j SET reminders=reminders+1,"remindAt"=now()+greatest(interval '2 minutes',(j."remindAt"-j."createdAt")) FROM due WHERE j.id=due.id RETURNING j.outlet,j."orderId"`;
  for (const [id, outlet] of new Map(tasks.map((t) => [t.orderId, t.outlet])))
    await notifyMobile(db, outlet, 'amended', id, undefined, true);
}
