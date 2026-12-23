export function addStock(items: Record<string, number>, id: string, qty: string) {
  const total = (items[id] || 0) + Number(qty);
  return id && /^\d+$/.test(qty) && Number(qty) > 0 && total <= 1e6
    ? { ...items, [id]: total }
    : null;
}
export function validPeriod(from: string, end: string) {
  const day = (s: string) =>
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  return day(from) && day(end) && end >= from;
}
