export type DeliveryStop = {
  claimedByStaff?: string | null;
  recommendedForCurrentRunner?: boolean;
  routeRank?: number;
};
export function nextStops<T extends DeliveryStop>(tickets: T[], actor: string) {
  const mine = tickets.filter((t) => t.claimedByStaff === actor);
  return (
    mine.length ? mine : tickets.filter((t) => !t.claimedByStaff && t.recommendedForCurrentRunner)
  )
    .sort((a, b) => (a.routeRank ?? Infinity) - (b.routeRank ?? Infinity))
    .slice(0, 4);
}
export function tillLayout(
  width: number,
  height: number,
  scale: number,
  split: boolean,
  compact: boolean,
  pos: boolean,
) {
  const landscape = split && width > height && width >= 840 && scale <= 1.15;
  const side = landscape ? Math.min(320, Math.floor(width * 0.32)) : 300;
  const usable = split ? width - side - 30 : width - 18;
  const columns = compact
    ? 1
    : Math.max(
        1,
        Math.min(
          pos ? 6 : 5,
          Math.floor(usable / ((landscape ? 144 : pos ? 150 : 166) * Math.max(1, scale))),
        ),
      );
  const rows = Math.max(1, Math.floor((height - 290) / 114));
  return {
    side,
    columns,
    landscape,
    photoHeight: landscape
      ? Math.max(32, Math.min(68, Math.floor((height - 290) / rows) - 89))
      : 43,
  };
}
export function recordSales(history: string[][], items: string[]) {
  return [Array.from(new Set(items)), ...history].slice(0, 50);
}
export function popular(history: string[][]) {
  const scores = new Map<string, number>();
  history.forEach((row) => row.forEach((id) => scores.set(id, (scores.get(id) || 0) + 1)));
  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key]) => key);
}
export function workSummary(tickets: { status: string; placedAt?: string }[], now: number) {
  const stages = new Map<string, number>();
  let oldest = 0;
  for (const t of tickets) {
    stages.set(t.status, (stages.get(t.status) ?? 0) + 1);
    const delta = now - Date.parse(t.placedAt || '');
    if (delta > oldest) oldest = delta;
  }
  return { stages: [...stages], oldest: Math.floor(oldest / 60000) };
}
export function overlappingCounts<
  T extends { id: string; quantity: number; source: string; expected: number; revision: number },
>(local: T[], remote: T[]) {
  const byId = new Map(local.map((r) => [r.id, r]));
  return remote.flatMap<[T, T]>((r) => {
    const l = byId.get(r.id);
    return l &&
      (r.quantity !== l.quantity ||
        r.source !== l.source ||
        r.expected !== l.expected ||
        r.revision !== l.revision)
      ? [[l, r]]
      : [];
  });
}
