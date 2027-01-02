import { movementLabels, type StockEntry } from '../../../api/src/reports/stock-entries.js';
import {
  splitSections,
  splitBreakdown,
  stockDetails,
  stockMovements,
  verificationStatement,
  isExecutive,
  itemCounts,
  itemMetrics,
  itemColumns,
  itemLabel,
} from './item-counts.js';
import {
  reportDay,
  reportPrintDates,
  type ReportShift,
} from '../../../api/src/reports/print-dates.js';
import { receiptPrintWidthMm, ReceiptPaperSchema, RECEIPT_PAPERS } from '@hotelqr/contracts';

type KitchenAmounts = {
  items: number;
  service: number;
  credit: number;
  vat: number;
  tip: number;
  due: number;
  total: number;
};
export type Report = {
  kitchenData?: {
    review?: { state: string; count: number; amount: number }[];
    executive: number;
    tip: number;
    subtotal: number;
    direct: number;
    local: number;
    incoming: number;
    stages: Record<string, number>;
    open: number;
    ready: number;
    archived: number;
    outlets: { name: string; orders: number; total: number; lines: [string, number][] }[];
    productionOnly: boolean;
    production: {
      name: string;
      station: string;
      units: number;
      ready: number;
      archived: number;
      removed: number;
      incoming: number;
      executive: number;
    }[];
  };

  daily?: {
    incoming: number;
    incomingVat: number;
    service: number;
    breakfast: number;
    showBreakfast: boolean;
    breakfastDate?: string;
  };
  splitFlows?: {
    incoming: boolean;
    outlet: string;
    orders: number;
    sales: number;
    executive: number;
    due: number;
  }[];
  verification?: string;
  lastShiftId?: string;
  title?: string;
  timed?: boolean;
  reportDate?: string;
  printShifts?: ReportShift[];
  printedAt?: string;
  offline?: { pending: number; rejected: number };
  logo?: string;
  style?: import('@hotelqr/contracts').PrintStyle;
  design?: string;
  preparedBy?: string;
  id?: string;
  kind: 'X' | 'Z';
  marked?: boolean;
  scope: string;
  property: string;
  outlet: string;
  outletId: string;
  operator?: string;
  zone: string;
  currency: string;
  paper: string;
  from: string;
  to: string;
  issued: string;
  totals: {
    covered?: number;
    review?: number;
    disputed?: number;
    waste?: number;
    orders: number;
    cancelled: number;
    sales: number;
    vat: number;
    service: number;
    credits: number;
    outstanding: number;
    cash: number;
    transfer: number;
    terminal: number;
    payroll?: number;
    online: number;
    room: number;
    payout: number;
    refunded: number;
    net: number;
  };
  unsoldItems?: Report['items'];
  items: {
    name: string;
    qty: number;
    amount: number;
    executive?: boolean;
    stock?: {
      entries?: StockEntry[];
      transferredIn?: number;
      transferredOut?: number;
      damages?: number;
      returns?: number;
      adjustments?: number;
      other?: number;
      netMovement?: number;
      sku: string;
      stockOutlet: string;
      before: number | null;
      added?: number | null;
      after: number | null;
    };
  }[];
  till?: { name: string; opening: number; expected: number; counted: number | null };
  bills: {
    kitchenDetails?: KitchenAmounts & {
      lines: (KitchenAmounts & { name: string; qty: number; removed: boolean })[];
    };
    paidAt?: string | null;
    postedAt?: string | null;
    clockState?: string;
    breakfast?: boolean;
    orderedBy?: string | null;
    orderedById?: string | null;
    splitSource?: string;
    splitSourceId?: string;
    counted?: boolean;
    originId?: string;
    originName?: string;
    split?: boolean;
    due?: number;
    destination?: string;
    method?: string;
    outlet?: string;
    number: string;
    dailyNumber?: string | null;
    at: string;
    amount: number;
    status: string;
  }[];
  receipts: {
    correctionOutlet?: string;
    number: string;
    dailyNumber?: string | null;
    at: string;
    method: string;
    amount: number;
  }[];
};
// Keep successful older reprint keys. Long configured-shift references need
// a stable compact key to fit the desktop printer contract.
export async function summaryPrintReference(
  reference: string,
  day: string,
  variant: ReportType,
): Promise<string> {
  const key = variant === 'full' ? reference : reference + '-' + variant;
  if (key.length <= 120) return key;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const digest = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return ['Summary', day.slice(0, 10), variant, digest].join('-');
}

export function billState(c: Report['bills'][number]) {
  if (c.method === 'owner_internal' || c.status.startsWith('Internal')) return 'Executive order';
  if (['cancelled', 'voided', 'expired'].includes(c.status) || c.due === undefined) return '';
  if (c.due > 0) return c.due < c.amount ? 'Partial' : 'Pending';
  return c.amount ? 'Paid' : 'No charge';
}

