import { productCatalogueGroup } from '@hotelqr/contracts';
import { canSellProduct, saleStockLocation } from '../catalog/catalog-inventory.js';
import { menuSection } from '../menu/menu-section.js';
import { splitRoutes } from '../manager/pos-operations.js';
import { permit, type Tx } from './model.js';

type Section = 'food' | 'drinks';
type Recipe = {
  consume?: boolean;
  ingredients?: { item: string; unit: string; quantity: number }[];
};
const name = (data: unknown, fallback: string) =>
  String((data as { en?: string } | null)?.en || fallback);

// Read the menu, split policy, stock cards and signed openings in the caller's snapshot.
// A sale can have many origins but a physical count belongs to one location and SKU.
export async function inventoryPlan(tx: Tx, p: string) {
  const hotel = await tx.property.findFirst({
    where: { id: p, status: 'active' },
    select: { name: true, baseCurrency: true, timeZone: true },
  });
  permit(hotel);
  const split = await splitRoutes(tx, p);
  const sites = await tx.$queryRaw<
    {
      id: string;
      label: string;
      shiftStart: string | null;
      enabled: boolean;
      scope: string;
      revision: number;
    }[]
  >`
 select o.id,coalesce(o."nameI18n"->>'en',o.id) label,coalesce(c.enabled,false) enabled,coalesce(c.menu_scope,'all') scope,coalesce(c.revision,0) revision,z.first_shift::text "shiftStart"
 from outlets o left join shift_stock_sites z on z.outlet_id=o.id and z.property_id=o."propertyId" left join outlet_stock_controls c on c.property_id=o."propertyId" and c.outlet_id=o.id
 where o."propertyId"=${p} and o.status='active' order by label,o.id`;
  const [setup] = await tx.$queryRaw<
    { keepers: number; suppliers: number; pending: number; activated: boolean }[]
  >`
 select (select count(distinct a."userId")::int from role_assignments a join users u on u.id=a."userId" where a."propertyId"=${p} and a.role='stock_keeper' and coalesce(a.scope,'')<>'unassigned' and a."outletId" is null and u.status='active' and not u."isTestAccount") keepers,
 (select count(*)::int from suppliers where "propertyId"=${p} and status='active') suppliers,
 (select count(*)::int from store_documents where property_id=${p} and state in ('Requested','Pending') and kind in ('CostSheet','Classify','Opening','Intake','Certificate','SupplyRoute','VendorImport','Rule')) pending,
 exists(select from hotel_controls where property_id=${p} and kind='Rollout' and code='activate') activated`;
  const policies = await tx.$queryRaw<
    { id: string; category: string | null; drink: boolean; recipe: Recipe | null }[]
  >`
 select i.id,c.category,r.payload recipe,shift_drink(i,mc.code) drink from menu_items i
 left join menu_categories mc on mc.id=i."categoryId" left join store_policy27 c on c.property_id=i."propertyId" and c.item=i.id
 left join lateral store_recipe_for25(i."propertyId",i.id) r on true
 where i."propertyId"=${p} and (i."isActive" or i."stockTracked") order by i.id`;
  const policy = new Map(policies.map((x) => [x.id, x]));
  const items = await tx.menuItem.findMany({
    where: { propertyId: p, OR: [{ isActive: true }, { stockTracked: true }] },
    orderBy: { sku: 'asc' },
    select: {
      id: true,
      sku: true,
      isActive: true,
      reviewRequired: true,
      catalogManaged: true,
      catalogOutletId: true,
      catalogAssignmentMode: true,
      catalogOutletIds: true,
      sourceData: true,
      category: { select: { code: true } },
      baseNameI18n: true,
      stockUnit: true,
      stockTracked: true,
      costPriceMinor: true,
      outletMenuItems: {
        where: { outlet: { propertyId: p, status: 'active' } },
        select: { outletId: true, stockMode: true, isAvailable: true, supplyLocation: true },
      },
    },
  });
  const cards = await tx.$queryRaw<
    {
      id: string;
      site: string;
      location: string;
      qty: number;
      reserved: number;
      rule: boolean;
      opening: boolean;
      used: boolean;
    }[]
  >`
 with proof as (
 select distinct r.location,s->>'sku' sku from store_runs28 r join store_documents d on d.id=r.document and d.property_id=r.property_id
 cross join lateral jsonb_array_elements(r.snapshot->'snapshot') s
 where r.property_id=${p} and d.data->>'stage28'='Opening')
 select i.id,b."locationKey" site,coalesce(o."nameI18n"->>'en',l.name,b."locationKey") location,b."onHand" qty,b.reserved,
 exists(select from store_rules where property_id=${p} and item=i.id and location=b."locationKey") as rule,
 proof.sku is not null as opening,
 (b."onHand"<>0 or b.reserved<>0 or exists(select from stock_movements m where m."balanceId"=b.id)) as used
 from stock_balances b join menu_items i on i.id=b."menuItemId" and i."propertyId"=b."propertyId"
 left join proof on proof.location=b."locationKey" and proof.sku=i.sku
 left join outlets o on o.id=b."locationKey" and o."propertyId"=b."propertyId"
 left join store_locations l on l.id=b."locationKey" and l.property_id=b."propertyId"
 where b."propertyId"=${p} order by b."locationKey",i.sku`;
  const balances = new Map(cards.map((b) => [b.site + '/' + b.id, b]));
  const products = new Map(items.map((i) => [i.id, i]));
  const productRows = items
    .filter((i) => productCatalogueGroup(i) !== 'services')
    .map((i) => {
      const config = policy.get(i.id);
      const parts = config?.recipe?.ingredients ?? [];
      const issues: string[] = [];
      const cost = i.costPriceMinor;
      if (!cost || cost < 0) issues.push('Missing cost');
      if (!i.stockUnit.trim()) issues.push('Missing unit');
      if (!config?.category) issues.push('Unclassified');
      if (config?.category === 'Non-stock' && (i.stockTracked || config.recipe?.consume))
        issues.push('Non-stock item consumes stock');
      if (config?.recipe?.consume && i.stockTracked) issues.push('Double consumption');
      if ((config?.category === 'Prepared meal' || config?.recipe?.consume) && !parts.length)
        issues.push('Missing recipe');
      let recipeCost: number | null = parts.length ? 0 : null;
      for (const part of parts) {
        const ingredient = products.get(part.item);
        if (
          !ingredient ||
          ingredient.stockUnit !== part.unit ||
          !Number.isSafeInteger(part.quantity) ||
          part.quantity <= 0
        ) {
          issues.push('Check ingredient or unit');
          recipeCost = null;
        } else if (!ingredient.costPriceMinor || ingredient.costPriceMinor < 0) {
          issues.push('Missing ingredient cost');
          recipeCost = null;
        } else if (recipeCost !== null) recipeCost += part.quantity * ingredient.costPriceMinor;
      }
      if (!Number.isSafeInteger(recipeCost) && recipeCost !== null) {
        issues.push('Check recipe value');
        recipeCost = null;
      }
      return {
        id: i.id,
        active: i.isActive,
        sku: i.sku,
        name: name(i.baseNameI18n, i.sku),
        unit: i.stockUnit,
        section: menuSection(i),
        category: config?.category ?? null,
        tracked: i.stockTracked,
        consume: !!config?.recipe?.consume,
        cost,
        recipeCost,
        issues: [...new Set(issues)],
      };
    });
  const catalogue = new Map(productRows.map((row) => [row.id, row]));
  const bySite = new Map(sites.map((site) => [site.id, site]));
  const rule = new Map(split.rules.map((r) => [r.source, r]));
  const bindings = new Map(
    items.flatMap((i) => i.outletMenuItems.map((b) => [b.outletId + '/' + i.id, b] as const)),
  );
  const handles = (site: (typeof sites)[number] | undefined, section: Section) =>
    !!site?.enabled && (site.scope === 'all' || site.scope === section);
  type Requirement = {
    site: string;
    id: string;
    origins: string[];
    items: string[];
    locations: string[];
    issues: string[];
  };
  const needs = new Map<string, Requirement>();
  const routes = sites.flatMap((source) =>
    (['drinks', 'food'] as const).map((section) => {
      const routing = rule.get(source.id);
      const target = routing?.[section] ?? source.id;
      const dest = bySite.get(target);
      const counted = handles(dest, section);
      // Drinks are part of an enabled split plan. Food remains optional for drinks-only hotels.
      const shiftScope = section === 'drinks' && !!dest?.shiftStart;
      const required =
        shiftScope || counted || handles(source, section) || (!!routing && section === 'drinks');
      const issues: string[] = [];
      if (required) {
        if (!dest) issues.push('Supplying outlet inactive');
        else if (!dest.enabled) issues.push('Counting disabled');
        else if (!counted) issues.push('Outside count scope');
        if (rule.get(target) && rule.get(target)?.[section] !== target)
          issues.push('Destination routes onward');
      }
      const lines: { id: string; issues: string[] }[] = [];
      if (required && dest)
        for (const sale of productRows) {
          if (sale.section !== section) continue;
          const i = products.get(sale.id)!;
          if (!bindings.get(source.id + '/' + i.id)?.isAvailable || !canSellProduct(i, source.id))
            continue;
          const binding = bindings.get(target + '/' + i.id);
          const gaps = [...sale.issues];
          const shift = !!(shiftScope && policy.get(i.id)?.drink && !sale.tracked);
          if (shift && (sale.consume || sale.category === 'Non-stock'))
            gaps.push('Shift deduction conflicts with recipe or non-stock classification');
          if (shift && binding?.supplyLocation && binding.supplyLocation !== target)
            gaps.push('Shift deduction differs from configured stock source');
          if (!binding?.isAvailable || !canSellProduct(i, target))
            gaps.push('Unavailable at supplier');
          if (binding && sale.category !== 'Non-stock') {
            const parts = sale.consume
              ? (policy.get(i.id)?.recipe?.ingredients ?? [])
              : [{ item: i.id, unit: i.stockUnit }];
            for (const part of parts) {
              const item = catalogue.get(part.item);
              if (!item || item.unit !== part.unit) {
                gaps.push('Invalid stock component');
                continue;
              }
              const key = target + '/' + item.id;
              const actual =
                shift && !sale.consume
                  ? target
                  : saleStockLocation(target, binding, sale.consume ? bindings.get(key) : binding);
              const card = balances.get(key);
              const checks = [...item.issues];
              if (!item.tracked && !(shift && !sale.consume)) checks.push('Tracking off');
              if (actual !== target) checks.push('Stock drawn elsewhere');
              if (!card) checks.push('No local balance');
              else {
                if (!card.opening) checks.push('Unsigned opening');
                if (!card.rule) checks.push('No reorder rule');
                if (card.qty < 0 || card.reserved > card.qty) checks.push('Check quantity');
              }
              const row = needs.get(key) ?? {
                site: target,
                id: item.id,
                origins: [],
                items: [],
                locations: [],
                issues: [],
              };
              if (!row.origins.includes(source.id)) row.origins.push(source.id);
              if (!row.items.includes(sale.id)) row.items.push(sale.id);
              if (!row.locations.includes(actual)) row.locations.push(actual);
              row.issues = [...new Set([...row.issues, ...checks])];
              needs.set(key, row);
              gaps.push(...checks);
            }
          }
          lines.push({ id: sale.id, issues: [...new Set(gaps)] });
        }
      return {
        shiftStart: shiftScope ? dest?.shiftStart : null,
        source: source.id,
        section,
        target,
        required,
        counted,
        issues,
        lines,
      };
    }),
  );
  const requirements = [...needs.values()].map((row) => ({
    ...row,
    card: balances.get(row.site + '/' + row.id) ?? null,
  }));
  return {
    hotel,
    setup,
    revision: split.revision,
    sites,
    products: productRows,
    routes,
    requirements,
    cards: cards.filter((c) => catalogue.has(c.id)),
  };
}

export function supplyGapsFor(plan: Awaited<ReturnType<typeof inventoryPlan>>) {
  const products = new Map(plan.products.map((i) => [i.id, i.sku]));
  const labels = new Map(plan.sites.map((s) => [s.id, s.label]));
  const gaps = new Map<string, { name: string; sku: string; reason: string }>();
  for (const route of plan.routes) {
    const name = labels.get(route.target) ?? 'Unavailable outlet';
    if (route.issues.length)
      gaps.set(route.target + '/' + route.section, {
        name,
        sku: route.section,
        reason: route.issues.join(', '),
      });
    for (const line of route.lines)
      if (line.issues.length) {
        const id = route.target + '/' + line.id;
        const sku = products.get(line.id)!;
        gaps.set(id, { name, sku, reason: line.issues.join(', ') });
      }
  }
  return [...gaps.values()];
}
