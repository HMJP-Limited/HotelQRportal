import { documentPdf, type Report } from '../../desktop/summary-document.js';
import type { Daily } from './daily.js';
import { figures, formats, type Amounts } from './service-reports.js';
import { stationName } from './types.js';

export function kitchenReport(d: Daily, operator: string, mode: string, site: string): Report {
  const transactions = d.transactions ?? [];
  const currency = transactions[0]?.currency ?? 'NGN';
  if (transactions.some((t) => t.currency && t.currency !== currency))
    throw Error('Choose a period with one currency.');
  const sales = transactions.filter((t) => !t.executive);
  const sum = (key: keyof Amounts) => sales.reduce((n, t) => n + t[key], 0);
  const items = new Map<string, Report['items'][number]>();
  for (const t of transactions)
    for (const l of t.lines) {
      if (l.removed) continue;
      const key = JSON.stringify([l.name, t.executive]);
      const i = items.get(key) ?? { name: l.name, qty: 0, amount: 0, executive: t.executive };
      i.qty += l.qty;
      i.amount += l.total;
      items.set(key, i);
    }
  const executive = transactions.filter((t) => t.executive).reduce((n, t) => n + t.total, 0);
  const incoming = transactions.filter((t) => t.incoming);
  const directBreakfast = sales.filter(
    (t) => !t.incoming && d.breakfast?.charges.some((c) => c.number === t.number),
  );
  const flows = new Map<string, NonNullable<Report['splitFlows']>[number]>();
  for (const t of incoming) {
    if (t.lines.every((i) => i.removed)) continue;
    const f = flows.get(t.origin) ?? {
      incoming: true,
      outlet: t.origin,
      orders: 0,
      sales: 0,
      executive: 0,
      due: 0,
    };
    f.orders++;
    f[t.executive ? 'executive' : 'sales'] += t.total;
    f.due += t.due;
    flows.set(t.origin, f);
  }
  return {
    property: d.property,
    outlet: d.outlet,
    outletId: site,
    logo: d.logo,
    design: d.design,
    style: d.style,
    operator,
    paper: d.paper,
    zone: d.zone,
    issued: d.issued,
    currency,
    from: d.from ?? d.issued,
    to: d.to ?? d.issued,
    reportDate: d.from ? undefined : d.day,
    timed: !!d.shiftLabel,
    kind: 'X',
    scope: [mode, d.shiftLabel, d.kitchen, d.station && stationName(d.station)]
      .filter(Boolean)
      .join(' / '),
    title: 'Kitchen daily summary',
    daily: {
      incoming: incoming.reduce((n, t) => n + (t.executive ? 0 : t.total), 0),
      incomingVat: incoming.reduce((n, t) => n + (t.executive ? 0 : t.vat), 0),
      service: sales.reduce((n, t) => n + (t.incoming ? 0 : t.service), 0),
      breakfast: directBreakfast.reduce((n, t) => n + t.total - t.service, 0),
      showBreakfast: !!d.breakfast,
    },
    splitFlows: [...flows.values()],
    kitchenData: {
      executive,
      tip: sum('tip'),
      subtotal: sum('items'),
      direct: sales.filter((t) => !t.split).reduce((n, t) => n + t.total, 0),
      local: sales.filter((t) => t.split && !t.incoming).reduce((n, t) => n + t.total, 0),
      incoming: sales.filter((t) => t.incoming).reduce((n, t) => n + t.total, 0),
      stages: d.stages,
      open: d.items.reduce((n, i) => n + i.units - i.ready - i.archived, 0),
      ready: d.items.reduce((n, i) => n + i.ready, 0),
      archived: d.items.reduce((n, i) => n + i.archived, 0),
      production:
        mode === formats[0] || mode === formats[1]
          ? d.items.map(
              (i) =>
                i.name +
                ' · ' +
                stationName(i.station) +
                ' · ' +
                i.units +
                ' ordered / ' +
                i.ready +
                ' ready / ' +
                (i.units - i.ready - i.archived) +
                ' open / ' +
                i.removed +
                ' removed / ' +
                i.archived +
                ' archived / ' +
                i.incoming +
                ' incoming / ' +
                i.executive +
                ' executive',
            )
          : [],
    },
    totals: {
      orders: d.tickets,
      cancelled: transactions.filter((t) => t.lines.every((l) => l.removed)).length,
      sales: sum('total'),
      vat: sum('vat'),
      service: sum('service'),
      credits: sum('credit'),
      outstanding: sum('due'),
      cash: 0,
      transfer: 0,
      terminal: 0,
      online: 0,
      room: 0,
      payout: 0,
      refunded: 0,
      net: sum('total') - sum('due'),
    },
    receipts: [],
    items: [...items.values()],
    bills: transactions.map((t) => ({
      number: t.number,
      dailyNumber: t.dailyNumber,
      at: t.placed,
      amount: t.total,
      due: t.due,
      status: t.lines.every((i) => i.removed) ? 'cancelled' : t.stage,
      method: t.executive ? 'owner_internal' : undefined,
      paidAt: t.paidAt,
      postedAt: t.postedAt,
      clockState: t.clockState,
      split: t.split,
      splitSource: t.origin,
      kitchenDetails: {
        items: t.items,
        vat: t.vat,
        service: t.service,
        tip: t.tip,
        credit: t.credit,
        total: t.total,
        due: t.due,
        lines: mode === formats[4] || mode === formats[0] ? t.lines : [],
      },
    })),
  };
}

export async function kitchenPdf(
  d: Daily,
  operator: string,
  mode: string,
  site: string,
  paper: string,
) {
  if (mode === formats[5]) {
    const { caption, metrics, rows, header } = figures(d, mode);
    const line = (text: string, strong = false) => ({ text, strong, center: false });
    return documentPdf(
      {
        property: d.property,
        logo: d.logo,
        design: d.design,
        style: d.style,
        operator,
        paper,
        zone: d.zone,
        issued: d.issued,
        day: d.day,
        through: d.through,
        printShifts: d.shiftLabel && d.from && d.to ? [{ from: d.from, to: d.to }] : undefined,
        breakfast: [
          {
            title: d.outlet,
            lines: [
              line(caption),
              ...(d.shiftLabel
                ? [
                    line(d.shiftLabel, true),
                    line(
                      'Meal counts and availability cover service dates. Charges use the selected shift.',
                    ),
                  ]
                : []),
            ],
          },
          {
            title: 'MEALS AND RECEIPTS',
            lines: rows.flatMap((row) => [
              line(row[0]!, true),
              ...row.slice(1).flatMap((v, i) => (v ? [line(header[i + 1] + '   ' + v)] : [])),
            ]),
          },
          {
            title: 'TOTALS',
            lines: metrics.map(([label, value]) => line(label + '   ' + value, true)),
          },
        ],
      },
      'main',
      paper,
    );
  }
  return documentPdf(
    kitchenReport(d, operator, mode, site),
    mode === formats[0]
      ? 'full'
      : mode === formats[1]
        ? 'main'
        : mode === formats[3]
          ? 'items'
          : 'orders',
    paper,
  );
}