function billLabels(b: Report['bills'][number]) {
  return [
    billState(b),
    b.split ? 'Split from ' + (b.splitSource || 'unknown origin') : '',
    b.split && b.orderedBy ? 'Ordered by ' + b.orderedBy : '',
    b.breakfast ? 'Breakfast' : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .toUpperCase();
}
function paymentStamp(
  b: { paidAt?: string | null; postedAt?: string | null; clockState?: string },
  zone: string,
) {
  return b.paidAt
    ? (b.clockState === 'Partial' ? 'Partial · ' : '') + stamp(b.paidAt, zone)
    : b.postedAt
      ? 'Room posting · ' + stamp(b.postedAt, zone)
      : b.clockState === 'Paid'
        ? 'Unavailable'
        : (b.clockState ?? 'Unavailable');
}
export function stamp(s: string, zone: string) {
  return new Date(s).toLocaleString('en-GB', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
export function dailyBlocks(r: Report) {
  type Line = [string, number];
  const blocks: { title: string; lines: Line[]; total?: number; next?: boolean }[] = [];
  const d = r.daily,
    t = r.totals;
  if (!d) return blocks;
  const direct = t.sales - d.incoming;
  const executive =
    r.kitchenData?.executive ??
    (t.covered ?? 0) + (t.review ?? 0) + (t.waste ?? 0) + (t.disputed ?? 0);
  const outlets = r.kitchenData?.outlets;
  if (outlets) {
    for (const o of outlets)
      blocks.push({ title: o.name.toUpperCase() + ' SALES', lines: o.lines, total: o.total });
  } else {
    const own: Line[] = [];
    if (d.showBreakfast) {
      const day =
        d.breakfastDate &&
        new Date(d.breakfastDate + 'T00:00:00Z').toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        });
      own.push([day ? 'Breakfast · ' + day : 'Breakfast', d.breakfast]);
    }
    own.push(['Sales', direct - d.breakfast - d.service], ['Service Charge', d.service]);
    blocks.push({ title: 'MY SALES', total: direct, lines: own });
    for (const incoming of [true, false]) {
      const lines: Line[] = [];
      let total = 0;
      for (const g of r.splitFlows ?? []) {
        if (g.incoming !== incoming) continue;
        // Outstanding is already included in sales. Executive value is for split tracking only.
        total += g.sales + g.executive;
        const name = (incoming ? 'From ' : 'To ') + g.outlet + ' (' + g.orders + ')';
        lines.push([name + ' · Sales', g.sales]);
        if (g.executive) lines.push([name + ' · Executive', g.executive]);
        if (g.due) lines.push([name + ' · Due', g.due]);
      }
      blocks.push({ title: (incoming ? 'INCOMING' : 'OUTGOING') + ' SPLIT ORDERS', lines, total });
    }
  }
  blocks.push({
    title: 'EXECUTIVE ORDERS',
    lines: r.bills
      .filter(isExecutive)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .map((b) => [
        [
          b.number,
          b.dailyNumber,
          b.outlet,
          stamp(b.at, r.zone),
          b.status,
          b.paidAt ? 'Paid ' + paymentStamp(b, r.zone) : null,
        ]
          .filter(Boolean)
          .join(' · '),
        b.amount,
      ]),
  });
  blocks.push(
    {
      next: true,
      title: outlets ? 'OUTLET SALES' : r.outlet.toUpperCase() + ' TOTAL SALES',
      total: t.sales,
      lines: outlets
        ? outlets.map((o): Line => [o.name, o.total])
        : [
            ['MY SALES TOTAL', direct],
            ['INCOMING SALES TOTAL', d.incoming],
          ],
    },
    {
      title: 'VAT REPORT',
      lines: outlets
        ? [['VAT on orders', t.vat]]
        : [
            ['My sales VAT', t.vat - d.incomingVat],
            ['Incoming VAT', d.incomingVat],
            ['VAT on orders', t.vat],
          ],
    },
    {
      title: 'SALES + EXECUTIVE ORDERS',
      lines: [
        ['Sales', t.sales],
        ...fields(r).filter(
          ([n]) => n.startsWith('Executive ') || (r.kitchenData && ['Tips', 'Settled'].includes(n)),
        ),
        ['Combined value', t.sales + executive],
        ['Credits applied', t.credits],
        ['Outstanding', t.outstanding],
      ],
    },
  );
  return blocks;
}
export function fields(r: Report): [string, number][] {
  const t = r.totals,
    d = r.till;
  return [
    ['Total sales', t.sales],
    ['VAT on orders', t.vat],
    ['Service charge', t.service],
    ['Credits applied', t.credits],
    ['Outstanding', t.outstanding],
    ...(r.kitchenData
      ? ([
          ['Direct', r.kitchenData.direct],
          ['Local split share', r.kitchenData.local],
          ['Incoming split', r.kitchenData.incoming],
          ['Items', r.kitchenData.subtotal],
          ['Tips', r.kitchenData.tip],
          ['Settled', t.net],
          ['Executive orders', r.kitchenData.executive],
          ['Sales + executive', t.sales + r.kitchenData.executive],
        ] as [string, number][])
      : []),
    ...([
      ['Executive covered', t.covered],
      ['Executive pending', t.review],
      ['Executive disputed', t.disputed],
      ['Executive waste', t.waste],
    ].filter((r) => r[1]) as [string, number][]),
    ['Cash collected', t.cash],
    ['Bank transfers', t.transfer],
    ['POS terminals', t.terminal],
    ['Online', t.online],
    ...(t.payroll ? [['Salary deductions (non-cash)', t.payroll] as [string, number]] : []),
    ['Room postings', t.room],
    ['Cash paid out', t.payout],
    ['Refunds on captures', t.refunded],
    ['Net collected', t.net],
    ...(r.offline
      ? ([
          ['Unverified', r.offline.pending],
          ['Rejected', r.offline.rejected],
        ] as [string, number][])
      : []),
    ...(d
      ? ([
          ['Opening float', d.opening],
          ['Expected cash', d.expected],
          ...(d.counted != null
            ? [
                ['Cash counted', d.counted],
                ['Variance', d.counted - d.expected],
              ]
            : []),
        ] as [string, number][])
      : []),
  ];
}
export function period(r: Report) {
  if (r.timed) return stamp(r.from, r.zone) + ' – ' + stamp(r.to, r.zone) + ' (end excluded)';
  return stamp(r.from, r.zone) + ' – ' + stamp(new Date(+new Date(r.to) - 1).toISOString(), r.zone);
}
export function heading(r: Report) {
  return (
    (r.marked ? 'REPRINT ' : '') +
    (r.kind === 'Z' ? 'Z · Final' : 'X · Interim') +
    ' · ' +
    ({
      mine: 'My activity',
      mine_all: 'My activity',
      shift: 'Till shift',
      staff_shift: 'Staff shift',
      day: 'Business day',
      hotel: 'Hotel',
      outlet: 'Outlet',
    }[r.scope] ?? r.scope)
  );
}
function summaryDates(r: Report) {
  const selectedShift = r.timed || r.scope === 'shift';
  const day = r.reportDate ?? reportDay(r.from, r.zone);
  return reportPrintDates({
    zone: r.zone,
    day,
    printedAt: r.printedAt,
    through: r.reportDate || selectedShift ? day : reportDay(Date.parse(r.to) - 1, r.zone),
    shifts: r.printShifts ?? (selectedShift ? [{ from: r.from, to: r.to }] : []),
  });
}
export async function sheet(r: Report, extra: (string | number)[][] = []) {
  const { lines, totals } = itemCounts(r.items);
  const rows = [
    [r.title ?? 'Daily summary'],
    [r.property, heading(r), r.outlet, r.operator ?? ''],
    ...summaryDates(r),
    ['Time zone', r.zone, r.currency],
    ['Issued', stamp(r.issued, r.zone), r.id ?? ''],
    ['Orders', r.totals.orders],
    ['Cancelled or void', r.totals.cancelled],
    ...splitSections(r.bills).flatMap((g) => [
      [g.title],
      ...g.rows.map((row) => [row.label, row.value / 100]),
    ]),
    ...dailyBlocks(r).flatMap((b) => [
      [b.title, b.total === undefined ? '' : r.currency],
      ...b.lines.map(([n, v]) => [n, v / 100]),
      ...(b.total === undefined ? [] : [['TOTAL', b.total / 100]]),
    ]),
    ...fields(r).map(([k, v]) => [k, v / 100]),
    [],
    [
      'Item',
      'Sales value',
      ...itemColumns,
      'Executive value',
      'Stock outlet',
      'SKU',
      'Transfer in (included in ADDED)',
      'Returns',
      'Transfer out',
      'Damage',
      'Adjustments',
      'Other outlet movement',
    ],
    ...lines.map((i) => [
      i.name,
      i.sales / 100,
      i.regular,
      i.executive,
      i.total,
      i.stock?.before ?? '',
      i.stock?.added ?? '',
      i.stock?.after ?? '',
      '',
      i.internal / 100,
      i.stock?.stockOutlet ?? '',
      i.stock?.sku ?? '',
      i.stock?.transferredIn ?? '',
      i.stock?.returns ?? '',
      i.stock?.transferredOut ?? '',
      i.stock?.damages ?? '',
      i.stock?.adjustments ?? '',
      i.stock?.other ?? '',
    ]),
    [
      'All items',
      totals.sales / 100,
      totals.regular,
      totals.executive,
      totals.total,
      '',
      '',
      '',
      '',
      totals.internal / 100,
    ],
    [],
    [
      'Order',
      'Local time',
      'Status',
      'Net sale',
      'Paid time',
      'Record ID',
      'Labels',
      'Executive value',
      'Outstanding',
    ],
    ...r.bills.map((b) => [
      b.number,
      stamp(b.at, r.zone),
      b.status,
      isExecutive(b) ? 0 : b.amount / 100,
      paymentStamp(b, r.zone),
      b.dailyNumber ?? '',
      billLabels(b),
      isExecutive(b) ? b.amount / 100 : 0,
      b.due === undefined ? '' : b.due / 100,
    ]),
    [],
    ['Payment for', 'Local time', 'Method', 'Amount', 'Record ID'],
    ...r.receipts.map((c) => [
      c.number,
      stamp(c.at, r.zone),
      c.method,
      c.amount / 100,
      c.dailyNumber ?? '',
    ]),
  ];
  const movementRows = lines.flatMap((line) =>
    (line.stock?.entries ?? []).map((e) => [
      line.name,
      line.stock!.sku,
      line.stock!.stockOutlet,
      stamp(e.at, r.zone),
      e.action,
      e.quantity,
      e.staff,
      e.recordedBy ?? '',
    ]),
  );
  if (movementRows.length)
    rows.push(
      [],
      [
        'Stock movements',
        'SKU',
        'Outlet',
        'Effective time',
        'Activity',
        'Change',
        'Responsible',
        'Recorded by',
      ],
      ...movementRows,
    );
  rows.push(...extra);
  return reportWorkbook(r.title ?? 'Daily summary', rows);
}

export async function reportWorkbook(title: string, rows: (string | number)[][]) {
  const { zipSync, strToU8 } = await import('fflate');
  const esc = (s: string) =>
    s
      .replace(/[^\x20-\uffff]/g, ' ')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const xml = rows
    .map(
      (row) =>
        '<row>' +
        row
          .map((v) =>
            typeof v === 'number'
              ? '<c><v>' + v + '</v></c>'
              : '<c t="inlineStr"><is><t>' + esc(v) + '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('');
  const ns = 'http://schemas.openxmlformats.org/';
  const rel = (type: string, path: string) =>
    strToU8(
      '<Relationships xmlns="' +
        ns +
        'package/2006/relationships"><Relationship Id="rId1" Type="' +
        ns +
        'officeDocument/2006/relationships/' +
        type +
        '" Target="' +
        path +
        '"/></Relationships>',
    );
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/report.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ),
    '_rels/.rels': rel('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns="' +
        ns +
        'spreadsheetml/2006/main" xmlns:r="' +
        ns +
        'officeDocument/2006/relationships"><sheets><sheet name="' +
        title.replace(/[^a-z ]/gi, '').slice(0, 31) +
        '" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': rel('worksheet', 'worksheets/report.xml'),
    'xl/worksheets/report.xml': strToU8(
      '<worksheet xmlns="' +
        ns +
        'spreadsheetml/2006/main"><cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="4" width="26" customWidth="1"/></cols><sheetData>' +
        xml +
        '</sheetData></worksheet>',
    ),
  }).slice().buffer;
}

export const reportTypes = {
  full: 'Full report',
  main: 'Without transactions',
  orders: 'Orders only',
  payments: 'Payments only',
  items: 'Items sold only',
  unsold: 'Items not sold',
  pending: 'Not Paid',
} as const;
export type ReportType = keyof typeof reportTypes;
const certifications: Record<ReportType | 'breakfast', string> = {
  full: 'I certify that I independently checked the orders, items sold, payments and balances against the records for this period.',
  main: 'I certify that I independently checked the sales, executive orders, split orders and collections against the records for this period.',
  orders:
    'I certify that I independently checked the listed orders and their amounts against the order register.',
  payments:
    'I certify that I independently checked the payments and collection totals against receipts and payment records.',
  items:
    'I certify that I independently checked the quantities sold and issued for executive orders against order and stock records.',
  unsold: verificationStatement,
  pending:
    'I certify that I independently checked the unpaid orders and outstanding amounts against bills and payment records.',
  breakfast:
    'I certify that I independently checked the rooms, meals served and reported charges against the breakfast register and service records.',
};
export function rollPaper(paper: string) {
  return ['58mm', '76mm', '80mm'].includes(paper) ? paper : '80mm';
}
export function summaryPrintKind(type: ReportType) {
  return type === 'main' || type === 'full' ? 'summary' : type === 'unsold' ? 'items' : type;
}
type BreakfastPrint = Pick<
  Report,
  'property' | 'logo' | 'design' | 'style' | 'operator' | 'paper' | 'zone' | 'issued'
> & {
  day: string;
  through?: string;
  printShifts?: ReportShift[];
  reportId?: string;
  breakfast: ReturnType<typeof import('./breakfast-summary.js').reportSections>;
};

type StationReport = Pick<
  Report,
  | 'property'
  | 'logo'
  | 'design'
  | 'style'
  | 'operator'
  | 'paper'
  | 'zone'
  | 'issued'
  | 'outlet'
  | 'title'
> & {
  stationLines: string[];
  reportDate?: string;
  printShifts?: ReportShift[];
  kind: 'X';
  marked?: boolean;
};
function isBreakfastReport(r: Report | BreakfastPrint | StationReport): r is BreakfastPrint {
  return !('stationLines' in r) && 'breakfast' in r;
}
export async function documentPdf(
  r: Report | BreakfastPrint | StationReport,
  detail: boolean | ReportType,
  paper = r.paper,
  printing = true,
) {
  const unsold = detail === 'unsold';
  if (unsold && (!('unsoldItems' in r) || !r.unsoldItems))
    throw new Error('This report has no saved stock verification data.');
  const itemTitle = unsold ? 'ITEMS NOT SOLD' : 'ITEMS SOLD';
  const variant =
    typeof detail === 'boolean'
      ? detail
        ? 'full'
        : 'main'
      : detail === 'unsold'
        ? 'items'
        : detail;
  const main = variant === 'full' || variant === 'main';
  const { PDFDocument, StandardFonts, grayscale } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const format = ReceiptPaperSchema.parse(paper);
  const stock = RECEIPT_PAPERS[format];
  const roll = stock.thermal;
  const narrow = format === '58mm';
  const mm = 72 / 25.4;
  const media = stock.widthMm * mm;
  const height = stock.heightMm ? stock.heightMm * mm : 1050;
  // The driver starts at the print head origin, even on a wider roll.
  const pad = roll ? 12 : 32;
  const width = (roll ? receiptPrintWidthMm(format) * mm : media) - pad * 2;
  const font = (roll ? (narrow ? 7.5 : 8.5) : 10.5) + (r.style?.font === 'large' ? 0.75 : 0);
  const small = font - (narrow ? 0.5 : 1);
  const station = 'stationLines' in r;
  const breakfast = isBreakfastReport(r);
  const gap = breakfast ? 10 : roll ? 12 : 17;
  const row = font + (r.style?.spacing === 'tight' ? 4 : r.style?.spacing === 'relaxed' ? 7 : 5);
  const ink = grayscale(0),
    white = grayscale(1);
  const design = r.design ?? 'classic';
  const money = (value: number) => (value / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
  const clean = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~·–]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const measure = (str: string, size: number, b = false) =>
    (b ? bold : normal).widthOfTextAtSize(str, size);
  const wrap = (str: string, max: number, size: number, b = false) => {
    const lines: string[] = [];
    let next = '';
    for (const word of clean(str).split(' ')) {
      if (next && measure(next + ' ' + word, size, b) > max) {
        lines.push(next);
        next = '';
      }
      if (next) next += ' ';
      for (const ch of word) {
        if (next && measure(next + ch, size, b) > max) {
          lines.push(next);
          next = '';
        }
        next += ch;
      }
    }
    if (next) lines.push(next);
    return lines;
  };
  let page = pdf.addPage([media, height]),
    y = pad;
  let title = breakfast
    ? 'BREAKFAST DAILY SUMMARY'
    : variant === 'pending'
      ? 'NOT PAID'
      : variant === 'orders'
        ? 'ORDER REPORT'
        : variant === 'payments'
          ? 'PAYMENT REPORT'
          : variant === 'items'
            ? itemTitle + ' REPORT'
            : (r.title ?? 'Daily summary').toUpperCase();
  pdf.setTitle(clean(r.property) + ' | ' + title);
  function text(
    s: string,
    x: number,
    top: number,
    size = font,
    b = false,
    align: 'left' | 'right' | 'center' = 'left',
    reverse = false,
    muted = false,
  ) {
    const value = clean(s);
    if (!value) return;
    const dx = align === 'left' ? 0 : measure(value, size, b) / (align === 'center' ? 2 : 1);
    page.drawText(value, {
      x: pad + x - dx,
      y: height - top - size,
      size,
      font: b ? bold : normal,
      color: reverse ? white : muted ? grayscale(0.34) : ink,
    });
  }
  function rule(top: number, weight = 0.6, left = 0, right = width) {
    page.drawLine({
      start: { x: pad + left, y: height - top },
      end: { x: pad + right, y: height - top },
      thickness: weight,
      color: ink,
    });
  }
  function box(x: number, w: number, h: number, top: number, solid = false) {
    page.drawRectangle({
      x: pad + x + 0.4,
      y: height - top - h + 0.4,
      width: w - 0.8,
      height: h - 0.8,
      borderColor: ink,
      borderWidth: 0.75,
      color: solid ? ink : white,
    });
  }
  function center(str: string, size: number, b = false) {
    for (const line of wrap(str, width, size, b)) {
      text(line, width / 2, y, size, b, 'center');
      y += size + 3;
    }
  }
  const bottom = height - pad - 16;
  const used: number[] = [];
  function ensure(amount: number) {
    if (y + amount <= bottom) return false;
    used.push(y);
    page = pdf.addPage([media, height]);
    y = pad;
    const heading = unsold && narrow ? itemTitle : title;
    const status = breakfast ? 'Breakfast' : r.kind === 'Z' ? 'Z · Final' : 'X · Interim';
    const available = width - measure(status, small, true) - 5;
    text(heading, 0, y, Math.min(small, available / measure(clean(heading), 1, true)), true);
    text(status, width, y, small, true, 'right');
    y += row;
    rule(y);
    y += 6;
    return true;
  }
  if (r.logo && r.style?.logo !== false) {
    try {
      const image = await pdf.embedPng(r.logo);
      const scale = Math.min(
        Math.min(width, roll ? 152 : 200) / image.width,
        (roll ? 46 : 62) / image.height,
      );
      const w = image.width * scale,
        h = image.height * scale;
      page.drawImage(image, { x: pad + (width - w) / 2, y: height - y - h, width: w, height: h });
      y += h + 5;
    } catch {
      /* A damaged image must not prevent printing. */
    }
  }
  if (!breakfast || !r.logo || r.style?.logo === false)
    center(r.property, roll ? font + 1 : 14, true);
  y += 5;
  rule(y, 1);
  y += gap;

  const titleSize = roll ? (narrow ? 10 : 12) : format === 'a5' ? 14 : 17;
  const side = (width - measure(title, titleSize, true)) / 2 - 7;
  if (side > 8 && design !== 'minimal') {
    const len = design === 'classic' ? Math.min(side, 24) : side;
    for (const start of [side - len, width - side]) {
      rule(y + titleSize * 0.64, design === 'signature' ? 1.5 : 0.65, start, start + len);
      if (design === 'heritage') rule(y + titleSize * 0.64 + 2.5, 0.45, start, start + len);
    }
  }
  center(
    title,
    breakfast || unsold || station || 'kitchenData' in r
      ? Math.min(titleSize, (width - 1) / measure(title, 1, true))
      : titleSize,
    true,
  );
  y += 4;
  const ref = breakfast
    ? 'Breakfast'
    : station
      ? 'Station'
      : heading(r).split(' · ').slice(2).join(' · ');
  const badge =
    breakfast || station
      ? 'Internal'
      : r.marked
        ? 'REPRINT · ' + r.kind
        : r.kind === 'Z'
          ? 'Z · Final'
          : 'X · Interim';
  const bw = measure(badge, small, true) + 13,
    rw = measure(clean(ref), small, true);
  const grouped = !['signature', 'ledger'].includes(design);
  const stack = rw + bw + 9 > width;
  if (stack) for (const line of wrap(ref, width, small, true)) center(line, small, true);
  const left = grouped ? (width - rw - bw - 9) / 2 : 0;
  const bx = stack ? (width - bw) / 2 : grouped ? left + rw + 9 : width - bw;
  const solid = !breakfast && r.kind === 'Z' && design !== 'minimal';
  if (!stack) text(ref, left, y + 2, small, true);
  box(bx, bw, small + 7, y, solid);
  text(badge, bx + bw / 2, y + 2, small, true, 'center', solid);
  y += small + 7 + gap;
  if (!grouped) {
    rule(y);
    y += 6;
  }
  function pair(label: string, value: string, heavy = false, size = font) {
    const labelWidth = measure(label, size, heavy);
    const remain = width - labelWidth - 6;
    const stack =
      remain < width * 0.38 || (measure(value, size, true) > remain && !value.includes(' '));
    const lines = wrap(value, stack ? width : remain, size, true);
    ensure(row * (lines.length + Number(stack)));
    text(label, 0, y, size, heavy);
    if (stack) y += row;
    for (const line of lines) {
      text(line, width, y, size, true, 'right');
      y += row;
    }
  }
  if (r.style?.staff !== false) pair('Staff', (r.operator || 'All staff').toUpperCase());
  const tileH = breakfast ? (roll ? 36 : 35) : roll ? 32 : 42;
  const gutter = breakfast ? 3 : 5;
  const defaultCols = roll ? 2 : 4;
  const tileSpace = (n: number, cols = defaultCols) => 5 + (tileH + gutter) * Math.ceil(n / cols);
  function tiles(counts: readonly (readonly [string, number | string])[], cols = defaultCols) {
    const tile = (width - gutter * (cols - 1)) / cols;
    ensure(tileSpace(counts.length, cols));
    y += 5;
    counts.forEach(([label, n], i) => {
      const x = (tile + gutter) * (i % cols);
      box(x, tile, tileH, y);
      const number = String(n);
      const size = Math.min(
        font + (breakfast ? 2 : 5),
        (tile - (breakfast ? 3 : 6)) / measure(number, 1, true),
      );
      text(number, x + tile / 2, y + (roll ? 2 : 4), size, true, 'center');
      const rows =
        breakfast && label.startsWith('Extra ') && measure(label, small, true) > tile - 5
          ? narrow
            ? label.split(' ')
            : [label.slice(0, label.lastIndexOf(' ')), label.slice(label.lastIndexOf(' ') + 1)]
          : [label];
      const step = Math.min(small + 1, (tileH - size - 6) / rows.length);
      rows.forEach((part, index) =>
        text(
          part,
          x + tile / 2,
          y + tileH - (rows.length - index) * step - (breakfast ? 2 : 4),
          Math.min(small, step - 0.5, (tile - 5) / measure(part, 1, true)),
          true,
          'center',
        ),
      );
      if ((i + 1) % cols === 0 || i === counts.length - 1) y += tileH + gutter;
    });
  }

  if (station) {
    pair('Outlet', r.outlet);
    for (const [label, value] of reportPrintDates({
      zone: r.zone,
      day: r.reportDate ?? reportDay(r.issued, r.zone),
      shifts: r.printShifts,
    }))
      pair(label, value, false, small);
    pair('Time zone', r.zone, false, small);
    y += gap;
    rule(y);
    y += gap;
    for (const line of r.stationLines) {
      const strong = /^(TOTAL|OFFLINE|ARCHIVED)/i.test(line);
      for (const part of wrap(
        line.replace(/₦/g, 'NGN ').replace(/•/g, '·').replace(/×/g, 'x'),
        width,
        font,
        strong,
      )) {
        ensure(row);
        text(part, 0, y, font, strong);
        y += row;
      }
    }
    return finish();
  }
  if (breakfast) {
    if (r.reportId) pair('Report ID', r.reportId, true, small);
    for (const [label, value] of reportPrintDates({
      zone: r.zone,
      day: r.day,
      through: r.through,
      shifts: r.printShifts,
    }))
      pair(label, value, false, small);
    pair('Time zone', r.zone, false, small);
    for (const group of r.breakfast) {
      if (group.title === 'CONFIRMED ROOMS') {
        used.push(y);
        page = pdf.addPage([media, height]);
        y = pad;
        title = 'BREAKFAST DAILY SUMMARY II';
        center(r.property, font, true);
        center(
          title,
          breakfast || unsold
            ? Math.min(titleSize, (width - 1) / measure(title, 1, true))
            : titleSize,
          true,
        );
        y += gap;
        if (r.reportId) pair('Report ID', r.reportId, true, small);
        pair('Service date', r.day, false, small);
        if (r.style?.staff !== false && r.operator) pair('Prepared by', r.operator, false, small);
      }
      const headings = wrap(group.title, width, font + 1, true);
      const firstBlock = group.tiles
        ? tileSpace(group.tiles.length, group.columns)
        : group.deliveries
          ? row * 4 + 10
          : row;
      ensure(gap + row * headings.length + firstBlock + 6);
      if (headings.length === 1) section(group.title);
      else {
        y += gap;
        for (const part of headings) {
          text(part, 0, y, font + 1, true);
          y += row;
        }
        rule(y, 1);
        y += 4;
      }
      if (group.tiles) tiles(group.tiles, group.columns);
      if (group.deliveries) {
        const orderX = Math.max(measure('ROOM', small, true) + 6, width * (roll ? 0.23 : 0.28));
        const header = () => {
          text('ROOM', 0, y, small, true);
          text('ORDER ID', orderX, y, small, true);
          y += row + 2;
        };
        header();
        for (const entry of group.deliveries) {
          const number = wrap(
            entry.room + (entry.quantity ? ' x' + entry.quantity : ''),
            orderX - 5,
            font,
            true,
          );
          const badgeSize = narrow ? 6 : small;
          const badgeWidth = measure(entry.status, badgeSize, true) + 6;
          const x = width - badgeWidth;
          const available = x - orderX - 3;
          const size = Math.max(6, Math.min(font, available / measure(entry.order, 1, true)));
          const order = wrap(entry.order, available, size, true);
          const suffix = entry.record ? ':: ' + entry.record : '';
          const recordX = orderX + measure(entry.order, size, true) + 3;
          const height = row * Math.max(number.length, order.length) + 3;
          if (ensure(height)) {
            section(group.title);
            header();
          }
          number.forEach((part, i) => text(part, 0, y + 1 + i * row, font, true));
          order.forEach((part, i) => text(part, orderX, y + 1 + font - size + i * row, size, true));
          if (suffix && order.length === 1 && recordX + measure(suffix, small) <= x - 3)
            text(suffix, recordX, y + 1 + font - small, small, false, 'left', false, true);
          const badgeTop = y;
          const outstanding = entry.status === 'NOT PAID';
          box(x, badgeWidth, badgeSize + 5, badgeTop, outstanding);
          text(
            entry.status,
            x + badgeWidth / 2,
            badgeTop + 1,
            badgeSize,
            true,
            'center',
            outstanding,
          );
          y += height;
        }
      }
      for (const line of group.lines) {
        for (const part of wrap(line.text, width, font, line.strong)) {
          ensure(row);
          text(part, 0, y, font, line.strong);
          y += row;
        }
      }
    }
    return finish();
  }
  if (r.style?.staff !== false && r.preparedBy && r.preparedBy !== r.operator)
    pair('Prepared by', r.preparedBy.toUpperCase(), false, small);
  pair('Outlet', r.outlet);
  if (r.till && variant !== 'items') pair('Till', r.till.name);
  for (const [label, value] of summaryDates(r)) pair(label, value, false, small);
  if (r.timed) center('End time excluded', small);
  pair('Time zone', r.zone, false, small);
  if (r.id) pair('Report', r.id, false, small);
  if (r.verification) pair('Verification', r.verification, false, small);
  const { lines: items, totals: quantities } = itemCounts(unsold ? r.unsoldItems! : r.items);
  const units = quantities.regular;
  if (main && !r.kitchenData?.productionOnly) {
    const payments = r.receipts.filter((c) => c.amount > 0 && c.method !== 'Room').length;
    const counts = [
      ['Orders', r.totals.orders],
      ['Units sold', units],
      r.kitchenData
        ? (['Open units', r.kitchenData.open] as const)
        : (['Payments', payments] as const),
      ['Cancelled / void', r.totals.cancelled],
    ] as const;
    tiles(counts);
    if (quantities.executive) {
      pair('Executive units', String(quantities.executive), true);
      pair('Total units', String(quantities.total), true);
    }
  } else if (variant === 'items') {
    if (unsold) pair('Products to check', String(items.length), true);
    else {
      tiles(itemMetrics(quantities, money), roll ? 2 : 3);
    }
  }
  function section(label: string, currency = true) {
    y += gap;
    text(
      label,
      0,
      y,
      currency ? font + 1 : Math.min(font + 1, width / measure(label, 1, true)),
      true,
    );
    if (currency && !breakfast && !station) text(r.currency, width, y, font, true, 'right');
    y += row + 1;
    rule(y, 1);
    y += 4;
  }
  function productionSummary(k: NonNullable<Report['kitchenData']>, tickets: number) {
    ensure(gap + row * 2 + tileSpace(6, roll ? 2 : 3));
    section('KITCHEN PRODUCTION', false);
    tiles(
      [
        ['Tickets', tickets],
        ['Units ordered', k.ready + k.open + k.archived],
        ['Ready / delivered', k.ready],
        ['Open units', k.open],
        ['Archived units', k.archived],
        ['Voided units', k.production.reduce((n, i) => n + i.removed, 0)],
      ],
      roll ? 2 : 3,
    );
  }
  if (r.kitchenData?.productionOnly) {
    const k = r.kitchenData;
    productionSummary(k, r.totals.orders);
    if (Object.keys(k.stages).length) {
      section('TICKET STAGES', false);
      for (const [name, n] of Object.entries(k.stages)) {
        ensure(row);
        pair(name, String(n));
      }
    }
    section('ITEMS BY STATION', false);
    if (!k.production.length) center('No production for this period', small);
    for (const i of k.production) {
      const parts = wrap(i.name + ' / ' + i.station, width, font, true);
      ensure(row * (parts.length + 5) + gap);
      for (const part of parts) {
        ensure(row);
        text(part, 0, y, font, true);
        y += row;
      }
      for (const [label, value] of [
        ['Ordered / ready', i.units + ' / ' + i.ready],
        ['Open / archived', i.units - i.ready - i.archived + ' / ' + i.archived],
        ['Incoming / executive', i.incoming + ' / ' + i.executive],
        ['Voided', String(i.removed)],
      ] as const) {
        ensure(row);
        pair(label, value, false, small);
      }
      rule(y);
      y += gap;
    }
    return finish();
  }
  const pages = main && !station && !breakfast && !!r.daily;
  if (pages)
    for (const b of dailyBlocks(r)) {
      if (b.next) ensure(height);
      ensure(gap + row * 4 + 10);
      const boxed = b.total !== undefined && !b.next;
      if (boxed) {
        const size = Math.min(font + 1, (width - 6) / measure(b.title + r.currency, 1, true));
        y += gap;
        text(b.title, 0, y, size, true);
        text(r.currency, width, y, size, true, 'right');
        y += row + 1;
        rule(y);
        y += 4;
      } else section(b.title, false);
      if (!b.lines.length) center('No orders', small);
      for (const [i, [name, n]] of b.lines.entries()) {
        const lines = wrap(name, width, small, false);
        ensure((lines.length + 1) * row + (boxed && i === b.lines.length - 1 ? row + 12 : 0));
        for (const line of lines.slice(0, -1)) {
          text(line, 0, y, small);
          y += row;
        }
        pair(lines[lines.length - 1]!, money(n), false, small);
      }
      if (boxed) {
        const value = money(b.total!);
        const size = Math.min(font + 2, (width - 18) / measure('TOTAL' + value, 1, true));
        ensure(row + 12);
        y += 3;
        box(0, width, row + 7, y);
        text('TOTAL', 5, y + 3, size, true);
        text(value, width - 5, y + 3, size, true, 'right');
        y += row + 9;
      } else if (b.next) pair('Total sales', money(b.total!), true);
    }
  if (!pages && variant !== 'items' && variant !== 'payments' && !station && !breakfast) {
    const breakdown = variant === 'main' && r.splitFlows ? null : splitBreakdown(r.bills);
    const unpaidOnly = variant === 'pending';
    if (breakdown && (!unpaidOnly || breakdown.balances)) {
      const both = breakdown.balances && !unpaidOnly;
      const startX = roll ? 0 : width * 0.42;
      const cell = (width - startX) / (both ? 2 : 1);
      const labelSize = Math.min(small, (cell - 3) / measure('OUTSTANDING', 1, true));
      const heading = () => {
        section('SPLIT BY ORIGIN');
        if (!roll) text('ORDER ORIGIN', 0, y, small, true);
        if (!unpaidOnly) text('ORDER SALES', startX, y, labelSize, true);
        if (breakdown.balances) text('OUTSTANDING', width, y, labelSize, true, 'right');
        y += row;
        rule(y);
        y += 4;
      };
      for (const [index, entry] of breakdown.rows.entries()) {
        const subtotal = index === breakdown.rows.length - 1;
        const label = entry.name + ' (' + (unpaidOnly ? entry.open : entry.orders) + ')';
        const parts = wrap(label, roll ? width : startX - 6, small, true);
        const sales = money(entry.sales),
          due = money(entry.due);
        const counts = both ? entry.open + ' unpaid' : '';
        const inline =
          roll && measure(counts, small) + measure(parts.at(-1)!, small, true) + 5 <= width;
        const block = (parts.length + Number(roll) + Number(!!counts && !inline)) * row + 9;
        const head = gap + 2 * row + 10;
        if (index === 0) {
          ensure(head + block);
          heading();
        } else if (ensure(block)) heading();
        if (subtotal) rule(y - 4, 1.1);
        const top = y;
        for (const line of parts) {
          text(line, 0, y, small, true);
          y += row;
        }
        if (counts) {
          if (inline) text(counts, width, y - row, small, false, 'right');
          else {
            text(counts, 0, y, small);
            y += row;
          }
        }
        const valueY = roll ? y : top;
        const pt = Math.min(
          font,
          (cell - 3) / Math.max(measure(sales, 1, true), measure(due, 1, true)),
        );
        if (!unpaidOnly) text(sales, startX, valueY, pt, subtotal);
        if (breakdown.balances) text(due, width, valueY, pt, subtotal, 'right');
        if (roll) y += row;
        y += 2;
        rule(y, subtotal ? 1 : 0.35);
        y += 5;
      }
    }
  }
  if (!pages && variant === 'main' && !station && !breakfast) {
    const t = r.totals;
    const executive = (t.covered ?? 0) + (t.review ?? 0) + (t.disputed ?? 0) + (t.waste ?? 0);
    ensure(gap + row * 8 + 10);
    section('SALES + EXECUTIVE ORDERS', false);
    pair('Sales', money(t.sales));
    pair('Executive orders', money(executive));
    pair('Combined value', money(t.sales + executive), true);
    for (const incoming of [true, false]) {
      const groups = r.splitFlows?.filter((g) => g.incoming === incoming);
      const header = () =>
        section(incoming ? 'INCOMING SPLIT ORDERS' : 'OUTGOING SPLIT ORDERS', false);
      ensure(gap + row * 8 + 10);
      header();
      if (!groups) {
        center('Split data unavailable', small);
        continue;
      }
      if (!groups.length) {
        center('No orders', small);
        continue;
      }
      let value = 0;
      for (const g of groups) {
        const lines = wrap(
          (incoming ? 'From ' : 'To ') + g.outlet + ' (' + g.orders + ')',
          width,
          small,
          true,
        );
        if (ensure(row * (lines.length + 5))) header();
        for (const line of lines) {
          text(line, 0, y, small, true);
          y += row;
        }
        pair('Sales', money(g.sales), false, small);
        pair('Executive orders', money(g.executive), false, small);
        pair('Sales outstanding', money(g.due), false, small);
        value += g.sales + g.executive;
      }
      if (ensure(row * 4)) header();
      pair(incoming ? 'Incoming value' : 'Outgoing value', money(value), true);
      center('Reference only - do not add', small);
    }
  }
  const totals = fields(r);
  const collections = totals.findIndex(([name]) => name === 'Cash collected');
  const till = totals.findIndex(([name]) => name === 'Opening float');
  for (const [label, amount] of pages
    ? r.kitchenData
      ? []
      : totals.slice(collections)
    : variant === 'items'
      ? []
      : variant === 'pending'
        ? totals.filter(([name]) => name === 'Outstanding')
        : variant === 'orders'
          ? totals.slice(0, collections)
          : variant === 'payments'
            ? totals.slice(collections, till === -1 ? undefined : till)
            : totals) {
    const group =
      label.startsWith('Executive ') &&
      label === totals.find(([k]) => k.startsWith('Executive '))?.[0]
        ? 'EXECUTIVE'
        : label === 'Total sales'
          ? 'SALES'
          : label === 'Cash collected'
            ? 'COLLECTIONS'
            : label === 'Opening float'
              ? 'TILL'
              : null;
    if (group) {
      ensure(gap + row * 4);
      section(group);
    }
    if (label === 'Net collected' || label === 'Variance') {
      ensure(row * 2 + 5);
      rule(y);
      y += 4;
    }
    pair(label, money(amount), ['Total sales', 'Net collected', 'Variance'].includes(label));
  }
  if (main && !r.kitchenData?.productionOnly && r.kitchenData?.review?.length) {
    ensure(gap + row * 3);
    section('EXECUTIVE REQUESTS');
    center('Excluded from sales', small);
    for (const r0 of r.kitchenData.review)
      pair(
        (r0.state === 'requested'
          ? 'Not yet approved'
          : r0.state === 'rejected'
            ? 'Declined'
            : r0.state) +
          ' (' +
          r0.count +
          ')',
        money(r0.amount),
      );
  }
  if (main && r.kitchenData) productionSummary(r.kitchenData, r.totals.orders);
  type Entry = {
    detailLines?: string[];
    label: string;
    dailyNumber?: string | null;
    extra?: string;
    amount: number;
  };
  function table(title: string, entries: Entry[]) {
    const amountWidth = entries.reduce(
      (w, e) => Math.max(w, measure(money(e.amount), font, true)),
      measure('Amount', small, true),
    );
    const wide = width - amountWidth - (roll ? 18 : 61) < width * 0.32;
    const titleWidth = wide ? width : width - amountWidth - 6;
    function header() {
      section(title);
      text('Order no.', 0, y, small, true);
      text('Amount', width, y, small, true, 'right');
      y += row;
      rule(y);
      y += 4;
    }
    ensure(gap + row * 6 + 10);
    header();
    if (!entries.length) {
      text('No entries for this period', 0, y, small);
      y += row;
      return;
    }
    for (const e of entries) {
      const parts = wrap(e.label, titleWidth, font, true);
      if (e.dailyNumber) parts.push(...wrap('Record ID: ' + e.dailyNumber, titleWidth, font, true));
      const notes = [
        ...(e.extra ? wrap(e.extra, width, small) : []),
        ...(e.detailLines ?? []).flatMap((l) => wrap(l, width, small)),
      ];
      const h = (parts.length + Number(wide) + notes.length) * row + 7;
      if (ensure(Math.min(h, bottom - pad - row - 10))) header();
      for (const [i, s] of parts.entries()) {
        if (ensure(row + 4)) header();
        text(s, 0, y, font, true);
        if (i === 0 && !wide) values();
        y += row;
      }
      function values() {
        text(money(e.amount), width, y, font, true, 'right');
      }
      if (wide || !parts.length) {
        if (ensure(row + 4)) header();
        values();
        y += row;
      }
      for (const s of notes) {
        if (ensure(row + 4)) header();
        text(s, 0, y, small);
        y += row;
      }
      rule(y + 1, 0.4);
      y += 5;
    }
  }
  if (variant === 'full' || variant === 'items') {
    const countSheet =
      variant === 'items' && !unsold && items.some((i) => i.stock?.entries?.length);
    if (countSheet) {
      for (const part of wrap(
        'ST-B4 = opening. ADDED includes net receipts and transfers in. ST-A = expected close. Compare with the physical count. Variance = count less ST-A.',
        width,
        small,
      )) {
        ensure(row);
        text(part, 0, y, small);
        y += row;
      }
      if (r.operator) {
        for (const part of wrap(
          'Sold and EXEC columns are personal. Movement lines include all staff at this outlet.',
          width,
          small,
        )) {
          ensure(row);
          text(part, 0, y, small, true);
          y += row;
        }
      }
    }
    // The last column is for a handwritten check. Leave it blank even on reprints.
    const checkIndex = itemColumns.length - 1;
    // On narrow rolls the handwriting columns get their own row under each product.
    const gridWidth = unsold && !roll ? width * 0.68 : width;
    const cell = gridWidth / (checkIndex + 1.35);
    const xs = itemColumns.map((_, i) =>
      i === checkIndex ? (gridWidth + checkIndex * cell) / 2 : (i + 0.5) * cell,
    );
    const headerSize = Math.min(
      small,
      ...itemColumns.slice(0, checkIndex).map((label) => (cell - 1) / measure(label, 1, true)),
      (gridWidth - checkIndex * cell - 1) / measure('VERIFIED', 1, true),
    );
    const headerHeight = headerSize * 2 + 6;
    function itemHeader() {
      section(itemTitle);
      itemColumns.forEach((label, i) => {
        const parts = label.split(' ');
        const top = y + (headerHeight - parts.length * (headerSize + 1)) / 2;
        parts.forEach((part, n) =>
          text(part, xs[i]!, top + n * (headerSize + 1), headerSize, true, 'center'),
        );
      });
      if (unsold && !roll) {
        text('COUNT', width * 0.73, y + 3, headerSize, true, 'center');
        text(
          'SUPERVISOR SIGNATURE',
          width * 0.89,
          y + 3,
          Math.min(headerSize, (width * 0.21) / measure('SUPERVISOR SIGNATURE', 1, true)),
          true,
          'center',
        );
      }
      y += headerHeight;
      rule(y);
      y += 4;
    }
    if (!items.length) {
      ensure(gap + row * 2 + 10);
      section(itemTitle);
      text(unsold ? 'No unsold stock recorded' : 'No items recorded', 0, y, small);
      y += row;
    }
    for (const [index, item] of items.entries()) {
      const amount = money(item.sales);
      const amountSize = Math.min(font, (width * 0.52) / measure(amount, 1, true));
      const nameWidth = width - measure(amount, amountSize, true) - 6;
      const label = clean(itemLabel(items, index));
      const nameSize = Math.min(
        font,
        Math.max(small, nameWidth / Math.max(1, measure(label, 1, true))),
      );
      const parts = wrap(label, nameWidth, nameSize, true);
      if (!parts.length) parts.push('-');
      const details = unsold ? undefined : stockDetails(item.stock);
      const entries = item.stock?.entries;
      const notes = entries?.length
        ? movementLabels(entries).flatMap((detail) => wrap(detail, width, small))
        : details
          ? wrap(details, width, small)
          : [];
      const count = countSheet && item.stock?.after != null;
      const blockHeight =
        (parts.length + notes.length + 1) * row +
        12 +
        (unsold ? (roll ? 31 : 10) : 0) +
        (count ? 21 : 0);
      const needsHeader = index === 0;
      const pageBreak = ensure(blockHeight + (needsHeader ? gap + row + headerHeight + 9 : 0));
      if (needsHeader || pageBreak) itemHeader();
      for (const [j, part] of parts.entries()) {
        if (ensure((j === parts.length - 1 ? 2 : 1) * row + 9)) itemHeader();
        text(part, 0, y + font - nameSize, nameSize, true);
        if (j === 0) text(amount, width, y + font - amountSize, amountSize, true, 'right');
        y += row;
      }
      const radius = Math.min(cell * 0.44, row * 0.47);
      const mid = y + row / 2;
      page.drawCircle({
        x: pad + xs[1]!,
        y: height - mid,
        size: radius,
        borderColor: ink,
        borderWidth: 0.85,
      });
      const values = [
        item.regular,
        item.executive,
        item.total,
        item.stock?.before ?? 'N/A',
        item.stock?.added ?? 'N/A',
        item.stock?.after ?? 'N/A',
      ].map(String);
      const pt = Math.min(
        font,
        ...values.map((v, i) => (i === 1 ? radius * 1.65 : cell - 2) / measure(v, 1, true)),
      );
      values.forEach((v, i) => text(v, xs[i]!, mid - pt * 0.65, pt, true, 'center'));
      const checkSize = Math.min(12, row - 1);
      box(xs[checkIndex]! - checkSize / 2, checkSize, checkSize, mid - checkSize / 2);
      y += row + 4;
      if (unsold) {
        if (roll) {
          text('Count', 0, y, small, true);
          text(
            'Supervisor signature',
            width * 0.32,
            y,
            Math.min(small, (width * 0.68) / measure('Supervisor signature', 1, true)),
            true,
          );
          y += 26;
          rule(y, 0.6, 0, width * 0.26);
          rule(y, 0.6, width * 0.32, width);
        } else {
          y += 5;
          rule(y, 0.6, width * 0.69, width * 0.77);
          rule(y, 0.6, width * 0.79, width);
        }
        y += 5;
      }
      function continueStock(needed: number) {
        if (!ensure(needed)) return;
        itemHeader();
        const continued = label + ' (continued)';
        text(continued, 0, y, Math.min(small, width / measure(clean(continued), 1, true)), true);
        y += row;
      }
      for (const note of notes) {
        continueStock(row + 5);
        text(note, 0, y, small);
        y += row;
      }
      if (count) {
        continueStock(26);
        y += 6;
        text('Count', 0, y, small, true);
        text('Variance', width * 0.5, y, small, true);
        rule(y + small + 2, 0.55, measure('Count', small, true) + 4, width * 0.45);
        rule(y + small + 2, 0.55, width * 0.5 + measure('Variance', small, true) + 4, width);
        y += 15;
      }
      rule(y, 0.4);
      y += 4;
    }
  }
  if (unsold && items.length) {
    const moves = stockMovements(items);
    const headingSpace = gap + row + 8;
    let first = true;
    if (!moves.length) {
      ensure(headingSpace + row);
      section('STOCK MOVEMENTS', false);
      text('No movements recorded', 0, y, small);
      y += row;
    }
    for (const move of moves) {
      const names = wrap(move.name, width, font, true);
      const details = wrap([...move.changes, 'Net ' + move.net].join(' · '), width, small);
      const next = ensure((names.length + details.length) * row + 8 + (first ? headingSpace : 0));
      if (first || next) section('STOCK MOVEMENTS', false);
      first = false;
      for (const name of names) {
        text(name, 0, y, font, true);
        y += row;
      }
      for (const detail of details) {
        text(detail, 0, y, small);
        y += row;
      }
      rule(y, 0.4);
      y += 6;
    }
  }
  if (variant === 'pending') {
    if (r.bills.some((b) => b.due === undefined))
      throw new Error(
        'This earlier report has no saved balances. Run a fresh summary for this period.',
      );
    const unpaid = r.bills.filter((b) => Number(b.due) > 0);
    const methods: Record<string, string> = {
      manual_pos: 'POS',
      manual_transfer: 'Transfer',
      cash_on_delivery: 'Cash',
    };
    if (!unpaid.length) center('No payments pending', small);
    else
      table(
        'UNPAID · ' + unpaid.length,
        unpaid.map((b) => ({
          dailyNumber: b.dailyNumber,
          label: b.number + ' · ' + b.destination,
          extra: [
            billLabels(b),
            b.outlet,
            'Order time ' + stamp(b.at, r.zone),
            'Paid time ' + paymentStamp(b, r.zone),
            methods[b.method ?? ''] ?? b.method,
          ]
            .filter(Boolean)
            .join(' · '),
          amount: b.due!,
        })),
      );
  }
  if (variant === 'full' || variant === 'orders') {
    for (const executive of [false, true]) {
      const bills = r.bills.filter((b) => isExecutive(b) === executive);
      if (executive && (pages || !bills.length)) continue;
      table(
        executive ? 'EXECUTIVE ORDERS' : 'ORDERS',
        bills.map((b) => ({
          dailyNumber: b.dailyNumber,
          label:
            b.number +
            (b.outlet && ['mine_all', 'hotel', 'staff_shift'].includes(r.scope)
              ? ' · ' + b.outlet
              : ''),
          extra: [
            'Order time ' + stamp(b.at, r.zone),
            'Paid time ' + paymentStamp(b, r.zone),
            b.status.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()),
            billLabels(b),
          ]
            .filter(Boolean)
            .join(' · '),
          detailLines: b.kitchenDetails
            ? [
                'Items ' +
                  money(b.kitchenDetails.items) +
                  ' · Service charge ' +
                  money(b.kitchenDetails.service) +
                  ' · VAT included ' +
                  money(b.kitchenDetails.vat),
                'Tips ' +
                  money(b.kitchenDetails.tip) +
                  ' · Credits ' +
                  money(b.kitchenDetails.credit) +
                  ' · Due ' +
                  money(b.kitchenDetails.due),
                ...b.kitchenDetails.lines.flatMap((l) => [
                  l.qty + ' x ' + l.name + (l.removed ? ' (removed)' : '') + ' · ' + money(l.total),
                  'Items ' +
                    money(l.items) +
                    ' · Service charge ' +
                    money(l.service) +
                    ' · VAT included ' +
                    money(l.vat) +
                    ' · Tips ' +
                    money(l.tip) +
                    ' · Credits ' +
                    money(l.credit) +
                    ' · Due ' +
                    money(l.due),
                ]),
              ]
            : undefined,
          amount: b.amount,
        })),
      );
    }
  }
  if ((variant === 'full' || variant === 'payments') && !r.kitchenData) {
    const tender: Record<string, string> = {
      terminal: 'POS',
      payroll: 'Salary deduction',
      transfer: 'Bank transfer',
      online: 'Online',
      Room: 'Room charge',
    };
    table(
      'PAYMENTS',
      r.receipts.map((c) => ({
        dailyNumber: c.dailyNumber,
        label: c.number,
        extra: stamp(c.at, r.zone) + ' · ' + (tender[c.method] ?? c.method),
        amount: c.amount,
      })),
    );
  }
  if (
    (variant === 'full' || variant === 'main' || variant === 'payments') &&
    (r.totals.room || r.totals.refunded)
  ) {
    ensure(gap + row * 4);
    y += gap;
    if (r.totals.room) center('Room postings excluded from collections.', small);
    if (r.totals.refunded) center('Refunds follow the original capture.', small);
  }
  return finish();

  async function finish() {
    if (r.style?.footer) {
      ensure(gap + row * 6);
      y += gap;
      center(r.style.footer, small);
    }
    if (!station) {
      const key = breakfast ? 'breakfast' : unsold ? 'unsold' : variant;
      const statement = wrap(
        key === 'unsold' && !('unsoldItems' in r && r.unsoldItems?.length)
          ? 'I certify that I independently checked the stock records for this period and found no unsold items to list.'
          : !breakfast && r.kitchenData && (key === 'main' || key === 'full')
            ? r.kitchenData.productionOnly
              ? 'I certify that I independently checked the kitchen production quantities and ticket stages against the kitchen records.'
              : 'I certify that I independently checked the kitchen tickets, preparation quantities and sales totals for this period.'
            : certifications[key],
        width,
        small,
      );
      const labels = [
        ...(!breakfast && r.kitchenData ? ['Kitchen staff signature'] : []),
        'Differences / action taken',
        'Supervisor name',
        'Supervisor signature',
        'Date and time',
      ];
      // Keep the statement and handwriting space together on the last page of each copy.
      const next = ensure(gap + row + 5 + statement.length * row + labels.length * 34 + 6);
      if (next) {
        if (breakfast) {
          if (r.reportId) pair('Report ID', r.reportId, true, small);
          pair('Service date', r.day, false, small);
        } else {
          pair('Outlet', r.outlet, true, small);
          pair('From', stamp(r.from, r.zone), false, small);
          pair('To', stamp(r.to, r.zone), false, small);
          if (r.style?.staff !== false && r.operator) pair('Staff', r.operator, false, small);
        }
      }
      section('SUPERVISOR CERTIFICATION', false);
      for (const line of statement) {
        text(line, 0, y, small);
        y += row;
      }
      for (const label of labels) {
        y += 4;
        text(label, 0, y, small, true);
        y += 30;
        rule(y, 0.6);
      }
      y += 5;
    }
    used.push(y);
    pdf.getPages().forEach((p, i) => {
      page = p;
      const end = used[i]!;
      if (used.length > 1)
        text(
          (breakfast
            ? 'Breakfast'
            : (r.marked ? 'REPRINT ' : '') + (r.kind === 'Z' ? 'Final' : 'Interim')) +
            ' · ' +
            (i + 1) +
            ' / ' +
            used.length,
          width / 2,
          end + 3,
          small,
          true,
          'center',
        );
      if (roll) {
        const h = Math.min(height, end + pad + (used.length > 1 ? 16 : 0));
        page.translateContent(0, h - height);
        page.setHeight(h);
      }
    });
    let quantity = printing ? (r.style?.copies ?? 1) : 1;
    if (
      printing &&
      'outletId' in r &&
      r.outletId &&
      typeof window !== 'undefined' &&
      !window.hotelPOS
    ) {
      const { route } = await import('./print-rules.js');
      const plan = await route(r.outletId, undefined, {
        kind: main ? 'summary' : variant,
        repeat: r.marked,
      });
      quantity = plan.original?.copies ?? quantity;
      if (!quantity) throw Error('Printing is disabled for this document at this outlet.');
    }
    if (quantity > 1) {
      const source = await PDFDocument.load(await pdf.save());
      const output = await PDFDocument.create();
      for (let i = 0; i < quantity; i++)
        for (const p of await output.copyPages(source, source.getPageIndices())) output.addPage(p);
      return (await output.save()).slice().buffer;
    }
    return (await pdf.save()).slice().buffer;
  }
}
