import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

export function orderKeyHash(key: string) {
  return createHash('sha256').update(key).digest('hex');
}

// Read both sources in one snapshot. A concurrent deletion moves a number
// from orders to the immutable audit trail without making it reusable.
export async function nextOrderNumber(
  tx: Prisma.TransactionClient,
  outletId: string,
  day: string,
  key: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${outletId + ':' + day}))`;
  const prefix = outletId.slice(0, 4).toUpperCase() + '-' + day.replaceAll('-', '') + '-';
  const [row] = await tx.$queryRaw<{ n: number; retired: boolean }[]>`
    SELECT coalesce(max(substring(number from '[0-9]+$')::integer),0) + 1 AS n,
      EXISTS(SELECT FROM audit_logs WHERE action='order.deleted' AND "before"->>'keyHash'=${orderKeyHash(key)}) AS retired
    FROM (
      SELECT number FROM orders WHERE "outletId"=${outletId} AND number LIKE ${prefix + '%'}
      UNION ALL
      SELECT "before"->>'number' FROM audit_logs WHERE action='order.deleted'
        AND "before"->>'outletId'=${outletId} AND "before"->>'number' LIKE ${prefix + '%'}
    ) numbers WHERE number ~ ${'^' + prefix + '[0-9]{1,9}$'}`;
  if (!row || row.retired)
    throw new ConflictException('This order was permanently deleted. Start a new order.');
  return prefix + String(row.n).padStart(4, '0');
}
