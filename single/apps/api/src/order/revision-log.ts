import type { PrismaClient } from '@prisma/client';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { letterhead, sheet, type SheetRow } from '../printer/sheet.js';
import { profile, profiles } from '../printer/profiles.js';

type Line = {
  outletMenuItemId: string;
  quantity: number;
  menuItemSnapshot: {
    kitchenStation?: string;
    name?: string;
    notes?: string;
    serviceType?: string;
    modifierDescriptions?: string[];
    serviceCount?: { units?: number; unit?: string; waived?: boolean };
  };
};
type Snapshot = {
  items?: Line[];
  revision?: number;
  totalMinor?: number;
  waiverReason?: string;
  units?: number;
  serviceChargeMinor?: number;
};
type Entry = {
  id: string;
  number: string;
  dailyNumber: string | null;
  currency: string;
  actor: string;
  createdAt: Date;
  reason: string;
  before: Snapshot;
  after: Snapshot;
  action: string;
  status: string;
};
export function differences(before: Line[], after: Line[], station?: string, bar?: boolean) {
  const totals = new Map<string, { station: string; item: string; quantity: number }>();
  for (const [lines, sign] of [
    [before, -1],
    [after, 1],
  ] as const)
    for (const l of lines) {
      const s = l.menuItemSnapshot;
      if (!s || s.serviceType) continue;
      const target = s.kitchenStation || 'kitchen';
      if ((station && station !== target) || (bar !== undefined && (target === 'bar') !== bar))
        continue;
      const item = [s.name, s.modifierDescriptions?.join(', '), s.notes]
        .filter(Boolean)
        .join(' · ');
      const key = JSON.stringify([l.outletMenuItemId, target, item]);
      totals.set(key, {
        station: target,
        item,
        quantity: (totals.get(key)?.quantity ?? 0) + l.quantity * sign,
      });
    }
  return [...totals.values()].filter((r) => r.quantity !== 0);
}
export async function revisions(
  db: PrismaClient,
  user: StaffUserData,
  outletId: string,
  page: number,
  job?: { id: string; kind: 'kot' | 'bot' },
  ref?: string,
) {
  const outlet = await db.outlet.findFirst({
    where: { id: outletId, status: 'active' },
    select: { propertyId: true },
  });
  if (!outlet) throw new NotFoundException();
  const roles = user.roles
    .filter((r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outletId))
    .map((r) => r.role);
  const lead =
    !user.lockedStation &&
    roles.some((r) => ['manager', 'group_admin', 'property_admin'].includes(r));
  const finance = lead || (!user.lockedStation && roles.includes('accountant'));
  const cook = lead || roles.includes('kitchen'),
    bar = lead || roles.includes('bar');
  if (job ? (job.kind === 'bot' ? !bar : !cook) : !finance && !cook && !bar)
    throw new ForbiddenException();
  const rows = await db.$queryRaw<Entry[]>`
 SELECT a.id,a."createdAt",a.reason,a.before,a.after,a.action,u.name AS actor,o.number,o."dailyNumber",o.currency,o.status
 FROM audit_logs a JOIN active_orders o ON o.id=a."targetId" AND o."propertyId"=a."propertyId"
 LEFT JOIN users u ON u.id=a."actorId"
 WHERE o."outletId"=${outletId} AND o."propertyId"=${outlet.propertyId} AND NOT o."isSynthetic"
 AND a."targetType"='order' AND a.action IN ('order.unpaid_edited','order.service_charge_waived')
 AND a."createdAt">=now()-interval '30 days'
 AND (${job?.id ?? ''}='' OR a.id=${job?.id ?? ''}) AND (${ref ?? ''}='' OR o.number=${ref ?? ''})
 ORDER BY a."createdAt" DESC,a.id DESC LIMIT 26 OFFSET ${(page - 1) * 25}`;
  const result = rows.slice(0, 25).flatMap((r) => {
    const delta = differences(
      r.before?.items ?? [],
      r.after?.items ?? [],
      user.lockedStation || undefined,
      job ? job.kind === 'bot' : finance || (cook && bar) ? undefined : bar,
    );
    if ((job || !finance) && !delta.length) return [];
    const count = r.after.items?.[0]?.menuItemSnapshot?.serviceCount;
    return [
      {
        id: r.id,
        number: r.number,
        dailyNumber: r.dailyNumber,
        currency: r.currency,
        status: r.status,
        at: r.createdAt,
        revision: r.after.revision ?? 1,
        delta,
        ...(finance && !job
          ? {
              operator: r.actor,
              reason: r.reason,
              beforeMinor: r.before.totalMinor,
              afterMinor: r.after.totalMinor,
              chargeMinor: r.after.serviceChargeMinor,
              units: count?.units ?? r.before.units,
              unit: count?.unit,
              waiver:
                r.after.waiverReason ??
                (r.action === 'order.service_charge_waived' ? r.reason : null),
            }
          : {}),
      },
    ];
  });
  return { result, next: rows.length > 25, propertyId: outlet.propertyId };
}
export async function revisionTicket(
  db: PrismaClient,
  actor: StaffUserData,
  outlet: string,
  id: string,
  kind: 'kot' | 'bot',
) {
  const { result, propertyId } = await revisions(db, actor, outlet, 1, { id, kind });
  const entry = result[0];
  if (!entry) throw new NotFoundException();
  const head = await letterhead(db, propertyId);
  const style = profile(await profiles(db, propertyId), kind);
  const lines: SheetRow[] = [
    ['CHANGE ONLY · R' + entry.revision, entry.status, 'heading'],
    ['Check the current ticket before preparing', undefined, 'note'],
  ];
  if (entry.dailyNumber) lines.unshift(['Record ID: ' + entry.dailyNumber, undefined, 'heading']);
  for (const row of entry.delta)
    lines.push([
      row.station + ' · ' + row.item,
      (row.quantity > 0 ? 'ADD ' : 'REMOVE ') + Math.abs(row.quantity),
    ]);
  const bytes = await sheet(
    head,
    kind,
    style,
    entry.number,
    lines,
    false,
    (kind === 'kot' ? 'Kitchen' : 'Bar') + ' amendment · R' + entry.revision,
  );
  await db.auditLog.create({
    data: {
      propertyId,
      actorId: actor.id,
      actorType: 'staff',
      targetType: 'order_change',
      targetId: id,
      action: 'document.amendment_issued',
      after: { outlet, kind },
    },
  });
  return bytes;
}
