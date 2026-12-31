import { PDFDocument, PDFPage } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { itemCounts, stockMovements } from './item-counts.js';
import {
  billState,
  dailyBlocks,
  sheet,
  documentPdf,
  summaryPrintReference,
  type Report,
} from './summary-document.js';

const at = '2026-12-17T10:00:00Z';
const total = 9290698;
const report: Report = {
  kind: 'X',
  scope: 'outlet',
  property: 'Example Hotel',
  outlet: 'Inner Bar',
  outletId: 'bar',
  zone: 'Africa/Lagos',
  currency: 'NGN',
  paper: '80mm',
  from: at,
  to: at,
  issued: at,
  totals: {
    orders: 1,
    cancelled: 0,
    sales: total,
    vat: 593023,
    service: 790698,
    credits: 0,
    outstanding: 0,
    cash: 0,
    transfer: 0,
    terminal: total,
    online: 0,
    room: 0,
    payout: 0,
    refunded: 0,
    net: total,
  },
  items: [
    {
      name: 'A long item description that needs to wrap on thermal paper',
      qty: 1,
      amount: 8500000,
    },
  ],
  bills: [
    {
      number: 'Example',
      at,
      amount: total,
      status: 'delivered',
      due: 0,
      split: true,
      breakfast: true,
    },
  ],
  receipts: [{ number: 'Example', at, method: 'POS', amount: total }],
};

describe('Daily summary printing', () => {
  it('sends long overnight shift references within the desktop queue limit', async () => {
    const day = '2026-12-23T07:00:00.000Z';
    const reference =
      'Summary-mine-2026-12-23-2026-12-24-' +
      day +
      '-2026-12-24T10:00:00.000Z-11111111-1111-4111-8111-111111111111';
    expect(reference.length).toBeGreaterThan(120);
    const key = await summaryPrintReference(reference, day, 'full');
    expect(key.length).toBeLessThanOrEqual(120);
    expect(await summaryPrintReference(reference, day, 'full')).toEqual(key);
    expect(await summaryPrintReference(reference, day, 'items')).not.toEqual(key);
    expect(await summaryPrintReference(reference + 'x', day, 'full')).not.toEqual(key);
    expect(await summaryPrintReference('Earlier-report-id', day, 'payments')).toEqual(
      'Earlier-report-id-payments',
    );
  });

  it.each(['76mm', '80mm'])(
    'preserves %s media while fitting the 72 mm print head',
    async (paper) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        const pdf = await PDFDocument.load(await documentPdf(report, true, paper));
        expect(pdf.getPage(0).getWidth()).toBeCloseTo((parseInt(paper, 10) * 72) / 25.4);
        expect(draw.mock.calls.filter(([value]) => value === '92,906.98')).toHaveLength(7);
        for (const [value, opts] of draw.mock.calls) {
          const end = opts!.x! + opts!.font!.widthOfTextAtSize(value, opts!.size!);
          expect(end).toBeLessThanOrEqual((72 * 72) / 25.4 - 12 + 0.1);
        }
      } finally {
        draw.mockRestore();
      }
    },
  );
});

