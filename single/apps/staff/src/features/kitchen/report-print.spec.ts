import { it, expect, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { standardStyle, RECEIPT_DESIGNS, RECEIPT_PAPERS } from '@hotelqr/contracts';
import { kitchenPdf, kitchenReport } from './report-print.js';
import { formats } from './service-reports.js';
import type { Daily } from './daily.js';
import { documentPdf } from '../../desktop/summary-document.js';

const amount = {
  items: 120000,
  service: 10000,
  total: 130000,
  vat: 8500,
  tip: 0,
  due: 30000,
  credit: 0,
};
const at = '2027-01-01T09:00:00Z';
const transaction = {
  ...amount,
  number: 'ABC-15',
  dailyNumber: '00155',
  placed: at,
  stage: 'ready',
  origin: 'Inner Bar',
  executive: false,
  incoming: true,
  split: true,
  lines: [{ ...amount, name: 'Catfish', qty: 1, removed: false }],
};
const d: Daily = {
  today: '2027-01-01',
  day: '2027-01-01',
  property: 'QA Hotel',
  outlet: 'Restaurant',
  zone: 'Africa/Lagos',
  issued: at,
  from: at,
  to: '2027-01-02T06:00:00Z',
  shiftLabel: 'My shift',
  paper: '80mm',
  tickets: 2,
  incoming: 1,
  executive: 1,
  stages: { Ready: 2 },
  items: [
    {
      name: 'Catfish',
      station: 'hot',
      units: 2,
      removed: 0,
      archived: 0,
      executive: 1,
      incoming: 1,
      ready: 2,
    },
  ],
  transactions: [
    transaction,
    { ...transaction, executive: true, incoming: false, split: false, number: 'ABC-16', due: 0 },
  ],
  breakfast: { meals: [{ meal: 'Toast', qty: 4, status: 'served' }], charges: [] },
  style: { ...standardStyle('summary'), footer: 'QA FOOTER', copies: 1 },
};
it('keeps kitchen sales, executive value and outstanding separate', () => {
  const report = kitchenReport(d, 'Cook', formats[1]!, 'r');
  expect(report.totals).toMatchObject({
    sales: 130000,
    vat: 8500,
    service: 10000,
    outstanding: 30000,
  });
  expect(report.kitchenData?.executive).toBe(130000);
  expect(report.daily?.incoming).toBe(130000);
});
it.each(RECEIPT_DESIGNS)(
  'uses the shared $id report design for every kitchen format',
  async ({ id }) => {
    const spy = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      for (const paper of Object.keys(RECEIPT_PAPERS)) {
        for (const mode of formats) {
          spy.mockClear();
          const bytes = await kitchenPdf({ ...d, design: id }, 'Cook', mode, 'r', paper);
          const labels = spy.mock.calls.map(([s]) => s).join(' ');
          expect(labels).toContain('QA FOOTER');
          expect(labels).toContain('SUPERVISOR CERTIFICATION');
          expect(labels).toContain('Supervisor signature');
          expect(labels).toContain('Africa/Lagos');
          expect(labels).toContain('Shift');
          expect(labels.includes('BREAKFAST DAILY SUMMARY')).toBe(mode === formats[5]);
          if (mode === formats[0] || mode === formats[1])
            for (const s of [
              'MY SALES',
              'INCOMING SPLIT ORDERS',
              'VAT REPORT',
              'KITCHEN PRODUCTION',
            ])
              expect(labels).toContain(s);
          if (mode === formats[2] || mode === formats[4]) {
            for (const s of [
              'ORDER REPORT',
              'SPLIT BY ORIGIN',
              'Service charge',
              'VAT on orders',
              'EXECUTIVE ORDERS',
              'ABC-15',
              '00155',
              '1,300.00',
            ])
              expect(labels).toContain(s);
            expect(labels.includes('Catfish')).toBe(mode === formats[4]);
          }
          if (mode === formats[3]) expect(labels).toContain('ITEMS SOLD');
          if (mode === formats[5]) expect(labels).toContain('Toast');
          expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
        }
      }
    } finally {
      spy.mockRestore();
    }
  },
  90000,
);
it('never labels station printouts as breakfast when register data is present', async () => {
  const pdf = await documentPdf(
    { ...d, stationLines: ['Food'], title: 'KITCHEN PREPARATION LIST', kind: 'X' },
    'main',
    '58mm',
  );
  expect((await PDFDocument.load(pdf)).getTitle()).toContain('KITCHEN PREPARATION LIST');
});
