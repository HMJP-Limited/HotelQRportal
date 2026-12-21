import { expect, it, vi } from 'vitest';
import { barcodeMenu } from './barcodes.js';

const rows = [{ id: 'outlet-bottle', menuItemId: 'bottle' }];
const link = {
  id: 'link',
  item_id: 'bottle',
  state: 'active',
  normalized: 'HS-ABC',
  details: { units: 1, label: '33 cl' },
};

it('limits scan links to active, sellable entries in the selected outlet', async () => {
  const db = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        link,
        { ...link, state: 'pending' },
        { ...link, item_id: 'another-product' },
        { ...link, details: { ...link.details, stockOnly: true } },
        { ...link, details: { ...link.details, alternative: 'missing' } },
      ]),
  };
  const menu = await barcodeMenu(db as never, 'property', rows);
  expect([...menu.entries()]).toEqual([
    ['bottle', [{ id: 'link', key: 'HS-ABC', units: 1, label: '33 cl' }]],
  ]);
});

it('suppresses all barcode links when the hotel pauses sales', async () => {
  const db = { $queryRaw: vi.fn().mockResolvedValueOnce([{ settings: { sales: false } }]) };
  expect((await barcodeMenu(db as never, 'property', rows)).size).toBe(0);
  expect(db.$queryRaw).toHaveBeenCalledTimes(1);
});
