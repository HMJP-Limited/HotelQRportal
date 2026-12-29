import { amount, type Data } from './model.js';
import { type Entry, money } from './pay-engine.js';
export function output(v: Data, minutes: number) {
  const revenue = amount(v.value);
  const excess = Math.max(0, revenue - amount(v.budget));
  return {
    outlet: v.outlet,
    period: v.period,
    measure: v.measure,
    units: v.units,
    target: v.goalUnits,
    attainment: ((+v.units * 100) / +v.goalUnits).toFixed(1) + '%',
    perHour: minutes ? ((+v.units * 60) / minutes).toFixed(2) : 'No approved hours',
    sales: v.value,
    aboveTarget: money(excess),
    commissionProposal: money(
      Number((BigInt(excess) * BigInt(amount(v.percent)) + 5000n) / 10000n),
    ),
  };
}
export function operations(rows: Entry[], today: string) {
  const number = (id: string) =>
    rows.find((x) => x.kind === 'Employee' && x.id === id)?.fields.number ?? '—';
  const cases = rows.filter((x) => x.kind === 'LossCase').map((x) => x.fields);
  const services = rows.filter((x) => x.kind === 'ServiceLog').map((x) => x.fields);
  const laundry = new Map<string, number>();
  for (const v of services)
    if (v.serviceAction.startsWith('Laundry'))
      laundry.set(
        v.employee,
        (laundry.get(v.employee) ?? 0) +
          (v.serviceAction === 'Laundry sent' ? 1 : -1) * Number(v.units),
      );
  return [
    {
      area: 'Hospitality',
      title: 'Operational output · proposals require separate approval',
      rows: rows
        .filter((x) => x.kind === 'HotelOutput')
        .map(({ fields: v }) => {
          const minutes = rows
            .filter(
              (x) =>
                x.kind === 'Time' &&
                x.fields.employee === v.employee &&
                x.fields.outlet === v.outlet &&
                x.fields.arrival.startsWith(v.period),
            )
            .reduce(
              (s, { fields: f }) =>
                s +
                (Date.parse(f.departure + 'Z') - Date.parse(f.arrival + 'Z')) / 60000 -
                Number(f.breakMinutes),
              0,
            );
          return { staff: number(v.employee), ...output(v, minutes) };
        }),
    },
    {
      area: 'Hospitality',
      title: 'Laundry units outstanding',
      rows: [...laundry].map(([id, count]) => ({ staff: number(id), units: String(count) })),
    },
    {
      area: 'Hospitality',
      title: 'Variance investigations · no deductions',
      rows: cases
        .filter((v, i) => cases.findIndex((x) => x.caseRef === v.caseRef) === i)
        .map((v) => ({
          case: v.caseRef,
          staff: number(v.employee),
          outlet: v.outlet,
          type: v.lossType,
          value: v.value,
          owner: v.owner,
          due: v.deadline,
          state:
            v.investigation === 'Open' || v.investigation === 'Investigating'
              ? v.deadline < today
                ? 'Overdue'
                : v.investigation
              : v.investigation,
        })),
    },
  ];
}
