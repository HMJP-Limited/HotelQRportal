import { buildLine } from './policy';
import { basketQuote } from './pilot29';
export type Ticket = {
  id: string;
  orderId: string;
  number: string;
  station: string;
  revision: number;
  status: string;
  createdAt: string;
  ackAt: string | null;
  delivery: string;
  reminders: number;
  canAct: boolean;
  delta: { item: string; quantity: number }[];
};
export function ticketTarget(event: string) {
  return /^(?:amended|cancelled):([a-f0-9-]{36})$/.exec(event)?.[1];
}
export function conflictDraft(body: any, menu: any, count: string) {
  if (
    !['cash_on_delivery', 'manual_transfer', 'manual_pos'].includes(body.payment.method) ||
    Object.keys(body.payment).length !== 1 ||
    body.waiverReason
  )
    throw Error('Review this payment online');
  const items = body.items.map((line: any) => {
    const product = menu.items.find((p: any) => p.id === line.outletMenuItemId);
    if (!product) throw Error('Product unavailable. Review the basket with your supervisor.');
    const choices = line.selectedModifiers ?? [];
    const { entry } = buildLine(
      product,
      Object.fromEntries(choices.map((c: any) => [c.optionId, c.qty])),
      line.quantity,
      line.notes ?? '',
    );
    if (
      entry.selectedModifiers.length !== choices.length ||
      choices.some(
        (c: any) =>
          !entry.selectedModifiers.some(
            (s) => s.groupId === c.groupId && s.optionId === c.optionId && s.qty === c.qty,
          ),
      )
    )
      throw Error('Modifier changed. Review this order.');
    return { ...line, unitPriceMinor: entry.unitPriceMinor };
  });
  const quote = basketQuote(
    menu,
    body.destination.kind + '/',
    items.map((entry: any) => ({ entry })),
    count,
    null,
    true,
  );
  if (!quote.valid || quote.unavailable)
    throw Error('Check availability and enter a count from 1 to 99');
  return {
    outletId: body.outletId,
    destination: body.destination,
    items,
    payment: body.payment,
    pricingRevision: menu.pricingRevision,
    ...quote.input,
  };
}
export function currencyRows(rows: Record<string, unknown>[]) {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) =>
        k.endsWith('Minor') && typeof v === 'number'
          ? [k.slice(0, -5), (v / 100).toFixed(2)]
          : [
              k.endsWith('Minor') ? k.slice(0, -5) : k,
              typeof v === 'object' && v !== null ? JSON.stringify(v) : v,
            ],
      ),
    ),
  );
}
export function reconciliation(rows: any[]) {
  const totals = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const group = totals.get(r.currency) ?? {
      net: 0,
      settled: 0,
      open: 0,
      posted: 0,
      adjusted: 0,
      internal: 0,
      waived: 0,
      unknown: 0,
      trays: 0,
      people: 0,
    };
    group.net! += r.chargeMinor;
    group[r.settlement]! += r.chargeMinor;
    if (r.waivedMinor == null) group.unknown!++;
    else group.waived! += r.waivedMinor;
    if (r.chargeMinor && r.unit) group[r.unit === 'tray' ? 'trays' : 'people']! += r.units;
    totals.set(r.currency, group);
  }
  return [...totals];
}
