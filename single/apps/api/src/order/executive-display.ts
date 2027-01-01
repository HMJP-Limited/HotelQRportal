import type { PrismaClient } from '@prisma/client';

type Reader = Pick<PrismaClient, '$queryRaw'>;
type Decision = { state: string; created: Date; draft: boolean; zone: string };
export function executiveDisplay(row: Decision) {
  const labels: Record<string, string> = {
    requested: 'NOT YET APPROVED',
    released: 'NOT YET APPROVED',
    approved: 'APPROVED',
    rejected: 'DECLINED',
    disputed: 'DISPUTED',
    correction: 'CORRECTION REQUESTED',
    personal: 'PERSONAL PAYMENT',
    waste: 'WASTE',
    cancelled: 'CANCELLED',
    replaced: 'REPLACED',
  };
  return {
    executiveDecision: labels[row.state] ?? row.state.toUpperCase(),
    executiveZone: row.zone,
    // Conversions and breakfast have an actual order before the request.
    ...(row.draft && { executiveRequestedAt: row.created }),
  };
}
export async function executiveLinks(db: Reader, property: string, ids: string[]) {
  if (!ids.length || !db.$queryRaw) return new Map<string, ReturnType<typeof executiveDisplay>>();
  const rows = await db.$queryRaw<(Decision & { id: string })[]>`
    select distinct on (r.order_id) r.order_id id,r.state,r.created,r.snapshot ? 'draft' draft,p."timeZone" zone
    from active_owner_orders r join properties p on p.id=r.property_id
    where r.property_id=${property} and r.order_id=any(${ids}::text[])
    order by r.order_id,r.created desc`;
  return new Map(rows.map((r) => [r.id, executiveDisplay(r)]));
}
type Window = { outletId: string; start: Date; end: Date };
export async function requestNotices(
  db: Reader,
  property: string,
  sites: string[],
  options: {
    creator?: string;
    station?: string;
    windows?: Window[];
    search?: string;
  },
) {
  if (!sites.length) return [];
  const rows = await db.$queryRaw<
    (Decision & {
      id: string;
      outlet: string;
      destination: string;
      lines: { qty: number; name: string; station: string }[];
    })[]
  >`
    select r.id,r.created,r.state,true draft,p."timeZone" zone,
      r.snapshot->>'outlet' outlet,r.snapshot->>'destination' destination,
      (select jsonb_agg(jsonb_build_object('qty',l.item->'qty','name',l.item->>'name','station',m."kitchenStation") order by l.n)
       from jsonb_array_elements(r.snapshot->'lines') with ordinality as l(item,n)
       left join outlet_menu_items m on m.id=(r.snapshot->'draft'->'items'->((l.n-1)::int)->>'outletMenuItemId') and m."outletId"=r.outlet_id
       where ${options.station ?? null}::text is null or m."kitchenStation"::text=${options.station ?? null}) as lines
    from active_owner_orders r join properties p on p.id=r.property_id
    where r.property_id=${property} and r.outlet_id=any(${sites}::text[])
      and r.snapshot ? 'draft' and (r.order_id is null or r.state in ('requested','released','disputed','correction','rejected'))
      and (${options.creator ?? null}::text is null or r.creator=${options.creator ?? null})
      and (${!!options.creator} or r.state in ('requested','released','correction','disputed') or r.changed>=now()-interval '24 hours')
      and (${options.windows === undefined} or exists(select 1 from jsonb_to_recordset(${JSON.stringify(options.windows ?? [])}::jsonb)
        w("outletId" text,"start" timestamptz,"end" timestamptz)
        where w."outletId"=r.outlet_id and r.created>=w."start" and r.created<w."end"))
    order by r.created desc`;
  const q = options.search?.toLowerCase().trim();
  return rows
    .filter(
      (r) =>
        r.lines?.length &&
        (!q ||
          [r.id, r.outlet, r.destination, ...r.lines.map((i) => i.name)]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    )
    .map(({ id, created, outlet, destination, lines, ...decision }) => ({
      id,
      outlet,
      destination,
      lines,
      ...executiveDisplay({ ...decision, created }),
    }));
}