describe('Daily summary layout', () => {
  it.each(['58mm', '76mm', '80mm', 'a4', 'a5', 'letter'])(
    'keeps widgets, all rows and amounts inside %s',
    async (paper) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        const r: Report = {
          ...report,
          operator: 'Sample Cashier',
          preparedBy: 'Supervisor',
          kind: 'Z',
          bills: Array.from({ length: 66 }, (_, i) => ({
            ...report.bills[0]!,
            number: 'DEMO-SHIFT-00000-' + i,
          })),
          receipts: [{ ...report.receipts[0]!, method: 'transfer', amount: 123456789012 }],
          items: [
            {
              name: 'Roasted chicken with green peppers and rice',
              qty: 1245,
              amount: 123456789012,
            },
          ],
        };
        const pdf = await PDFDocument.load(await documentPdf(r, true, paper));
        expect(pdf.getPageCount()).toBeGreaterThan(1);
        const values = draw.mock.calls.map(([s]) => s);
        expect(values).toEqual(
          expect.arrayContaining([
            'SAMPLE CASHIER',
            'SUPERVISOR',
            'DAILY SUMMARY',
            'ITEMS SOLD',
            'ORDERS',
            'PAYMENTS',
            'Z · Final',
            'Units sold',
            'Payments',
            '1,234,567,890.12',
          ]),
        );
        expect(values.some((s) => s.includes('Bank transfer'))).toBe(true);
        expect(values.filter((s) => s.startsWith('DEMO-SHIFT'))).toHaveLength(66);
        const limit = paper.endsWith('mm')
          ? (Math.min(parseInt(paper), 72) * 72) / 25.4 - 12
          : pdf.getPage(0).getWidth() - 32;
        for (const [s, o] of draw.mock.calls) {
          expect(o!.x!).toBeGreaterThanOrEqual((paper.endsWith('mm') ? 12 : 32) - 0.01);
          expect(o!.x! + o!.font!.widthOfTextAtSize(s, o!.size!)).toBeLessThanOrEqual(limit + 0.01);
          expect(o!.y!).toBeGreaterThan(0);
        }
      } finally {
        draw.mockRestore();
      }
    },
  );
  it('keeps the compact option and a readable name if the logo is missing', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await documentPdf(report, false);
      const values = draw.mock.calls.map(([s]) => s);
      expect(values).toContain(report.property);
      expect(values).not.toContain('ITEMS SOLD');
      expect(values).not.toContain('ORDERS');
      expect(values).not.toContain('PAYMENTS');
    } finally {
      draw.mockRestore();
    }
  });
});

describe('Separate daily printouts', () => {
  it.each(['full', 'main', 'orders', 'payments', 'items'] as const)(
    'includes only the requested sections for %s',
    async (variant) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        await documentPdf(
          { ...report, scope: 'mine_all', outlet: 'All my outlets' },
          variant,
          '58mm',
        );
        const lines = draw.mock.calls.map(([line]) => line);
        expect(lines.includes('ITEMS SOLD')).toBe(['full', 'items'].includes(variant));
        expect(lines.includes('ORDERS')).toBe(['full', 'orders'].includes(variant));
        expect(lines.includes('PAYMENTS')).toBe(['full', 'payments'].includes(variant));
        expect(lines.includes('SALES')).toBe(!['payments', 'items'].includes(variant));
        expect(lines.includes('COLLECTIONS')).toBe(!['orders', 'items'].includes(variant));
      } finally {
        draw.mockRestore();
      }
    },
  );
});

it.each(['58mm', '76mm', '80mm', 'a5', 'a4', 'letter'])(
  'prints regular, circled executive and total counts separately from sales on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    const circle = vi.spyOn(PDFPage.prototype, 'drawCircle');
    try {
      const pdf = await PDFDocument.load(
        await documentPdf(
          {
            ...report,
            items: [
              { name: 'Grilled fish', qty: 2, amount: 420000 },
              { name: 'Internal · Grilled fish', qty: 3, amount: 600000 },
              { name: 'Internal · Dinner', qty: 1, amount: 90000, executive: true },
            ],
          },
          'items',
          paper,
        ),
      );
      expect(circle).toHaveBeenCalledTimes(2);
      expect(pdf.getTitle()).toContain('ITEMS SOLD REPORT');
      const values = draw.mock.calls.map(([line]) => line);
      expect(values).toEqual(
        expect.arrayContaining([
          'Grilled fish',
          'Dinner',
          'Units sold',
          '2',
          '3',
          '5',
          'Executive units',
          '4',
          'Total units',
          '6',
          '4,200.00',
          '6,900.00',
        ]),
      );
      expect(values.join(' ')).not.toMatch(/Internal|ORDERS|PAYMENTS|COLLECTIONS/);
    } finally {
      circle.mockRestore();
      draw.mockRestore();
    }
  },
);

