import { reportSections } from './breakfast-summary.js';

import type { Board } from './breakfast.js';

type Counts = Record<
  | 'occupied'
  | 'vacant'
  | 'guests'
  | 'waiting'
  | 'pending'
  | 'ready'
  | 'requested'
  | 'served'
  | 'declined'
  | 'missed'
  | 'dineIn'
  | 'delivered'
  | 'deliveries'
  | 'units'
  | 'billed'
  | 'due',
  number
> &
  Partial<
    Record<
      | 'credits'
      | 'collected'
      | 'executiveMinor'
      | 'executiveOrders'
      | 'extraBreakfast'
      | 'extraProtein'
      | 'breakfastMinor'
      | 'proteinMinor'
      | 'deliveryMinor',
      number
    >
  >;
export type ExceptionsReport = Pick<
  Board,
  'propertyName' | 'paper' | 'zone' | 'reportOutlet' | 'style' | 'design' | 'logo'
> & {
  from: string;
  through: string;
  events: {
    day: string;
    room?: string;
    by: string;
    at: string;
    action: string;
    reason?: string;
    previous?: string;
    next?: string;
    positions?: number[];
  }[];
};
export type BreakfastPeriod = Pick<
  Board,
  'propertyName' | 'paper' | 'zone' | 'reportOutlet' | 'style' | 'design' | 'logo'
> & {
  from: string;
  through: string;
  calendarDays: number;
  financial?: boolean;
  totals: Counts & { automatic?: number; approved?: number; rejected?: number };
  days: (Counts & { day: string })[];
  meals: { name: string; count: number }[];
  methods: { method: string; billed: number; due: number }[];
};
export async function breakfastPdf(
  data: Board | ExceptionsReport | (BreakfastPeriod & { title: string }),
  staff: string,
) {
  const day = 'day' in data ? data.day : data.from + ' to ' + data.through;
  if ('rights' in data && !data.rights.reports)
    throw Error('Breakfast reports permission required.');
  if ('rights' in data) {
    const { documentPdf } = await import('./summary-document.js');
    return documentPdf(
      {
        breakfast: reportSections(data, staff).slice(1),
        day: data.day,
        reportId: data.reportId,
        property: data.propertyName,
        operator: staff,
        paper: data.paper,
        zone: data.zone,
        issued: new Date().toISOString(),
        style: data.style,
        logo: data.logo,
        design: data.design,
      },
      'main',
    );
  }
  const { documentPdf } = await import('./summary-document.js');
  const [header, ...groups] = reportSections(data, staff);
  return documentPdf(
    {
      kind: 'X',
      title: header?.lines[1]?.text ?? 'Breakfast report',
      property: data.propertyName,
      style: data.style,
      design: data.design,
      logo: data.logo,
      operator: staff,
      paper: data.paper,
      zone: data.zone,
      issued: new Date().toISOString(),
      outlet: 'Breakfast',
      reportDate: data.from,
      stationLines: [day, ...groups.flatMap((g) => [g.title, ...g.lines.map((l) => l.text)])],
    },
    'main',
  );
}
