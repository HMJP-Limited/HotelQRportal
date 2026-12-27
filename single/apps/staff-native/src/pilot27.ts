import { orderTotals } from '../../../packages/contracts/src/pricing';
type Pricing = Parameters<typeof orderTotals>[1];
export function basketTotals(
  menu: { pricing?: Pricing; roomPricing?: Pricing } | undefined,
  destination: string,
  lines: { entry: { unitPriceMinor: number; quantity: number } }[],
) {
  const policy = destination.startsWith('room/') ? menu?.roomPricing : menu?.pricing;
  return policy
    ? orderTotals(
        lines.map(({ entry }) => ({ linePriceMinor: entry.quantity * entry.unitPriceMinor })),
        policy,
      )
    : null;
}
export function canDispatch(
  r: { printed: boolean; paid: boolean; status: string; createdAt: string },
  config?: { gateway: boolean; automatic: boolean },
  now = Date.now(),
) {
  return (
    !!config?.automatic &&
    !(config.gateway && r.paid) &&
    !r.printed &&
    ['open', 'claimed'].includes(r.status) &&
    now - Date.parse(r.createdAt) < 8 * 3600000
  );
}
export function printDisposition(error: unknown) {
  const e = error as { status?: number; code?: string; message?: string };
  if (
    e?.status === 409 &&
    /Already issued|Not eligible for automatic printing/.test(e.message ?? '')
  )
    return 'skip';
  if (
    e?.status === 429 ||
    (e?.status ?? 0) >= 500 ||
    /network|fetch|timed out|aborted/i.test(e?.message ?? '')
  )
    return 'retry';
  return 'inspect';
}
export function canRetryRequest(created: number, requestId: string, ref: string, now = Date.now()) {
  return (
    !!requestId &&
    ref === 'service-draft:' + requestId &&
    now >= created &&
    now - created <= 3600000
  );
}
export function availableOperators(directory: any, team: string) {
  const current = directory.teams.find((t: any) => t.team === team);
  if (!current) return [];
  return directory.crew.filter((m: any) => {
    if (current.members.length && !current.members.includes(m.id)) return false;
    const roles = m.roleAssignments?.map((a: any) => a.role) as string[] | undefined;
    if (roles?.length && roles.every((r) => r === 'cashier') && team !== 'cashier') return false;
    return (
      roles?.some((r) => ['group_admin', 'property_admin', 'manager'].includes(r)) ||
      current.exclusive?.includes(m.id) ||
      !directory.teams.some((t: any) => t.exclusive?.includes(m.id))
    );
  });
}
export function alertTarget(event: string) {
  const match = /^(dept-[a-z]+|supervisor):([a-f0-9-]{36})$/.exec(event);
  return match?.[2];
}
