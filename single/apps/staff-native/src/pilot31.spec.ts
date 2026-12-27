import { expect, it, vi } from 'vitest';
import {
  checkTicket,
  correction,
  prepRows,
  record31,
  registerPath,
  sendTicket,
  shiftDate,
  type SplitTicket,
} from './pilot31';
import { localPdf, preparation } from './templates';
import { settings, outlet } from '../print-fixtures';
import { PDFDocument } from 'pdf-lib';
const o = { id: 'bar', propertyId: 'hotel' };
it('scopes the register through pagination and encodes free text', () => {
  expect(registerPath(o, 'abc/12&outletId=other', 'today', '', 'manual_pos', 'ready', 2, 10)).toBe(
    '/staff/assisted-orders/all/hotel?day=today&outletId=bar&page=2&pageSize=10&q=abc%2F12%26outletId%3Dother&paymentMethod=manual_pos&status=ready',
  );
  expect(registerPath(o, '', '2026-02-29', '', '', '', 1, 50)).toBe('');
  expect(registerPath(o, '', '2026-04-10', '2026-03-01', '', '', 1, 50)).toBe('');
});
const ticket: SplitTicket = {
  number: 'A1',
  dailyNumber: '0045',
  id: '1',
  revision: 3,
  destination: 'bar',
  source: 'restaurant',
  receiving: 'Pool bar',
  origin: 'Restaurant',
  location: 'Table 7',
  change: 'Added',
  section: 'drinks',
  print_state: 'pending',
  stage: 'waiting',
  auto: true,
  manage: false,
  work: true,
  placedAt: '2026-12-23T01:00:00Z',
  lines: [{ qty: 1, name: 'Malt', options: ['Cold'], notes: 'No ice', allergens: ['barley'] }],
  delta: ['+1 Malt'],
};
it('restricts automated original claims to the receiving station', () => {
  expect(checkTicket(ticket, 'bar', true)).toBe('claim');
  expect(() => checkTicket(ticket, 'other', true)).toThrow();
  for (const change of [
    { work: false },
    { auto: false },
    { print_state: 'claimed' },
    { print_state: 'sent' },
  ])
    expect(() => checkTicket({ ...ticket, ...change }, 'bar', true)).toThrow();
  expect(() => checkTicket({ ...ticket, print_state: 'failed' }, 'bar', false)).toThrow();
  expect(checkTicket({ ...ticket, print_state: 'failed' }, 'bar', false, 'Paper jam')).toBe(
    'reprint',
  );
});
it('does not send paper on claim conflict and never retries an uncertain result', async () => {
  const output = vi.fn(async () => true),
    finish = vi.fn(async () => {});
  await expect(
    sendTicket(
      async () => {
        throw Error('Conflict');
      },
      output,
      finish,
    ),
  ).rejects.toThrow();
  expect(output).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
  await expect(
    sendTicket(
      async () => {},
      async () => false,
      finish,
    ),
  ).rejects.toThrow();
  expect(finish).toHaveBeenCalledWith('failed');
  await expect(
    sendTicket(
      async () => {},
      output,
      async () => {
        throw Error('Lost result');
      },
    ),
  ).rejects.toThrow();
  expect(output).toHaveBeenCalledTimes(1);
});
it.each([58, 76, 80])(
  'prints station, record, changes, allergens and marked copies on %i mm',
  async (width) => {
    const lines = prepRows(ticket, true);
    expect(lines).toEqual(
      expect.arrayContaining([
        '*** REPRINT ***',
        'BAR TICKET',
        'Allergens: barley',
        'Note: No ice',
        '+1 Malt',
        'Record ID: 0045',
      ]),
    );
    const generated = await PDFDocument.load(
      await localPdf(
        settings((width + 'mm') as '58mm' | '76mm' | '80mm'),
        outlet,
        'Staff',
        preparation({ ...ticket, lines: Array(120).fill(ticket.lines[0]) }, true),
      ),
    );
    expect(generated.getPageCount()).toBeGreaterThan(1);
    expect(generated.getPage(0).getWidth()).toBeCloseTo((width * 72) / 25.4);
  },
);
it('binds verified manual corrections to the receipt and revision', () => {
  const b = { revision: 2, paymentId: 'payment', method: 'manual_pos' };
  expect(() => correction(b, 'REF1', 'Fix reference', '')).toThrow();
  expect(correction(b, 'REF1', 'Fix reference', 'Verified')).toMatchObject({
    paymentId: 'payment',
    from: 'manual_pos',
    to: 'manual_transfer',
    revision: 2,
    verified: true,
  });
});
it('captures one collection and guards duplicate and insufficient offline tender', () => {
  const bill = { order: 'a', method: 'cash_on_delivery', revision: 1, amount: 100000 };
  const first = record31([], bill, '1000.50', 1, 'id');
  expect(first.tendered).toBe(100050);
  expect(() => record31([first], bill, '1001', 2, 'other')).toThrow();
  expect(() => record31([], bill, '999', 1, 'id')).toThrow();
  const pos = record31([], { ...bill, method: 'manual_pos' }, 'ref1', 2, 'id');
  expect(pos.reference).toBe('REF1');
  expect(pos.tendered).toBeNull();
  expect(() =>
    record31([pos], { ...bill, order: 'b', method: 'manual_transfer' }, 'REF1', 2, 'id2'),
  ).toThrow();
  expect(shiftDate(Date.parse('2026-01-01T23:10:00Z'), 'Africa/Lagos')).toBe('2026-01-02');
});
it('binds local cash to its original request and refuses ambiguous or duplicate collections', () => {
  const bill = {
    order: null,
    request: 'original',
    method: 'cash_on_delivery',
    revision: 1,
    amount: 50000,
  };
  const paid = record31([], bill, '550', 1, 'txn');
  expect(paid).toMatchObject({ order: null, request: 'original', amount: 50000, tendered: 55000 });
  expect(() => record31([paid], bill, '550', 2, 'txn2')).toThrow();
  expect(() => record31([], { ...bill, order: 'another' }, '550', 2, 'txn2')).toThrow();
  expect(() => record31([], { ...bill, method: 'manual_pos' }, 'POS123', 2, 'txn2')).toThrow();
});
