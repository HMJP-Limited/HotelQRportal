import type { Prisma } from '@prisma/client';
export type VoidedLine = {
  id: string;
  name: string;
  qty: number;
  before: number;
  original: number;
  list: number;
  amount: number;
  tax: number;
  service: number;
  tip: number;
  sub: number;
  sale: string | null;
  code: string;
  outlet: string;
  staff: string | null;
  staffId: string | null;
};
export async function voidAllocations(tx: Prisma.TransactionClient, ids: string[]) {
  const rows = ids.length
    ? await tx.$queryRaw<{ order_id: string; action_id: string; lines: VoidedLine[] }[]>`
    select order_id,action_id,lines from order_item_voids where order_id=any(${ids}::text[]) order by recorded_at,action_id`
    : [];
  const byOrder = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byOrder.get(row.order_id) ?? [];
    list.push(row);
    byOrder.set(row.order_id, list);
  }
  return (id: string) => byOrder.get(id) ?? [];
}
