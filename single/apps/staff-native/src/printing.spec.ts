import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { scope } from './policy';
import { kinds, printPath, routeFor, isCopy, reprintStamp, savedCopy, type Job } from './printing';
import { documentPdf, fields, sheet, type Report } from '../../staff/src/desktop/summary-document';
const outlet = { id: 'a', propertyId: 'hotel', nameI18n: { en: 'Pool' }, isAcceptingOrders: true };
const choices = (role: string, id = 'a') =>
  kinds(
    scope(
      { id: 's', name: '', email: '', roles: [{ role, propertyId: 'hotel', outletId: id }] },
      outlet,
    ),
  );
describe('Print centre', () => {
  it('exposes each station only within its outlet', () => {
    expect(choices('kitchen')).toEqual(['kot']);
    expect(choices('bar')).toEqual(['bot']);
    expect(choices('runner')).toEqual([]);
    expect(choices('accountant')).toEqual(['reconciliation']);
    expect(choices('manager')).toEqual(['kot', 'bot', 'reconciliation']);
    expect(choices('cashier')).toEqual(['auto', 'check', 'sales', 'vat', 'digital', 'refund']);
    expect(choices('manager', 'b')).toEqual([]);
  });
  it('separates rolls and full pages and requests marked copies', () => {
    expect(routeFor('bot')).toBe('bar');
    expect(routeFor('kot')).toBe('kitchen');
    expect(printPath('a', '1', 'digital', '58mm')).toMatch(/document=digital&paper=a4$/);
    expect(printPath('a', '2', 'check', '76mm', true)).toMatch(
      /document=check&paper=76mm&reprint=1$/,
    );
    expect(printPath('a', 'A/B')).toMatch(/A%2FB$/);
    expect(() => printPath('a', '')).toThrow();
  });
  it('treats a potentially interrupted send as a prior job but allows a new receipt after a check', () => {
    const jobs = [{ orderId: '1', kind: 'check', state: 'Interrupted' }] as Job[];
    expect(isCopy(jobs, '1', 'check')).toBe(true);
    expect(isCopy(jobs, '1', 'sales')).toBe(false);
    expect(isCopy(jobs, '2', 'check')).toBe(false);
  });
  it('uses the same property clock as RC20 at midnight and across daylight saving', () => {
    const at = Date.parse('2026-12-17T23:59:00Z');
    expect(reprintStamp('Africa/Lagos', at)).toBe('18 Dec 2026, 00:59');
    expect(reprintStamp('America/New_York', at)).toBe('17 Dec 2026, 18:59');
    expect(reprintStamp('America/New_York', Date.parse('2026-07-17T23:59Z'))).toBe(
      '17 Jul 2026, 19:59',
    );
    for (const zone of ['', 'not-a-zone']) expect(() => reprintStamp(zone, at)).toThrow();
  });
  it('keeps a single complete set for offline copies of collated checks', async () => {
    const p = await PDFDocument.create();
    for (const height of [240, 100, 240, 100]) p.addPage([226, height]);
    const uri = await p.saveAsBase64({ dataUri: true });
    const copy = await savedCopy({ uri, copies: 2 }, 'Africa/Lagos', Date.now());
    expect((await PDFDocument.load(copy)).getPages().map((v) => v.getHeight())).toEqual([258, 118]);
    await expect(savedCopy({ uri, copies: 3 }, 'Africa/Lagos', Date.now())).rejects.toThrow();
  });
  it('marks every offline page without cropping original content', async () => {
    const p = await PDFDocument.create();
    p.addPage([226, 240]);
    p.addPage([226, 100]);
    const copy = await savedCopy(
      { uri: await p.saveAsBase64({ dataUri: true }), at: 0 },
      'Africa/Lagos',
      Date.now(),
    );
    const marked = await PDFDocument.load(copy);
    expect(marked.getPages().map((v) => v.getHeight())).toEqual([258, 118]);
  });
  it('renders final variance, Excel and three roll widths from the desktop report', async () => {
    const report: Report = {
      kind: 'Z',
      scope: 'shift',
      zone: 'Africa/Lagos',
      outlet: 'Pool',
      outletId: 'a',
      currency: 'NGN',
      property: 'Sample',
      from: '2026-01-02T00:00:00Z',
      to: '2026-01-02T03:00:00Z',
      issued: '2026-01-02T03:00:00Z',
      paper: '80mm',
      totals: {
        orders: 1,
        cancelled: 0,
        sales: 100,
        vat: 0,
        service: 0,
        credits: 0,
        outstanding: 0,
        cash: 100,
        transfer: 0,
        terminal: 0,
        online: 0,
        room: 0,
        payout: 0,
        refunded: 0,
        net: 100,
      },
      items: [{ name: 'Tea & cake', qty: 1, amount: 100 }],
      bills: [],
      receipts: [],
      till: { name: 'A', opening: 0, expected: 100, counted: 90 },
    };
    expect(fields(report)).toContainEqual(['Variance', -10]);
    expect([...new Uint8Array(await sheet(report)).slice(0, 4)]).toEqual([80, 75, 3, 4]);
    for (const width of [58, 76, 80]) {
      const pdf = await PDFDocument.load(await documentPdf(report, false, width + 'mm'));
      expect(pdf.getPage(0).getWidth()).toBeCloseTo((width * 72) / 25.4);
    }
  });
});
