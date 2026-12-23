import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import { ReportRenderer, reportCsv, reportXlsx } from './report-renderer.js';
import { ReportCrypto, ReportStorage, type ReportObjectStore } from './report-storage.js';
import type { ReportSnapshot } from '@hotelqr/contracts';
export const snapshot: ReportSnapshot = {
  schemaVersion: 'report-v1',
  title: 'Report validation',
  pack: 'finance',
  property: { id: 'test', name: 'Hôtel Test', timeZone: 'UTC' },
  period: {
    from: '2026-10-01',
    to: '2026-10-31',
    start: '2026-10-01T00:00:00Z',
    endExclusive: '2026-11-01T00:00:00Z',
    timeZone: 'UTC',
  },
  generatedAt: '2026-11-02T08:00:00Z',
  revision: 1,
  quality: 'final',
  scope: { outletIds: [], outletNames: ['Restaurant'] },
  warnings: [],
  definitions: ['Currencies are separate.'],
  summary: [{ label: 'Captured', currency: 'NGN', value: '9007199254740993' }],
  tables: [
    {
      id: 'captures',
      title: 'Captured payments',
      columns: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'amountMinor', label: 'Amount', type: 'minor', currencyKey: 'currency' },
        { key: 'currency', label: 'Currency', type: 'text' },
      ],
      rows: [
        {
          name: '=HYPERLINK("https://invalid.test")',
          amountMinor: '9007199254740993',
          currency: 'NGN',
        },
        { name: 'Normal & <valid>', amountMinor: '12345', currency: 'NGN' },
        { name: 'Excel precision boundary', amountMinor: '9007199254740991', currency: 'NGN' },
      ],
    },
  ],
};
describe('report artifacts', () => {
  it('includes print, reporting and shift metadata in report downloads', () => {
    const csv = reportCsv(snapshot).toString('utf8');
    const xlsx = strFromU8(unzipSync(reportXlsx(snapshot))['xl/worksheets/sheet1.xml']!);
    for (const output of [csv, xlsx]) {
      expect(output).toContain('Date Printed');
      expect(output).toContain('Report Date');
      expect(output).toContain('01 Oct 2026 – 31 Oct 2026');
      expect(output).toContain('Shift');
      expect(output).toContain('All shifts');
    }
  });

  it('renders a readable PDF, spreadsheet and complete CSV from the same snapshot', async () => {
    const files = await new ReportRenderer().render(snapshot, [
      'pdf',
      'xlsx',
      'csv',
      'json',
      'zip',
    ]);
    expect((await PDFDocument.load(files.get('pdf')!)).getPageCount()).toBeGreaterThan(0);
    expect(JSON.parse(files.get('json')!.toString())).toEqual(snapshot);
    const xml = unzipSync(reportXlsx(snapshot));
    const sheet = strFromU8(xml['xl/worksheets/sheet2.xml']);
    expect(sheet).toContain('9007199254740993');
    expect(sheet).toMatch(/t="inlineStr"[^>]*><is><t[^>]*>9007199254740991<\/t>/);
    expect(sheet).toContain('inlineStr');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('&amp;');
    const csv = reportCsv(snapshot).toString();
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('9007199254740993');
    expect(Object.keys(unzipSync(files.get('zip')!))).toContain('report.pdf');
  });
  it('paginates large tables with stable repeated headers', async () => {
    const large = {
      ...snapshot,
      tables: [
        {
          ...snapshot.tables[0],
          rows: Array.from({ length: 400 }, (_, i) => ({
            name: `Order ${i}`,
            amountMinor: '12345',
            currency: 'NGN',
          })),
        },
      ],
    };
    const files = await new ReportRenderer().render(large, ['pdf']);
    expect((await PDFDocument.load(files.get('pdf')!)).getPageCount()).toBeGreaterThan(5);
  });
  it('encrypts objects with authenticated object-key binding and detects tampering', async () => {
    const config = new ConfigService({
      privacy: { encryptionKey: Buffer.alloc(32, 7).toString('base64') },
      nodeEnv: 'test',
    });
    const crypto = new ReportCrypto(config);
    const objects = new Map<string, Buffer>();
    const store: ReportObjectStore = {
      configured: () => true,
      put: async (k, v) => {
        objects.set(k, v);
      },
      get: async (k) => objects.get(k)!,
      remove: async (k) => {
        objects.delete(k);
      },
    };
    const storage = new ReportStorage(config, crypto, store);
    await storage.put('a', Buffer.from('private financial report'));
    expect(objects.get('a')!.toString()).not.toContain('private financial report');
    expect((await storage.get('a')).toString()).toBe('private financial report');
    expect(() => crypto.open(objects.get('a')!, 'b')).toThrow();
    const damaged = Buffer.from(objects.get('a')!);
    damaged[damaged.length - 1] ^= 1;
    expect(() => crypto.open(damaged, 'a')).toThrow();
    await expect(storage.probe()).resolves.toEqual({ ready: true });
    expect(objects.size).toBe(1);
  });
});
