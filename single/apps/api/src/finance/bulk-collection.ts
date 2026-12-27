import { z } from 'zod';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export const dueLine = z
  .object({
    orderId: z.string().uuid(),
    amountMinor: z.number().int().positive().max(2147483647),
    revision: z.number().int().positive(),
  })
  .strict();
export const batchInfo = z
  .object({
    batchId: z.string().uuid(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    totalMinor: z
      .number()
      .int()
      .positive()
      .max(25 * 2147483647),
    verified: z.literal(true),
  })
  .strict();

export function reviewed<T extends { orderId: string; amountMinor: number }>(
  rows: T[],
  total: number,
) {
  if (
    new Set(rows.map((r) => r.orderId)).size !== rows.length ||
    rows.reduce((sum, r) => sum + r.amountMinor, 0) !== total
  )
    throw new ConflictException('Check the selected orders and total.');
  return [...rows].sort((a, b) => a.orderId.localeCompare(b.orderId));
}

// Lock in the same order for every cashier. Acquire all order locks before the business-day lock.
export async function lockBatch(
  tx: Prisma.TransactionClient,
  rows: { orderId: string }[],
  outletId: string,
) {
  for (const { orderId } of rows) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`;
    await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${orderId} AND "outletId"=${outletId} FOR UPDATE`;
  }
}
