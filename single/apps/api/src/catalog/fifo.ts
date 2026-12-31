import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export type Layer = { source: string; at: string; units: number; cost: number | null };
type Entry = {
  key: string;
  event: string;
  kind: string;
  qty: number;
  closing: number;
  cost: number | null;
  at: Date;
};
function reconcile(layers: Layer[], book: number) {
  const difference = book - layers.reduce((n, r) => n + r.units, 0);
  // If the ledger has a gap, the identity of surviving receipts is unknown.
  if (difference < 0)
    layers.splice(
      0,
      layers.length,
      ...(book > 0 ? [{ source: 'Unreconciled', at: '', units: book, cost: null }] : []),
    );
  if (difference > 0) layers.unshift({ source: 'Opening', at: '', units: difference, cost: null });
}
function take(layers: Layer[], units: number) {
  const used: Layer[] = [];
  while (units > 0) {
    const head = layers[0];
    if (!head)
      throw new ConflictException(
        'Insufficient recorded stock for FIFO. Reconcile receipts first.',
      );
    const n = Math.min(head.units, units);
    used.push({ ...head, units: n });
    units -= n;
    head.units -= n;
    if (!head.units) layers.shift();
  }
  return used;
}
export function replay(entries: Entry[]) {
  const sites = new Map<string, Layer[]>(),
    transit = new Map<string, Layer[]>();
  for (const r of entries) {
    const layers = sites.get(r.key) ?? [];
    sites.set(r.key, layers);
    if (!r.qty) continue;
    const before = r.closing - r.qty;
    if (before < 0 || r.closing < 0) {
      layers.splice(0);
      reconcile(layers, Math.max(r.closing, 0));
      continue;
    }
    reconcile(layers, before);
    if (r.qty < 0) {
      const used = take(layers, -r.qty);
      if (r.kind === 'transfer') transit.set(r.event + ':in', used);
    } else {
      const inbound = transit.get(r.event);
      if (r.kind === 'transfer_in' && inbound && inbound.reduce((n, x) => n + x.units, 0) === r.qty)
        layers.push(...inbound);
      else
        layers.push({
          source: r.event,
          at: r.at.toISOString(),
          units: r.qty,
          cost: r.kind !== 'transfer_in' && r.cost && r.cost > 0 ? r.cost : null,
        });
    }
  }
  return sites;
}
export async function fifoAt(
  tx: Prisma.TransactionClient,
  p: string,
  items: string[],
  cutoff: Date,
) {
  const entries = await tx.$queryRaw<
    Entry[]
  >`select b.id as key,m."eventKey" as event,m.kind,j.qty,j.closing,j.unit::float8 as cost,m."createdAt" as at from store_journal j join stock_movements m on m.id=j.movement and m."propertyId"=j.property_id join stock_balances b on b.id=m."balanceId" and b."propertyId"=j.property_id where j.property_id=${p} and j.item=any(${items}::text[]) and m."createdAt"<=${cutoff} order by j.seq`;
  const lots = replay(entries);
  // Opening costs may only fill previously unidentified layers of the same balance.
  const opening = await tx.$queryRaw<
    { key: string; cost: number; posted: Date }[]
  >`select distinct on (line->>'key') line->>'key' as key,(line->>'opening')::float8 as cost,(h.body->>'posted')::timestamptz posted from hotel_count_history h cross join lateral jsonb_array_elements(h.body->'lines') line where h.property_id=${p} and h.kind='Session' and h.body->>'state'='Posted' and h.body->>'process' in ('Count','Annual') and line?'opening' and (h.body->>'posted')::timestamptz<=${cutoff} and (line->>'item')=any(${items}::text[]) order by line->>'key',h.recorded desc`;
  for (const r of opening)
    for (const l of lots.get(r.key) ?? [])
      if (l.cost === null && l.source !== 'Unreconciled' && (!l.at || new Date(l.at) <= r.posted))
        l.cost = r.cost;
  return lots;
}
export function valueFifo(
  input: Layer[],
  book: number,
  delta: number,
  opening: number | undefined,
  purchase: number | undefined,
  inventory: boolean,
) {
  if (book < 0 || book + delta < 0) throw new BadRequestException('Check negative FIFO stock');
  const layers = input.map((l) => ({ ...l }));
  reconcile(layers, book);
  for (const l of layers) if (l.cost === null && opening) l.cost = opening;
  const changed =
    delta < 0
      ? take(layers, -delta)
      : delta
        ? [{ source: 'Incoming', at: '', units: delta, cost: purchase || null }]
        : [];
  if (delta > 0) layers.push(...changed);
  const relevant = inventory ? layers : changed;
  const sum = (a: Layer[]) => Math.round(a.reduce((n, r) => n + r.units * (r.cost ?? 0), 0));
  const missing = [...relevant, ...changed].some((l) => l.cost === null);
  const amount = sum(relevant),
    variance = sum(changed);
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(variance))
    throw new BadRequestException('FIFO valuation exceeds supported amount');
  return { layers: relevant, changed, amount, variance, missing };
}
