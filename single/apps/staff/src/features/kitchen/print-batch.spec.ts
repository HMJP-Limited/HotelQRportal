import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { printBatch, type Entry } from './print-batch.js';

const mocks = vi.hoisted(() => ({ api: vi.fn(), print: vi.fn(), send: vi.fn(), pdf: vi.fn() }));
vi.mock('../../lib/api.js', () => ({ api: mocks.api }));
vi.mock('../../lib/auth.js', () => ({ currentUser: () => ({ id: 'chef', name: 'Chef' }) }));
vi.mock('../../desktop/bridge.js', () => ({ pos: { print: mocks.send } }));
vi.mock('../../desktop/summary-document.js', () => ({
  documentPdf: mocks.pdf,
  rollPaper: () => '80mm',
}));
vi.mock('../assisted-orders/order-document.js', () => ({ printPosOrder: mocks.print }));
const items = ['hot', 'bar', 'hot'].map((kitchenStation, i) => ({
  outletMenuItem: { kitchenStation },
  quantity: 2,
  status: i === 2 ? 'done' : 'pending',
  menuItemSnapshot: { name: 'Food', allergenTags: ['egg'] },
}));
const rows = [
  { ticket: { id: 'a', number: '12', notes: 'No pepper', items }, items },
] as unknown as Entry[];
const run = (mode: 'selected' | 'filtered' | 'repeat' | 'list') =>
  printBatch({ mode, rows }, 'restaurant', 'chef', vi.fn());
beforeEach(() => {
  vi.stubGlobal('navigator', { onLine: true });
  mocks.api.mockResolvedValue([rows[0]!.ticket]);
  mocks.print.mockResolvedValue('Submitted to Windows');
  mocks.send.mockResolvedValue('Submitted to Windows');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
test.each(['selected', 'filtered', 'repeat'] as const)(
  'desktop %s routes once per document',
  async (mode) => {
    await run(mode);
    expect(mocks.print.mock.calls).toEqual(
      ['kot', 'bot'].map((kind) => [
        'restaurant',
        'a',
        'document=' + kind + (mode === 'repeat' ? '&reprint=1' : ''),
      ]),
    );
  },
);
test('consolidated desktop list uses template, excludes done and preserves warnings', async () => {
  mocks.api.mockResolvedValueOnce([rows[0]!.ticket]).mockResolvedValueOnce({ day: '2027-01-01' });
  await run('list');
  expect(mocks.pdf.mock.calls[0]![0].stationLines).toEqual(
    expect.arrayContaining(['TOTAL OPEN UNITS   4', 'ALLERGY · egg', 'Note · No pepper']),
  );
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
test('stale tickets are blocked before submission', async () => {
  mocks.api.mockResolvedValue([]);
  await expect(run('selected')).rejects.toThrow('Nothing sent');
  expect(mocks.print).not.toHaveBeenCalled();
});
test('partial failures stop with a count and no automatic retry', async () => {
  mocks.print.mockResolvedValueOnce('Submitted to Windows').mockResolvedValueOnce('Paused');
  await expect(run('filtered')).rejects.toThrow('1 of 2 submitted');
  expect(mocks.print).toHaveBeenCalledTimes(2);
});
