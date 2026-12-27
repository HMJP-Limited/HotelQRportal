import { expect, it, vi, beforeEach } from 'vitest';
import { ApiError } from '../lib/api.js';
import {
  fetchMenu,
  savedMenu,
  maxAge,
  restrictMenus,
  fresh,
  catalogueImages,
} from './catalogue.js';
const { records, source } = vi.hoisted(() => ({
  records: new Map<string, string>(),
  source: vi.fn(),
}));
vi.mock('./bridge.js', () => ({
  deskSetting: () => '',
  vault: {
    getItem: (k: string) => records.get(k),
    setItem: (k: string, v: string) => records.set(k, v),
    removeItem: (k: string) => records.delete(k),
  },
}));
vi.mock('../lib/api.js', () => ({
  api: source,
  ApiError: class extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));
const user = {
  id: 'clerk',
  name: 'Cashier',
  email: 'test@example.invalid',
  roles: [{ role: 'cashier', propertyId: 'hotel' }],
};
const policy = { vatRate: 0.075, serviceChargeRate: 0 };
const menu = {
  currency: 'NGN',
  pricingRevision: 3,
  paused: false,
  canWaive: true,
  cardAvailable: true,
  checkoutMethods: ['manual_transfer', 'manual_pos'],
  pricing: policy,
  roomPricing: {
    ...policy,
    unitRate: { type: 'tray', scope: 'food', value: 50000, categoryIds: [] },
  },
  tables: [{ id: 'table', label: '01' }],
  rooms: [{ id: 'room', number: '314', roomChargeAvailable: true, guestName: 'private' }],
  items: [
    {
      id: 'rice',
      name: 'Rice',
      priceMinor: '500000',
      menuSection: 'food',
      modifierGroups: [],
      allergenTags: [],
    },
  ],
};
const sync = () => fetchMenu(user, 'restaurant', new AbortController().signal);
beforeEach(() => {
  records.clear();
  source.mockReset().mockResolvedValue(menu);
});
it('keeps menu and pricing in one scoped record, excluding guest, card and waiver permissions', async () => {
  const first = await sync();
  expect(first.snapshot?.stored).toBe(true);
  expect(records.size).toBe(1);
  expect([...records.values()][0]).not.toContain('private');
  const stored = savedMenu(user, 'restaurant');
  expect(stored?.roomPricing).toEqual(menu.roomPricing);
  expect(stored?.rooms[0].roomChargeAvailable).toBe(false);
  expect(stored?.canWaive).toBe(false);
  expect(stored?.cardAvailable).toBe(false);
  expect(stored?.checkoutMethods).toEqual(menu.checkoutMethods);
  expect(savedMenu({ ...user, id: 'other' }, 'restaurant')).toBeUndefined();
  expect(savedMenu({ ...user, roles: [] }, 'restaurant')).toBeUndefined();
  expect(savedMenu(user, 'bar')).toBeUndefined();
  expect(fresh(first.snapshot!.at, first.snapshot!.at + maxAge)).toBe(false);
  expect(fresh(first.snapshot!.at, first.snapshot!.at - 1)).toBe(false);
});
it('keeps the last valid snapshot on malformed updates and replaces it after a price change', async () => {
  const before = await sync();
  for (const broken of [
    { roomPricing: undefined },
    { pricing: { ...policy, vatRate: -1 } },
    { items: [menu.items[0], menu.items[0]] },
  ]) {
    source.mockResolvedValueOnce({ ...menu, ...broken });
    await expect(sync()).rejects.toThrow('Incomplete');
    expect(savedMenu(user, 'restaurant')?.snapshot).toEqual(before.snapshot);
  }
  source.mockResolvedValueOnce({ ...menu, items: [{ ...menu.items[0], priceMinor: '600000' }] });
  const changed = await sync();
  expect(changed.snapshot?.version).not.toBe(before.snapshot?.version);
  expect(savedMenu(user, 'restaurant')?.items[0].priceMinor).toBe('600000');
});
it('drops withdrawn access and refuses stale in-flight writes', async () => {
  await sync();
  source.mockRejectedValueOnce(new ApiError(403, 'Denied'));
  await expect(sync()).rejects.toThrow('Denied');
  expect(records.size).toBe(0);
  await expect(fetchMenu(user, 'restaurant', AbortSignal.abort())).rejects.toThrow('Cancelled');
  expect(records.size).toBe(0);
  await sync();
  vi.stubGlobal('window', { hotelPOS: { keys: () => [...records.keys()] } });
  try {
    restrictMenus(user, []);
    expect(records.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
it('deduplicates managed photos and skips arbitrary URLs', async () => {
  const { items, ...rest } = await sync();
  const path = '/api/v1/catalog/images/' + 'a'.repeat(36) + '/' + 'f'.repeat(64) + '.webp';
  const product = { ...items[0], imageUrl: path };
  expect(
    catalogueImages([
      {
        ...rest,
        items: [product, product, { ...product, imageUrl: 'https://example.org/logo.png' }],
      },
    ]),
  ).toEqual([path]);
});