it.each(['58mm', '76mm', '80mm', 'a5', 'a4', 'letter'])(
  'labels weekly and monthly summaries on %s',
  async (paper) => {
    for (const title of ['Weekly summary', 'Monthly summary']) {
      const pdf = await PDFDocument.load(await documentPdf({ ...report, title }, 'full', paper));
      expect(pdf.getTitle()).toContain(title.toUpperCase());
    }
  },
);

it.each(['58mm', '76mm', '80mm', 'a4', 'a5', 'letter'])(
  'prints the overnight shift cutoff exactly on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const timed = {
        ...report,
        timed: true,
        title: 'Shift summary',
        from: '2025-12-31T21:00:00Z',
        to: '2026-01-01T05:00:00Z',
        printedAt: '2026-01-03T12:30:00Z',
      };
      await documentPdf(timed, 'payments', paper);
      const text = draw.mock.calls.map(([value]) => value).join(' ');
      expect(text).toContain('Date Printed');
      expect(text).toContain('03 Jan 2026 13:30');
      expect(text).toContain('Report Date 31 Dec 2025');
      expect(text).toContain('Shift 31 Dec 2025 22:00 – 01 Jan 2026 06:00');
      expect(text).toContain('End time excluded');
    } finally {
      draw.mockRestore();
    }
  },
);
it.each(['58mm', '76mm', '80mm', 'a4'])('prints pending balances only on %s', async (paper) => {
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const bill = { ...report.bills[0]!, destination: 'Room 314', method: 'manual_pos' };
    const bytes = await documentPdf(
      {
        ...report,
        totals: { ...report.totals, outstanding: 50000 },
        bills: [
          { ...bill, number: 'PAID-ORDER', due: 0 },
          { ...bill, number: 'DUE314', due: 50000 },
        ],
      },
      'pending',
      paper,
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
    const printed = draw.mock.calls.map(([s]) => s).join(' ');
    expect(printed).toContain('DUE314');
    expect(printed).not.toContain('PAID-ORDER');
    expect(printed).not.toContain('COLLECTIONS');
  } finally {
    draw.mockRestore();
  }
});

it('keeps unavailable, internal and cancelled balances distinct from paid orders', () => {
  const bill = report.bills[0]!;
  expect(billState(bill)).toBe('Paid');
  expect(billState({ ...bill, due: 1 })).toBe('Partial');
  expect(billState({ ...bill, due: bill.amount })).toBe('Pending');
  expect(billState({ ...bill, due: undefined })).toBe('');
  expect(billState({ ...bill, status: 'voided' })).toBe('');
  expect(billState({ ...bill, method: 'owner_internal' })).toBe('Executive order');
  expect(billState({ ...bill, amount: 0 })).toBe('No charge');
});

it('keeps executive usage separate even for sealed reports and exports', async () => {
  const items = [
    { name: 'Rice', qty: 2, amount: 20000 },
    { name: 'Internal · Rice', qty: 3, amount: 30000 },
    { name: 'Internal · Soda', qty: 1, amount: 15000, executive: false },
  ];
  const result = itemCounts(items);
  expect(result.totals).toEqual({
    regular: 3,
    executive: 3,
    total: 6,
    sales: 35000,
    internal: 30000,
  });
  expect(result.lines.find((i) => i.name === 'Rice')).toMatchObject({
    regular: 2,
    executive: 3,
    total: 5,
    sales: 20000,
    internal: 30000,
  });
  const { unzipSync, strFromU8 } = await import('fflate');
  const doc = unzipSync(
    new Uint8Array(
      await sheet({
        ...report,
        items,
        bills: [{ ...report.bills[0]!, number: 'EX-123', method: 'owner_internal', amount: 30000 }],
      }),
    ),
  );
  const xml = strFromU8(doc['xl/worksheets/report.xml']!);
  expect(xml).toContain('Executive value');
  const executive = xml.split('</row>').find((row) => row.includes('EX-123'))!;
  expect(executive).toContain('<v>0</v>');
  expect(executive).toContain('<v>300</v>');
});

