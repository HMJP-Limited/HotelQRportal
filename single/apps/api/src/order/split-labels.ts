import type { Prisma } from '@prisma/client';

// The caller has already scoped these bills. An edit removing the last
// external item cancels that ticket and clears the split label.
export async function splitLabels(db: Prisma.TransactionClient, orders: { id: string }[]) {
  if (!orders.length) return new Set<string>();
  const rows = await db.$queryRaw<{ id: string }[]>`select distinct t.order_id as id
    from prep_tickets t join prep_orders r using(order_id)
    where t.order_id=any(${orders.map((o) => o.id)}::text[]) and t.destination<>r.source and t.stage<>'cancelled'`;
  return new Set(rows.map((r) => r.id));
}
