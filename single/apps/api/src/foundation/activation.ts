import { inventoryPlan } from './inventory-onboarding.js';
import type { Tx } from './model.js';
type Plan = Awaited<ReturnType<typeof inventoryPlan>>;
export function suggestedUnits(minimum: number, target: number, pack: number, free: number) {
  if (
    ![minimum, target, pack, free].every(Number.isSafeInteger) ||
    minimum < 0 ||
    pack < 1 ||
    target < minimum ||
    free > minimum ||
    free < 0
  )
    return 0;
  const qty = Math.ceil((target - free) / pack) * pack;
  return qty > 0 && qty <= 1000000000 ? qty : 0;
}
export function siteProgress(plan: Plan) {
  const sites = new Set([
    ...plan.routes.filter((r) => r.required).map((r) => r.target),
    ...plan.requirements.map((r) => r.site),
  ]);
  return [...sites].map((id) => {
    const needs = plan.requirements.filter((r) => r.site === id);
    const paths = plan.routes.filter((r) => r.required && r.target === id);
    const failures = paths.filter((r) => r.issues.length || !r.counted);
    const bad = new Set(
      paths.flatMap((r) => r.lines.filter((l) => l.issues.length).map((l) => l.id)),
    );
    const eligible = needs.filter(
      (r) => !r.issues.length && r.card?.opening && r.card.rule && !r.items.some((i) => bad.has(i)),
    );
    const ready = failures.length ? 0 : eligible.length;
    return {
      id,
      total: needs.length,
      ready,
      percent: needs.length ? Math.floor((100 * ready) / needs.length) : 0,
      missing: needs.filter((r) => !r.card?.opening).length,
      issues: [...new Set(failures.flatMap((r) => r.issues))],
      origins: [...new Set(paths.map((r) => r.source))],
    };
  });
}
export async function activation(tx: Tx, p: string, plan: Plan) {
  const lines = await tx.$queryRaw<
    {
      site: string;
      item: string;
      minimum: number;
      target: number;
      pack: number;
      vendor: string | null;
      supplier: string | null;
      free: number;
      pending: boolean;
    }[]
  >`
 select r.location site,r.item,r.minimum,r.target,r.pack,s.id vendor,s.name supplier,b."onHand"-b.reserved free,
 exists(select from store_documents d where d.property_id=r.property_id and d.source=r.location and d.kind='Order'
 and d.state in ('Requested','Pending','Ordered','Part received','Matched')
 and exists(select from jsonb_array_elements(coalesce(nullif(d.data->>'lineItems',''),'[]')::jsonb) l
 where l->>'item'=r.item and (l->>'qty')::numeric>coalesce((l->>'received')::numeric,0))) pending
 from store_rules r join stock_balances b on r.item=b."menuItemId" and r.location=b."locationKey" and b."propertyId"=r.property_id
 join menu_items i on i.id=r.item and i."isActive" and i."stockTracked"
 left join suppliers s on s.id=r.supplier and s."propertyId"=r.property_id and s.status='active'
 where r.property_id=${p} and b."onHand"-b.reserved<=r.minimum order by r.location,i.sku`;
  const variance = await tx.$queryRaw<
    {
      site: string;
      day: string;
      sku: string;
      unit: string;
      expected: number;
      actual: number;
      doc: string;
    }[]
  >`
 with last_count as(select distinct on(s.location) s.location,s.snapshot,s.counts,s.business_day,d.number from store_sessions s join store_documents d on d.id=s.document and d.property_id=s.property_id where s.property_id=${p} and s.closed_at is not null and d.state='Closed' order by s.location,s.closed_at desc,s.document)
 select location site,business_day::text as day,l->>'sku' sku,l->>'unit' unit,(l->>'qty')::int expected,(counts->(l->>'item')->>'n')::int actual,number::text doc from last_count cross join lateral jsonb_array_elements(snapshot)l where (l->>'qty')::int<>(counts->(l->>'item')->>'n')::int order by site,sku`;
  return {
    progress: siteProgress(plan),
    variance,
    low: lines.map((r) => ({ ...r, units: suggestedUnits(r.minimum, r.target, r.pack, r.free) })),
  };
}