it.each(['a4', '80mm'])(
  'collates %s report pages per print copy and keeps one set for download',
  async (paper) => {
    const { standardStyle } = await import('@hotelqr/contracts');
    const r = { ...report, style: { ...standardStyle('summary'), copies: 2 } };
    const printed = await PDFDocument.load(await documentPdf(r, true, paper));
    const saved = await PDFDocument.load(await documentPdf(r, true, paper, false));
    expect(printed.getPageCount()).toBe(saved.getPageCount() * 2);
  },
);

it.each(['58mm', '76mm', '80mm', 'a4', 'a5', 'letter'])(
  'keeps bar balances separate and shows zero versus unknown on %s',
  async (paper) => {
    const items = [
      {
        name: 'Water',
        qty: 1,
        amount: 10000,
        stock: { stockOutlet: 'Inner', sku: 'W', before: 1, added: 0, after: 0 },
      },
      {
        name: 'Water',
        qty: 2,
        amount: 20000,
        stock: { stockOutlet: 'Pool', sku: 'W', before: null, after: 18 },
      },
    ];
    expect(itemCounts(items).lines).toHaveLength(2);
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await documentPdf({ ...report, items }, 'items', paper);
      const output = draw.mock.calls
        .map(([s]) => s)
        .join(' ')
        .replace(/\s+/g, ' ');
      expect(output).not.toMatch(/Stock before:|After:|\bReg\b/);
      expect(output).toContain('SOLD EXEC TOTAL ST-B4 ADDED ST-A VERIFIED CHECK');
      expect(output).toContain('Water · Inner · W');
      expect(output).toContain('Water · Pool · W');
      for (const [amount, counts] of [
        ['100.00', ['1', '0', '1', '1', '0', '0']],
        ['200.00', ['2', '0', '2', 'N/A', 'N/A', '18']],
      ] as const) {
        const start = draw.mock.calls.findIndex(
          ([value]) => value === 'Water · ' + (amount === '100.00' ? 'Inner' : 'Pool') + ' · W',
        );
        const first = draw.mock.calls[start]![1]!;
        const price = draw.mock.calls[start + 1]!;
        expect(price[0]).toBe(amount);
        expect(first.y).toBeCloseTo(price[1]!.y!);
        const values = draw.mock.calls.slice(start + 2, start + 8);
        expect(values.map(([v]) => v)).toEqual(counts);
        expect(new Set(values.map(([, opts]) => opts!.y)).size).toBe(1);
      }
    } finally {
      draw.mockRestore();
    }
  },
);

it.each(['58mm', '80mm', 'a4'])(
  'prints split origins before combined sales and unsold movements on %s',
  async (paper) => {
    const spy = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const r = {
        ...report,
        bills: [{ ...report.bills[0]!, splitSource: 'Pool' }],
        items: [
          {
            name: 'Exotic',
            qty: 0,
            amount: 0,
            stock: {
              sku: 'E',
              stockOutlet: 'Pool',
              before: 12,
              added: 0,
              transferredOut: 5,
              after: 7,
            },
          },
        ],
      };
      await documentPdf(r, 'main', paper);
      const values = spy.mock.calls.map(([v]) => v);
      expect(values).toContain('From Pool (1)');
      expect(values.indexOf('ORDER SALES')).toBeLessThan(values.indexOf('OUTSTANDING'));
      expect(values.indexOf('OUTSTANDING')).toBeLessThan(values.indexOf('SALES'));
      spy.mockClear();
      await documentPdf(r, 'items', paper);
      expect(spy.mock.calls.map(([v]) => v)).toEqual(
        expect.arrayContaining(['Exotic', '12', '7', 'Transfer out -5']),
      );
    } finally {
      spy.mockRestore();
    }
  },
);

