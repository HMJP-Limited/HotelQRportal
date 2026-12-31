export type Rates = {
  base: number;
  next: number;
  months: number;
  headcount: number;
  addition: number;
  deduction: number;
};
export function project(r: Rates) {
  if (
    Object.values(r).some((v) => !Number.isSafeInteger(v) || v < 0) ||
    r.months > 120 ||
    r.headcount < 1 ||
    r.headcount > 100000 ||
    r.deduction > r.next + r.addition
  )
    throw Error('Check amounts, months and staff count');
  const gross = r.next + r.addition;
  const monthly = gross - r.deduction;
  const adjustment = (monthly - r.base) * r.months;
  const totals = {
    gross,
    monthly,
    adjustment,
    budget: gross * r.headcount,
    annual: gross * r.headcount * 12,
    delta: (monthly - r.base) * r.headcount,
  };
  if (!Object.values(totals).every(Number.isSafeInteger)) throw Error('Reduce amounts');
  return totals;
}
