export function canSplit(r: any, cashier: boolean) {
  return cashier && r.paymentMethod === 'cash_on_delivery' && Number(r.dueMinor) > 0;
}
export function cashDay(days: any[], propertyId: string, outletId: string, currency: string) {
  const matches = days.filter(
    (d) =>
      d.status === 'open' &&
      d.propertyId === propertyId &&
      d.outletId === outletId &&
      d.currency === currency,
  );
  if (matches.length !== 1)
    throw Error('Open the matching business day for this outlet and currency first.');
  return matches[0].id;
}
export function consentKey(itemId: string, sub: any) {
  return JSON.stringify([itemId, sub.id, sub.name, [...(sub.allergenTags ?? [])].sort()]);
}
export function bill(rounds: any[]) {
  const total = rounds.reduce((sum, r) => sum + Number(r.totalMinor), 0);
  const due = rounds.reduce((sum, r) => sum + Number(r.dueMinor), 0);
  return { total, due, paid: total - due };
}
export function dateRange(from: string, to: string) {
  return (
    [from, to].every(
      (v) =>
        /^\d{4}-\d\d-\d\d$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v,
    ) && from <= to
  );
}
export function intentKey(path: string, body: any) {
  if (/\/manual-payments\/[^/]+\/confirm$/.test(path)) return 'manual:' + path;
  if (path.endsWith('/manager-action')) return 'correction:' + path;
  if (/\/till\/(collect|payout)$/.test(path)) return 'cash:' + path + ':' + body.orderId;
  if (/\/rounds\/[^/]+\/pay$/.test(path)) return 'split:' + path;
  return '';
}
export function sameIntent(a: any, b: any) {
  const sanitize = (v: any) => JSON.stringify({ ...v, requestId: undefined });
  return sanitize(a) === sanitize(b);
}
export function kitchenMatch(action: any, rows: any[], barOnly: boolean) {
  const t = rows.find((r) => r.id === action.ticket);
  if (!t || t.status !== action.before || t.revision !== action.revision) return false;
  const prefix = '/staff/orders/' + t.id + '/';
  if (action.item) {
    const i = t.items.find((r: any) => r.id === action.item);
    return (
      !!i &&
      i.status === action.itemBefore &&
      (!barOnly || i.outletMenuItem?.kitchenStation === 'bar') &&
      action.path === prefix + 'items/' + i.id + '/status' &&
      ['accepted', 'preparing'].includes(t.status) &&
      ['done', 'preparing'].includes(action.body.status)
    );
  }
  return (
    !barOnly &&
    ((action.path === prefix + 'accept' && t.status === 'placed') ||
      (action.path === prefix + 'status' &&
        ((t.status === 'accepted' && action.body.status === 'preparing') ||
          (t.status === 'preparing' && action.body.status === 'ready'))))
  );
}