it.each(['58mm', '80mm', 'a4'])(
  'keeps split subtotals distinct from combined totals and repeats the header on %s',
  async (paper) => {
    const spy = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const r = {
        ...report,
        bills: Array.from({ length: 52 }, (_, i) => ({
          ...report.bills[0]!,
          splitSource: 'Outside Pool Bar with an extended outlet name ' + i,
          due: i ? 0 : 5000,
        })),
      };
      await documentPdf(r, 'main', paper);
      const lines = spy.mock.calls.map(([v]) => v);
      expect(lines.filter((v) => v === 'SPLIT BY ORIGIN').length).toBeGreaterThan(1);
      expect(lines).toContain('Split subtotal (52)');
      expect(lines.indexOf('Split subtotal (52)')).toBeLessThan(lines.indexOf('SALES'));
      expect(lines).toContain('1 unpaid');
      spy.mockClear();
      await documentPdf(r, 'pending', paper);
      const pending = spy.mock.calls.map(([v]) => v);
      expect(pending).toContain('Split subtotal (1)');
      expect(pending).not.toContain('ORDER SALES');
    } finally {
      spy.mockRestore();
    }
  },
);

it.each(['58mm', '76mm', '80mm', 'a5', 'a4', 'letter'])(
  'prints only unsold balances with the same stock columns on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const unsoldItems = Array.from({ length: 42 }, (_, i) => ({
        name: 'Idle ' + i,
        qty: 0,
        amount: 0,
        stock: { sku: 'stock-' + i, stockOutlet: 'Inner Bar', before: i, added: 0, after: i },
      }));
      const pdf = await PDFDocument.load(
        await documentPdf(
          { ...report, items: [{ name: 'Sold product', qty: 1, amount: 1000 }], unsoldItems },
          'unsold',
          paper,
        ),
      );
      expect(pdf.getTitle()).toContain('ITEMS NOT SOLD REPORT');
      const text = draw.mock.calls.map(([line]) => line);
      expect(text).toEqual(
        expect.arrayContaining([
          'Idle 0',
          'Idle 41',
          'STOCK MOVEMENTS',
          'SUPERVISOR CERTIFICATION',
          'Supervisor name',
          'Supervisor signature',
          'Date and time',
          'Differences / action taken',
          paper.endsWith('mm') ? 'Supervisor signature' : 'SUPERVISOR SIGNATURE',
          'SOLD',
          'EXEC',
          'TOTAL',
          'ST-B4',
          'ADDED',
          'ST-A',
          'VERIFIED',
          'CHECK',
        ]),
      );
      expect(text).not.toContain('Sold product');
      expect(text).not.toContain('PAYMENTS');
      expect(text.filter((s) => s === 'ITEMS NOT SOLD').length).toBeGreaterThan(1);
    } finally {
      draw.mockRestore();
    }
  },
);
it('does not substitute sales for a missing stock snapshot', async () => {
  await expect(documentPdf(report, 'unsold', '80mm')).rejects.toThrow('no saved stock');
});

it('reports transfers once and preserves net movements when opening stock is unknown', () => {
  const { lines } = itemCounts([
    {
      name: 'Juice',
      qty: 0,
      amount: 0,
      stock: {
        sku: 'J',
        stockOutlet: 'Bar',
        before: null,
        added: 8,
        transferredIn: 5,
        transferredOut: 2,
        returns: 1,
        adjustments: -1,
        damages: 1,
        netMovement: 4,
        after: 4,
      },
    },
  ]);
  expect(stockMovements(lines)).toEqual([
    {
      name: 'Juice',
      changes: [
        'Added +3',
        'Transfer in +5',
        'Returns +1',
        'Transfer out -2',
        'Damage / waste -1',
        'Adjustment -1',
        'Other movement -1',
      ],
      net: '+4',
    },
  ]);
});

it.each(['58mm', '76mm', '80mm', 'a4'])(
  'separates incoming and outgoing value from collections on %s',
  async (paper) => {
    const spy = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const r = {
        ...report,
        totals: { ...report.totals, sales: 20200000, review: 5290000, net: 25450000 },
        splitFlows: [
          {
            incoming: true,
            outlet: 'Pool Bar',
            orders: 4,
            sales: 700000,
            executive: 2550000,
            due: 0,
          },
          {
            incoming: false,
            outlet: 'Kitchen',
            orders: 1,
            sales: 500000,
            executive: 0,
            due: 100000,
          },
        ],
      };
      await documentPdf(r, 'main', paper);
      expect(spy.mock.calls.map(([s]) => s)).toEqual(
        expect.arrayContaining([
          'SALES + EXECUTIVE ORDERS',
          '254,900.00',
          'INCOMING SPLIT ORDERS',
          'From Pool Bar (4)',
          '32,500.00',
          'OUTGOING SPLIT ORDERS',
          'To Kitchen (1)',
          '5,000.00',
          '254,500.00',
        ]),
      );
    } finally {
      spy.mockRestore();
    }
  },
);

