import type { Prisma } from '@prisma/client';
import { countsAsItem, summary } from '../finance/pos-summary.js';

// Reuse the summary's exact order times, line scope and credits. No beneficiary
// information goes to the ordinary summary or the personal statement.
export async function executiveReport(
  tx: Prisma.TransactionClient,
  sites: Parameters<typeof summary>[1],
  start: Date,
  end: Date,
  finance: boolean,
) {
  const p = sites[0]!.propertyId;
  const ids = sites.map((o) => o.id);
  const report = await summary(tx, sites, {
    start,
    end,
    scope: 'hotel',
    oversight: true,
    director: true,
    executiveOnly: true,
  });
  const bills = report.bills.filter((b) => b.method === 'owner_internal' && b.lines);
  const orders = bills.flatMap((b) => (b.ref ? [b.ref] : []));
  const links = await tx.$queryRaw<
    {
      id: string;
      order_id: string | null;
      beneficiary_id: string;
      creator_id: string;
      beneficiary: string;
      creator: string;
      state: string;
      purpose: string;
      created: Date;
      outlet: string;
      amount: number;
      urgent: boolean;
    }[]
  >`
    SELECT r.id,r.order_id,r.beneficiary as beneficiary_id,r.creator as creator_id,b.name as beneficiary,c.name as creator,r.state,
      r.snapshot->>'purpose' AS purpose, r.created, r.snapshot->>'outlet' AS outlet,
      r.amount,r.exception_at IS NOT NULL AS urgent
    FROM owner_orders r LEFT JOIN users b ON b.id=r.beneficiary LEFT JOIN users c ON c.id=r.creator
    WHERE r.property_id=${p} AND r.outlet_id=ANY(${ids}::text[]) AND
      (r.order_id=ANY(${orders}::text[]) OR
        (r.order_id IS NULL AND r.created>=${start} AND r.created<${end}))
    ORDER BY r.created DESC`;
  // Distinguish people with identical names without exposing full account IDs.
  const names = new Map<string, Set<string>>();
  for (const link of links) {
    for (const role of ['beneficiary', 'creator'] as const) {
      const key = link[role];
      const people = names.get(key) ?? new Set<string>();
      people.add(link[`${role}_id`]);
      names.set(key, people);
    }
  }
  for (const link of links) {
    for (const role of ['beneficiary', 'creator'] as const) {
      const people = names.get(link[role])!;
      if (people.size > 1) link[role] += ' · ' + link[`${role}_id`].slice(-6);
    }
  }
  const linked = new Map(links.map((l) => [l.order_id, l]));
  const products = finance
    ? [
        ...new Set(
          bills.flatMap((b) => b.lines?.flatMap((l) => (l.productId ? [l.productId] : [])) ?? []),
        ),
      ]
    : [];
  const prices = new Map(
    products.length
      ? (
          await tx.outletMenuItem.findMany({
            where: { id: { in: products }, menuItem: { propertyId: p } },
            select: { id: true, menuItem: { select: { costPriceMinor: true } } },
          })
        ).map((r) => [r.id, r.menuItem.costPriceMinor] as const)
      : [],
  );
  const rows = bills.map((b) => {
    const l = b.ref ? linked.get(b.ref) : undefined;
    const state = b.status.split(' · ')[1] ?? 'review';
    const active = !['cancelled', 'voided', 'expired'].includes(state);
    const lines = (b.lines ?? [])
      .filter((i) => countsAsItem(i.status))
      .map((i) => {
        const price = i.productId ? prices.get(i.productId) : null;
        return {
          name: i.product,
          qty: i.qty,
          value: i.amount,
          cost: price == null ? null : price * i.qty,
        };
      });
    return {
      number: b.number,
      record: b.dailyNumber,
      at: b.at,
      outlet: b.outlet,
      active,
      state,
      amount: b.amount,
      beneficiary: l?.beneficiary ?? 'Unlinked',
      creator: l?.creator ?? 'Unknown',
      purpose: l?.purpose ?? 'Unspecified',
      urgent: l?.urgent ?? false,
      lines,
    };
  });
  return {
    currency: report.currency,
    zone: report.zone,
    issued: report.issued,
    finance,
    rows,
    requests: links
      .filter((l) => !l.order_id)
      .map((l) => ({
        number: 'Request ' + l.id.slice(-8),
        at: l.created,
        state: l.state,
        amount: l.amount,
        beneficiary: l.beneficiary,
        creator: l.creator,
        purpose: l.purpose,
        outlet: l.outlet,
      })),
  };
}
