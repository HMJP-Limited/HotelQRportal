import type { Prisma } from '@prisma/client';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { billNetDue, billPayments } from '../finance/bill-balance.js';

export async function allowPosting(tx: Prisma.TransactionClient, p: string, id: string) {
  const [hold] = await tx.$queryRaw<
    unknown[]
  >`select 1 from hotel_requests where property_id=${p} and kind='Departure' and state in ('Pending','Endorsed') and data->>'booking'=${id}`;
  if (hold)
    throw new ConflictException(
      'Final review in progress. Withdraw or reject checkout before changing the folio.',
    );
}
export async function checkoutOrders(tx: Prisma.TransactionClient, p: string, id: string) {
  await tx.$queryRaw`select id from room_stays where coalesce("folioGroupId",id)=${id} order by id for update`;
  const segments = await tx.roomStay.findMany({
    where: { room: { propertyId: p }, OR: [{ id }, { folioGroupId: id }] },
  });
  const rows = await tx.order.findMany({
    where: {
      propertyId: p,
      isSynthetic: false,
      OR: [
        { roomStayId: { in: segments.map((s) => s.id) } },
        ...segments.map((s) => ({
          roomStayId: null,
          roomId: s.roomId,
          placedAt: { gte: s.checkedInAt, lt: s.checkedOutAt ?? undefined },
        })),
      ],
    },
    include: { ...billPayments, pmsPostings: true },
  });
  let posted = 0;
  for (const o of rows) {
    const settled = o.pmsPostings.filter((x) => x.status === 'posted');
    const value = settled.reduce((n, x) => n + x.amountMinor, 0);
    const cancelled = ['cancelled', 'voided', 'expired'].includes(o.status);
    if (
      o.pmsPostings.some((x) => !['posted', 'cancelled', 'reversed'].includes(x.status)) ||
      (cancelled
        ? value !== 0
        : !['completed', 'completed_with_comp', 'delivered', 'refunded'].includes(o.status) ||
          (o.paymentMethod !== 'owner_internal' &&
            billNetDue({ ...o, pmsPostings: settled }) !== 0)) ||
      (value && !o.roomStayId)
    )
      throw new ConflictException(
        'Resolve outstanding room postings and late orders before checkout.',
      );
    posted += value;
  }
  return posted;
}
export async function dirtyRoom(
  tx: Prisma.TransactionClient,
  p: string,
  id: string,
  room: string,
  segment: string,
  actor: string,
  at: Date,
  snapshot: object,
) {
  await tx.$executeRaw`insert into checkout_events(property_id,booking,room,segment,actor,departed,snapshot) values(${p},${id},${room},${segment},${actor},${at},${JSON.stringify(snapshot)}::jsonb)`;
  await tx.$executeRaw`update hotel_room_work set state='Rework',version=version+1,updated=now() where property_id=${p} and room=${room}`;
}

// Retain the underlying finance / room duty checks and apply current group and individual restrictions.
export async function checkoutRight(
  tx: Prisma.TransactionClient,
  p: string,
  user: string,
  review = false,
) {
  const key = review ? 'reception.ledger.release' : 'reception.ledger.checkout';
  const [denied] = await tx.$queryRaw<unknown[]>`
 select 1 from hotel_controls where property_id=${p} and kind='GuestPolicy' and code='checkout' and (data->>'json')::jsonb->>'restricted'='true'
 and not exists(select from role_assignments a left join staff_effective_grants g on g.assignment_id=a.id and g.user_id=a."userId" and g.property_id=a."propertyId" and g.role=a.role and g.outlet_id is null
 where a."propertyId"=${p} and a."userId"=${user} and a."outletId" is null and coalesce(a.scope,'')<>'unassigned' and (a.role in ('group_admin','property_admin') or ${key}=any(g.tasks)))`;
  if (denied) throw new ForbiddenException('Checkout permission required.');
}
