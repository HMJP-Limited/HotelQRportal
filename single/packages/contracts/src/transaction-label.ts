/** One row per bill even when a breakfast, split ticket or promotion overlaps. */
export function transactionLabel(b: {
  split?: boolean;
  breakfast?: boolean;
  status: string;
  method: string;
  due: number;
  credit?: number;
  lines?: { promotion: string }[];
}) {
  const executive = b.method === 'owner_internal';
  const parts = [
    b.breakfast && 'Breakfast',
    b.split && 'Split',
    executive && 'Executive',
    b.credit && 'Credit',
    b.lines?.some((l) => l.promotion) && 'Promotion',
  ];
  // Never use the free-form purpose from an Executive Order as a grouping key.
  const status = executive ? (b.status.split(' · ')[1] ?? b.status) : b.status;
  return [...parts, !executive && b.method, status, b.due > 0 && 'Balance due']
    .filter(Boolean)
    .join(' · ');
}
