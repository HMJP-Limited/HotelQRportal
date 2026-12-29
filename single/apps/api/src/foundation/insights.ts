import { amount, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';
import { duties } from './rota.js';
import type { Sheet } from './workforce-board.js';
export function insights(
  rows: Entry[],
  runs: (Entry & { lines?: { employee: string; details: Data }[] })[],
  today: string,
  leadership: boolean,
  team: string[],
  store: boolean,
) {
  const sheets: Sheet[] = [];
  const add = (title: string, data: Data[]) => sheets.push({ area: 'Insights', title, rows: data });
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7),
  );
  if (leadership) {
    const jobs = rows.filter((x) => x.kind === 'Contract').map((x) => x.fields);
    const exits = rows.filter((x) => x.kind === 'Exit').map((x) => x.fields);
    const threshold = rows.find((x) => x.kind === 'LabourLimit')?.fields.percent;
    const trend = months.map((period) => {
      const end =
        period === months[0]
          ? today
          : new Date(Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0))
              .toISOString()
              .slice(0, 10);
      const active = new Set(
        jobs
          .filter(
            (j) =>
              j.start <= end &&
              (!j.end || j.end.slice(0, 7) > period || j.end >= end) &&
              !exits.some((e) => e.employee === j.employee && e.day <= end),
          )
          .map((j) => j.employee),
      );
      const lines = runs.filter((r) => r.fields.period === period).flatMap((r) => r.lines ?? []);
      const enough = new Set(lines.map((l) => l.employee)).size >= 5;
      const cost = lines.reduce((s, x) => s + amount(x.details.employerCost), 0);
      const revenue = rows.find((x) => x.kind === 'CostBase' && x.fields.period === period)?.fields
        .value;
      const share =
        enough && revenue && amount(revenue) > 0 ? (100 * cost) / amount(revenue) : undefined;
      return {
        period,
        active: String(active.size),
        contractsStarted: String(
          jobs.filter((j) => j.start.startsWith(period) && j.start <= end).length,
        ),
        exits: String(exits.filter((x) => x.day.startsWith(period) && x.day <= end).length),
        employerCost: enough ? money(cost) : '—',
        labourShare: share === undefined ? '—' : share.toFixed(1) + '%',
        review:
          share === undefined
            ? 'Check coverage'
            : threshold === undefined
              ? 'No target'
              : share > +threshold
                ? 'Above target'
                : 'Within target',
      };
    });
    add('Rolling year · reconciled costs for groups of five or more', trend);
    const recent = trend.slice(1, 4);
    if (recent.every((x) => x.employerCost !== '—'))
      add('Monthly cost outlook · three prior months, simple average', [
        {
          asOf: today,
          forecastNGN: money(
            Math.round(recent.reduce((n, x) => n + amount(x.employerCost), 0) / 3),
          ),
        },
      ]);
  }
  if (team.length) {
    const shifts = duties(rows).filter((x) => team.includes(x.employee));
    const logs = rows.filter((x) => x.kind === 'Time' && team.includes(x.fields.employee));
    add(
      'Direct reports · planned duties and approved attendance',
      months.map((period) => ({
        period,
        team: String(team.length),
        duties: String(shifts.filter((x) => x.arrival.startsWith(period)).length),
        attendanceRecords: String(logs.filter((x) => x.fields.arrival.startsWith(period)).length),
      })),
    );
  }
  if (store) {
    const custody = rows.filter((x) => x.kind === 'Custody').map((x) => x.fields);
    add(
      'Hotel equipment · aggregate custody, no employee details',
      [...new Set(custody.map((x) => x.assetType))].map((assetType) => {
        const events = custody.filter((x) => x.assetType === assetType);
        const issued = events.filter((x) => x.movement === 'Issue').length;
        return {
          assetType,
          issued: String(issued),
          returned: String(events.length - issued),
          outstanding: String(2 * issued - events.length),
        };
      }),
    );
  }
  return sheets;
}
