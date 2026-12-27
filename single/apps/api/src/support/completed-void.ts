import type { Prisma } from '@prisma/client';

// This runs in the same transaction as the final credit. It can only update
// a different staff member's earlier request for the very same full void.
export async function syncFullVoid(
  tx: Prisma.TransactionClient,
  property: string,
  order: string,
  actor: string,
  credit: string,
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE staff_support_requests s SET state='completed', decided_at=clock_timestamp(),
      decided_by=${actor}, decision='Full void recorded · ' || ${credit}::text
    FROM manager_action_requests m
    WHERE s.order_id=${order} AND s.property_id=${property} AND s.kind='void'
      AND s.state='open' AND s.requester_id<>${actor}
      AND m.id=${credit} AND m."propertyId"=s.property_id AND m."orderId"=s.order_id
      AND m.action='void' AND m.status='completed'
      AND (m."executedAt" AT TIME ZONE 'UTC') >= s.created_at
    RETURNING s.id`;
  for (const row of rows)
    await tx.auditLog.create({
      data: {
        propertyId: property,
        actorId: actor,
        actorType: 'staff',
        targetType: 'staff_support_request',
        targetId: row.id,
        action: 'staff_support.full_void_applied',
        before: { state: 'open' },
        after: { state: 'completed', order, credit },
      },
    });
}
