import {
  eligibleCharge,
  resolveCharge,
  orderTotals,
  type PricingPolicy,
  type ChargeLine,
} from '../../../packages/contracts/src/pricing';

export function serviceQuote(
  policy: PricingPolicy | undefined,
  lines: ChargeLine[],
  count: string,
  exemption: string | null,
  canWaive: boolean,
) {
  const rate = policy?.unitRate;
  const applies = !!rate && eligibleCharge(rate, lines);
  const units = Number(count);
  const countOK = !applies || (/^\d{1,2}$/.test(count) && units >= 1 && units <= 99);
  const reason = canWaive ? exemption?.trim() : undefined;
  const valid =
    !!policy && countOK && (reason === undefined || (reason.length >= 5 && reason.length <= 200));
  const input = {
    ...(applies && countOK ? { serviceUnits: units } : {}),
    ...(reason ? { waiverReason: reason } : {}),
  };
  return {
    rate: applies ? rate : undefined,
    valid,
    canWaive,
    input,
    policy:
      policy && valid ? resolveCharge(policy, lines, input.serviceUnits, !!reason) : undefined,
  };
}

export function basketQuote(
  menu: any,
  dest: string,
  cart: { entry: { outletMenuItemId: string; unitPriceMinor: number; quantity: number } }[],
  count: string,
  exemption: string | null,
  online: boolean,
) {
  const pricing = dest.startsWith('room/') ? menu?.roomPricing : menu?.pricing;
  const items = new Map<string, any>(menu?.items?.map((r: any) => [r.id, r]));
  const lines = cart.map(({ entry }) => items.get(entry.outletMenuItemId));
  const unavailable = lines.some((l) => !l);
  const quote = serviceQuote(
    unavailable ? undefined : pricing,
    lines.map((item) => ({ menuSection: item?.menuSection, categoryId: item?.category?.id })),
    count,
    exemption,
    online && !!menu?.canWaive,
  );
  const totals = quote.policy
    ? orderTotals(
        cart.map(({ entry }) => ({ linePriceMinor: entry.quantity * entry.unitPriceMinor })),
        quote.policy,
      )
    : null;
  return { ...quote, unavailable, totals };
}
export type ChargeControl = ReturnType<typeof serviceQuote>;
export function csvRows(rows: Record<string, unknown>[]) {
  const fields = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (v: unknown) => {
    const raw = String(v ?? '');
    return '"' + (/^[\s]*[=+@-]/.test(raw) ? "'" : '') + raw.replaceAll('"', '""') + '"';
  };
  return [fields, ...rows.map((row) => fields.map((k) => row[k]))]
    .map((r) => r.map(escape).join(','))
    .join('\r\n');
}