it.each([
  ['full', 'orders, items sold'],
  ['main', 'sales, executive orders'],
  ['orders', 'listed orders'],
  ['payments', 'receipts and payment records'],
  ['items', 'quantities sold'],
  ['unsold', 'no unsold items to list'],
  ['pending', 'unpaid orders'],
] as const)(
  'keeps the %s certification and signature together on the last page',
  async (variant, wording) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      for (const paper of ['58mm', '76mm', '80mm', 'a5', 'a4', 'letter']) {
        draw.mockClear();
        await documentPdf({ ...report, unsoldItems: [], marked: true }, variant, paper);
        const lines = draw.mock.calls.map(([s]) => s);
        const start = lines.indexOf('SUPERVISOR CERTIFICATION');
        expect(start).toBeGreaterThan(0);
        expect(lines.lastIndexOf('SUPERVISOR CERTIFICATION')).toBe(start);
        const end = lines.indexOf('Date and time', start);
        expect(end).toBeGreaterThan(start);
        const block = lines.slice(start, end + 1).join(' ');
        expect(block).toContain('I certify that I independently checked');
        expect(block).toContain(wording);
        expect(block).toContain(
          'Differences / action taken Supervisor name Supervisor signature Date and time',
        );
        expect(new Set(draw.mock.contexts.slice(start, end + 1)).size).toBe(1);
        expect(draw.mock.contexts[end]).toBe(draw.mock.contexts.at(-1));
      }
    } finally {
      draw.mockRestore();
    }
  },
);

it.each(['58mm', '76mm', '80mm', 'a4'] as const)('two-part daily report %s', async (paper) => {
  const spy = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const bytes = await documentPdf(
      {
        ...report,
        outlet: 'Restaurant',
        daily: {
          incoming: 700000,
          incomingVat: 40000,
          breakfast: 1000000,
          showBreakfast: true,
          service: 500000,
        },
        totals: { ...report.totals, sales: 10700000, review: 1440000 },
        splitFlows: [
          { incoming: true, outlet: 'Pool Bar', orders: 1, sales: 700000, due: 0, executive: 0 },
          { incoming: false, outlet: 'Inner Bar', orders: 1, sales: 350000, due: 0, executive: 0 },
        ],
        bills: [
          {
            at,
            number: 'EX-102',
            amount: 1440000,
            status: 'Internal · review',
            method: 'owner_internal',
          },
        ],
      },
      'main',
      paper,
    );
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    const printed = spy.mock.calls.map((c) => c[0]).join('|');
    expect(printed).toMatch(
      /MY SALES.*NGN.*Breakfast.*85,000.00.*Service Charge.*TOTAL.*100,000.00.*INCOMING SPLIT ORDERS.*TOTAL.*7,000.00.*OUTGOING SPLIT ORDERS.*TOTAL.*3,500.00.*EXECUTIVE ORDERS.*EX-102.*RESTAURANT TOTAL SALES.*107,000.00.*VAT REPORT.*SALES \+ EXECUTIVE ORDERS.*COLLECTIONS.*SUPERVISOR CERTIFICATION/,
    );
  } finally {
    spy.mockRestore();
  }
});

it('totals both split directions without treating balances as additional sales', () => {
  const r = {
    ...report,
    daily: { incoming: 500, service: 0, showBreakfast: false, breakfast: 0, incomingVat: 0 },
  };
  expect(
    dailyBlocks(r)
      .slice(1, 3)
      .map((b) => b.total),
  ).toEqual([0, 0]);
  const blocks = dailyBlocks({
    ...r,
    splitFlows: [
      { incoming: true, outlet: 'A', orders: 2, sales: 200, executive: 100, due: 150 },
      { incoming: true, outlet: 'B', orders: 1, sales: 300, executive: 0, due: 100 },
      { incoming: false, outlet: 'C', orders: 1, sales: 250, executive: 100, due: 50 },
    ],
  });
  expect(blocks.slice(0, 5).map((b) => b.total)).toEqual([total - 500, 600, 350, undefined, total]);
});

