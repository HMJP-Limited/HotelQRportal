export type Demand = {
  units: number;
  waste: number;
  counted: number;
  recent: number;
  peak: number;
  changes: number;
};
export function planStock(
  free: number,
  rule: { minimum: number; target: number; pack: number } | undefined,
  usage: Demand | undefined,
  expiry: { days: number; units: number }[],
) {
  const units = usage?.units ?? 0,
    recent = usage?.recent ?? 0;
  const daily = Math.max(0, recent / 14 + (units - recent) / 46);
  const pack = rule?.pack || 1;
  const trigger = Math.max(rule?.minimum ?? 0, Math.ceil(daily * 7));
  const target = Math.max(rule?.target ?? 0, Math.ceil(daily * 14));
  const reorder = free <= trigger ? Math.ceil(Math.max(0, target - free) / pack) * pack : 0;
  const risks: string[] = [];
  if ((usage?.peak || 0) > Math.max(3, daily * 4)) risks.push('Large issue');
  if (usage?.changes) risks.push('Count or adjustment');
  if ((usage?.waste || 0) > 0) risks.push('Waste');
  if (free <= 0) risks.push('Empty');
  const batches = expiry.filter((e) => e.units > 0).sort((a, b) => a.days - b.days);
  let prior = 0,
    atRisk = 0;
  for (const b of batches) {
    if (b.days < 0) {
      atRisk += b.units;
      continue;
    }
    const capacity = Math.max(0, Math.floor(daily * (b.days + 1)) - prior);
    const sold = Math.min(capacity, b.units);
    atRisk += b.units - sold;
    prior += sold;
  }
  if (atRisk) risks.push('Expiry risk');
  return {
    units,
    recent,
    free,
    cover: daily ? Math.floor(free / daily) : null,
    reorder,
    pack,
    atRisk,
    expires: batches[0]?.days ?? null,
    waste: usage?.waste || 0,
    variance: usage?.counted || 0,
    risks,
  };
}
