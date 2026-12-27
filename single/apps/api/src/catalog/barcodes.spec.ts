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

it('lists only properties with a matching barcode role or grant and excludes locked stations', async () => {
  const { BarcodeController } = await import('./barcodes.js');
  const roles = [
    'group_admin',
    'property_admin',
    'manager',
    'accountant',
    'waiter',
    'waiter',
    'manager',
    'runner',
  ].map((role, i) => ({ role, propertyId: String(i), outletId: i >= 4 ? 'outlet' : undefined }));
  const actor = {
    id: 'staff',
    name: 'Test',
    email: 'staff@example.invalid',
    propertyId: '0',
    roles,
  };
  const rows = roles.map(({ propertyId: id }) => ({
    id,
    name: 'Hotel ' + id,
    grant: id === '4' ? 'registrar' : id === '5' ? 'inventory' : null,
  }));
  const query = vi.fn().mockResolvedValue(rows);
  const controller = new BarcodeController(
    { $queryRaw: query } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  expect(await controller.properties({ ...actor, lockedStation: 'bar' })).toEqual([]);
  expect(await controller.properties({ ...actor, roles: [] })).toEqual([]);
  expect(query).not.toHaveBeenCalled();
  expect(await controller.properties(actor)).toEqual(
    rows.slice(0, 6).map(({ id, name }) => ({ id, name, inventory: id !== '4' })),
  );
  expect(query).toHaveBeenCalledWith(
    expect.anything(),
    actor.id,
    actor.id,
    roles.map((r) => r.propertyId),
  );
  const keeper = {
    ...actor,
    roles: [{ propertyId: '7', role: 'stock_keeper', outletId: 'outlet' }],
  };
  query.mockResolvedValue([rows[7]]);
  expect(await controller.properties(keeper)).toEqual([
    { id: '7', name: 'Hotel 7', inventory: true, storesOnly: true, storeDuty: true },
  ]);
  await expect(
    controller.properties({
      ...actor,
      grants: [{ propertyId: '7', outletId: 'outlet', tasks: ['stock.view'] }],
    }),
  ).resolves.toEqual([{ id: '7', name: 'Hotel 7', inventory: true, storesOnly: true }]);
});

it('rejects price and studio changes without property-wide product administration', async () => {
  const { BarcodeController } = await import('./barcodes.js');
  const controller = new BarcodeController(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  for (const role of [
    'manager',
    'accountant',
    'waiter',
    'runner',
    'property_admin',
    'group_admin',
  ]) {
    const actor = {
      id: 'staff',
      name: 'Test',
      email: 'qa@example.invalid',
      propertyId: 'hotel',
      roles: [
        { role, propertyId: 'hotel', outletId: role.endsWith('admin') ? 'outlet' : undefined },
      ],
    };
    for (const action of [
      'prices',
      'workspace',
      'translation',
      'history',
      'modifier',
      'balance',
      'arrange',
      'edit',
    ]) {
      await expect(
        controller.saveCatalogue(actor, 'hotel', { action } as never),
      ).rejects.toMatchObject({ status: 403 });
    }
  }
});

it('rejects gallery, metadata and visibility writes outside the signed-in hotel', async () => {
  const { BarcodeController } = await import('./barcodes.js');
  const findFirst = vi.fn().mockResolvedValue(null);
  const c = new BarcodeController(
    { menuItem: { findFirst } } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const actor = { id: 'user', roles: [{ role: 'property_admin', propertyId: 'own' }] } as never;
  for (const action of [
    'photo',
    'gallery',
    'edit',
    'visibility',
    'arrange',
    'history',
    'modifier',
    'translation',
    'balance',
  ]) {
    const input = { action, menuItemId: 'foreign', expectedRevision: 0 } as never;
    await expect(c.saveCatalogue(actor, 'other', input)).rejects.toMatchObject({ status: 403 });
    await expect(c.saveCatalogue(actor, 'own', input)).rejects.toMatchObject({ status: 403 });
  }
  expect(findFirst).toHaveBeenCalledTimes(9);
  expect(findFirst).toHaveBeenCalledWith({ where: { id: 'foreign', propertyId: 'own' } });
});