const countedReport: Report = {
  ...report,
  operator: 'Sam',
  items: [
    {
      name: 'Flying Fish',
      qty: 2,
      amount: 300000,
      stock: {
        sku: 'F1',
        stockOutlet: 'Pool',
        before: 3,
        added: 20,
        after: 21,
        entries: [
          { at, action: 'Received', quantity: 24, staff: 'System' },
          { at, action: 'Sold', quantity: -1, staff: 'Sam' },
          { at, action: 'Sold', quantity: -1, staff: 'Sam' },
          { at, action: 'Receipt correction', quantity: -4, staff: 'System' },
        ],
      },
    },
    {
      name: 'Berry',
      qty: 1,
      amount: 250000,
      stock: {
        sku: 'F2',
        stockOutlet: 'Pool',
        before: 6,
        added: 0,
        after: 2,
        other: -2,
        adjustments: -1,
        entries: [
          { at, action: 'Sold', quantity: -1, staff: 'Sam' },
          { at, action: 'Sold', quantity: -2, staff: 'Anne' },
          { at, action: 'Reclassified', quantity: -1, staff: 'System' },
        ],
      },
    },
  ],
};
it.each(['58mm', '80mm', 'a4'])(
  'shows corrected receipts, individual sellers and count space on %s reprints',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await documentPdf({ ...countedReport, marked: true }, 'items', paper, false);
      const output = draw.mock.calls
        .map(([t]) => t)
        .join(' ')
        .replace(/\s+/g, ' ');
      expect(output).toContain('2 0 2 3 20 21');
      expect(output).toContain('Original receipt +24 · System');
      expect(output).toContain('Receipt correction -4 · System');
      expect(output).toContain('Net received 20');
      expect(output).toContain('Sold -2 · Sam');
      expect(output).toContain('Sold -2 · Anne');
      expect(output).toContain('Reclassified -1 · System');
      expect(output).toContain('Count Variance');
      expect(output).not.toContain('Other outlet movement');
    } finally {
      draw.mockRestore();
    }
  },
);
it('keeps every dated stock entry in the workbook even when the receipt groups them', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  const doc = unzipSync(new Uint8Array(await sheet(countedReport)));
  const xml = strFromU8(doc['xl/worksheets/report.xml']!);
  const details = xml.split('Stock movements').at(-1)!;
  expect(details.match(/>Sam</g)).toHaveLength(3);
  expect(details.match(/>Anne</g)).toHaveLength(1);
  expect(details.match(/>System</g)).toHaveLength(3);
  expect(details).toContain('Receipt correction');
});

it('prints and exports the hotel breakfast service date without converting it to the terminal date', async () => {
  const r = {
    ...report,
    from: '2026-12-29T23:30:00Z',
    to: '2026-12-31T10:00:00Z',
    daily: {
      incoming: 0,
      incomingVat: 0,
      service: 0,
      breakfast: 1100000,
      showBreakfast: true,
      breakfastDate: '2026-12-30',
    },
  };
  expect(dailyBlocks(r)[0]!.lines[0]).toEqual(['Breakfast · 30 Dec 2026', 1100000]);
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    await documentPdf({ ...r, marked: true }, 'main', '76mm', false);
    expect(draw.mock.calls.map(([s]) => s).join(' ')).toContain('Breakfast · 30 Dec 2026');
  } finally {
    draw.mockRestore();
  }
  const { unzipSync, strFromU8 } = await import('fflate');
  const doc = unzipSync(new Uint8Array(await sheet(r)));
  expect(strFromU8(doc['xl/worksheets/report.xml']!)).toContain('Breakfast · 30 Dec 2026');
});
