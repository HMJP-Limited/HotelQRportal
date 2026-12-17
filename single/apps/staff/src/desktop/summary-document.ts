export type Report = {
  id?: string;
  kind: 'X' | 'Z';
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
    online: number;
    room: number;
    payout: number;
    refunded: number;
    net: number;
  };
  items: { name: string; qty: number; amount: number }[];
  till?: { name: string; opening: number; expected: number; counted: number | null };
  bills: { number: string; at: string; amount: number; status: string }[];
  receipts: { number: string; at: string; method: string; amount: number }[];
};
export function stamp(s: string, zone: string) {
  return new Date(s).toLocaleString('en-GB', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  });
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
    ['Cash collected', t.cash],
    ['Bank transfers', t.transfer],
    ['POS terminals', t.terminal],
    ['Online', t.online],
    ['Room postings', t.room],
    ['Cash paid out', t.payout],
    ['Refunds on captures', t.refunded],
    ['Net collected', t.net],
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
  return stamp(r.from, r.zone) + ' – ' + stamp(new Date(+new Date(r.to) - 1).toISOString(), r.zone);
}
export function heading(r: Report) {
  return (
    (r.kind === 'Z' ? 'Z · Final' : 'X · Interim') +
    ' · ' +
    ({
      mine: 'My activity',
      shift: 'Till shift',
      day: 'Business day',
      hotel: 'Hotel',
      outlet: 'Outlet',
    }[r.scope] ?? r.scope)
  );
}
export async function sheet(r: Report) {
  const { zipSync, strToU8 } = await import('fflate');
  const rows = [
    [r.property, heading(r), r.outlet, r.operator ?? ''],
    [period(r), r.zone, r.currency],
    ['Issued', stamp(r.issued, r.zone), r.id ?? ''],
    ['Orders', r.totals.orders],
    ['Cancelled or void', r.totals.cancelled],
    ...fields(r).map(([k, v]) => [k, v / 100]),
    [],
    ['Item', 'Quantity', 'Line value'],
    ...r.items.map((i) => [i.name, i.qty, i.amount / 100]),
    [],
    ['Order', 'Local time', 'Status', 'Net sale'],
    ...r.bills.map((b) => [b.number, stamp(b.at, r.zone), b.status, b.amount / 100]),
    [],
    ['Payment for', 'Local time', 'Method', 'Amount'],
    ...r.receipts.map((c) => [c.number, stamp(c.at, r.zone), c.method, c.amount / 100]),
  ];
  const esc = (s: string) =>
    s
      .replace(/[^\x20-\uFFFF]/g, ' ')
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
        'officeDocument/2006/relationships"><sheets><sheet name="Daily summary" sheetId="1" r:id="rId1"/></sheets></workbook>',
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

export async function documentPdf(r: Report, detail: boolean, paper = r.paper) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create(),
    normal = await pdf.embedFont(StandardFonts.Helvetica),
    strong = await pdf.embedFont(StandardFonts.HelveticaBold);
  const roll = paper.endsWith('mm'),
    width = roll
      ? (Number.parseInt(paper) * 72) / 25.4
      : paper === 'a5'
        ? 420
        : paper === 'letter'
          ? 612
          : 595;
  const height = roll ? 1050 : paper === 'a5' ? 595 : paper === 'letter' ? 792 : 842;
  const pad = roll ? 12 : 30,
    text = roll ? (width < 180 ? 8 : 9) : 11,
    step = text + 4;
  const lines: { a: string; b: string; bold: boolean }[] = [];
  const clean = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~]/g, ' ');
  function line(a: string, b = '', bold = false) {
    const font = bold ? strong : normal;
    let str = clean(a);
    const right = clean(b);
    const max = width - 2 * pad - font.widthOfTextAtSize(right, text) - 5;
    let first = true;
    do {
      let n = str.length;
      while (n > 1 && font.widthOfTextAtSize(str.slice(0, n), text) > max) n--;
      lines.push({ a: str.slice(0, n), b: first ? right : '', bold });
      first = false;
      str = str.slice(n);
    } while (str);
  }
  const money = (amt: number) => (amt / 100).toFixed(2);
  line(r.property, '', true);
  line('DAILY SUMMARY - ' + r.currency, '', true);
  line(heading(r));
  line(r.outlet);
  if (r.operator) line(r.operator);
  if (r.till) line(r.till.name);
  line(period(r).replace('–', 'to'));
  line('Issued ' + stamp(r.issued, r.zone));
  line(r.zone);
  if (r.id) line(r.id);
  line('Orders', String(r.totals.orders), true);
  line('Cancelled / void', String(r.totals.cancelled));
  for (const [k, v] of fields(r))
    line(k, money(v), ['Total sales', 'Net collected', 'Variance'].includes(k));
  line('');
  line('ITEMS', 'QTY      VALUE', true);
  for (const i of r.items) line(i.name, i.qty + '    ' + money(i.amount));
  line('Units sold', String(r.items.reduce((s, i) => s + i.qty, 0)), true);
  if (detail) {
    line('ORDERS', 'SALE', true);
    for (const b of r.bills) {
      line(b.number, money(b.amount));
      line(stamp(b.at, r.zone) + ' ' + b.status);
    }
    line('PAYMENTS', 'AMOUNT', true);
    for (const c of r.receipts) {
      line(c.number, money(c.amount));
      line(stamp(c.at, r.zone) + ' ' + c.method);
    }
  }
  line('Room postings excluded from collections.');
  line('Refunds follow the original capture.');
  const capacity = Math.floor((height - 2 * pad) / step) - 1;
  for (let i = 0; i < lines.length; i += capacity) {
    const chunk = lines.slice(i, i + capacity),
      h = roll ? 2 * pad + (chunk.length + 1) * step : height;
    const page = pdf.addPage([width, h]);
    let y = h - pad - text;
    for (const { a, b, bold } of chunk) {
      const font = bold ? strong : normal;
      page.drawText(a, { x: pad, y, size: text, font });
      page.drawText(b, { x: width - pad - font.widthOfTextAtSize(b, text), y, size: text, font });
      y -= step;
    }
    page.drawText(
      r.kind + '   ' + (i / capacity + 1) + ' / ' + Math.ceil(lines.length / capacity),
      { x: pad, y, size: text, font: normal },
    );
  }
  return (await pdf.save()).slice().buffer;
}
