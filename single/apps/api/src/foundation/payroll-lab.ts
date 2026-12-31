import { amount, type Data, requireThat } from './model.js';
import { payslip, money, type Entry } from './pay-engine.js';
export function estimate(rows: Entry[], v: Data) {
  requireThat(
    /^\d{4}-(0[1-9]|1[0-2])$/.test(v.period) && ['Gross', 'Net'].includes(v.target),
    'Check payroll month and target',
  );
  const goal = amount(v.value);
  const base: Data = payslip(rows, v.employee, v.period);
  const test = (bonus: number): Data =>
    payslip(
      [
        {
          id: 'simulation',
          kind: 'Adjustment',
          fields: {
            employee: v.employee,
            period: v.period,
            value: money(bonus),
            category: 'Bonus',
          },
        },
        ...rows,
      ],
      v.employee,
      v.period,
    );
  const metric = v.target.toLowerCase();
  requireThat(
    goal >= amount(base[metric]) && goal <= 100000000000,
    'Enter a target above approved earnings, up to one billion NGN',
  );
  let low = 0,
    high = goal - amount(base[metric]);
  while (amount(test(high)[metric]) < goal && high < 400000000000) high *= 2;
  requireThat(amount(test(high)[metric]) >= goal, 'Target cannot be reached under current policy');
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (amount(test(mid)[metric]) >= goal) high = mid;
    else low = mid + 1;
  }
  const result = test(low);
  return {
    additionalBonus: money(low),
    gross: result.gross,
    paye: result.paye,
    deductions: result.deductions,
    net: result.net,
    employerCost: result.employerCost,
  };
}
type Run = Entry & { lines?: { employee: string; number: string; details: Data }[] };
export function changes(runs: Run[]) {
  return runs
    .flatMap((run) => {
      const period = run.fields.period;
      const previous = runs
        .filter((t) => t.fields.period < period)
        .sort((a, b) => b.fields.period.localeCompare(a.fields.period))[0];
      return (run.lines ?? []).map((x) => {
        const d = x.details,
          prior = previous?.lines?.find((y) => y.employee === x.employee)?.details.net;
        const delta = amount(d.net) - amount(prior ?? '0');
        return {
          period,
          staff: x.number,
          prior: prior ?? '—',
          net: d.net,
          change: prior ? money(delta) : '—',
          review:
            [
              !prior ? 'First period' : '',
              prior && Math.abs(delta) * 5 > amount(prior) ? 'Over 20% change' : '',
              +d.deductions * 2 > +d.gross ? 'High deductions' : '',
              +d.net === 0 ? 'Zero net' : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'Within thresholds',
        };
      });
    })
    .sort((a, b) => b.period.localeCompare(a.period));
}
