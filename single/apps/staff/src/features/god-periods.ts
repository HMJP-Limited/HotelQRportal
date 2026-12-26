import {
  CalendarRange,
  CalendarDays,
  CalendarClock,
  ChartPie,
  CalendarCheck,
  History,
} from 'lucide-react';
export const godPeriods = [
  { id: 'week', label: 'Current week', period: 'This week', icon: CalendarDays },
  { id: 'month', label: 'Current month', period: 'This month', icon: CalendarRange },
  { id: 'quarter', label: 'Current quarter', period: 'This quarter', icon: ChartPie },
  { id: 'half', label: 'Current half-year', period: 'Half year', icon: CalendarClock },
  { id: 'year', label: 'Current year', period: 'This year', icon: CalendarCheck },
  { id: 'all', label: 'All time', period: 'All time', icon: History },
];
export const godPeriod = (id: unknown) => godPeriods.find((g) => g.id === id);

export function interval(day: string, kind: string, fiscal = 1) {
  const d = new Date(day + 'T00:00Z'),
    m = d.getUTCMonth(),
    y = d.getUTCFullYear();
  let a = +d,
    b = a + 86400000;
  if (kind === 'Yesterday') {
    b = a;
    a -= 86400000;
  }
  if (kind === 'This week') {
    a -= ((d.getUTCDay() + 6) % 7) * 86400000;
    b = a + 7 * 86400000;
  }
  const months = (
    {
      'This month': 1,
      'This quarter': 3,
      'Half year': 6,
      'This year': 12,
      'Financial year': 12,
    } as Record<string, number>
  )[kind];
  if (months) {
    const start =
      kind === 'Financial year' ? fiscal - 1 - (m < fiscal - 1 ? 12 : 0) : m - (m % months);
    a = Date.UTC(y, start, 1);
    b = Date.UTC(y, start + months, 1);
  }
  return {
    from: new Date(a).toISOString().slice(0, 16),
    to: new Date(b).toISOString().slice(0, 16),
  };
}
