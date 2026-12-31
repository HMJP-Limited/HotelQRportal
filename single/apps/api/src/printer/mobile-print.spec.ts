import { describe, it, expect, vi } from 'vitest';
import { PRINT_CATALOGUE } from '@hotelqr/contracts';
import { MobilePrintController, permittedDocuments } from './mobile-print.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
function actor(role: string, outletId: string | null = 'pool') {
  return {
    id: 'staff',
    roles: [{ role, propertyId: 'hotel', outletId }],
  } as unknown as StaffUserData;
}
describe('mobile printing', () => {
  it.each([
    ['front_desk', 7],
    ['waiter', 9],
    ['cashier', 7],
    ['bar', 1],
    ['kitchen', 1],
    ['runner', 2],
    ['manager', 12],
    ['accountant', 2],
    ['property_admin', 12],
    ['group_admin', 0],
  ] as const)('scopes %s to the assigned outlet and hotel', (role, count) => {
    const user = actor(role);
    expect(permittedDocuments(user, 'hotel', 'pool')).toHaveLength(count);
    expect(permittedDocuments(user, 'hotel', 'bar')).toEqual([]);
    expect(permittedDocuments(user, 'elsewhere', 'pool')).toEqual([]);
  });
  it('reserves stock movements for property administrators and owners', () => {
    for (const r of ['group_admin', 'property_admin'])
      expect(permittedDocuments(actor(r, null), 'hotel', 'pool').sort()).toEqual(
        Object.keys(PRINT_CATALOGUE).sort(),
      );
    expect(permittedDocuments(actor('manager', null), 'hotel', 'pool')).not.toContain('transfer');
    expect(permittedDocuments(actor('front_desk', null), 'hotel', 'pool')).toContain('folio');
  });
  it('checks the document reference and makes duplicate reports safe', async () => {
    const audit = vi.fn(),
      order = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 'id' });
    const ctrl = new MobilePrintController({
      outlet: { findFirst: async () => ({ propertyId: 'hotel' }) },
      order: { findFirst: order },
      auditLog: { createMany: audit },
    } as never);
    const body = {
      job: '2784661a-9243-4605-a7f3-0670de753a14',
      reference: 'ABC',
      route: 'receipt',
      kind: 'sales',
      outcome: 'submitted',
    } as const;
    await expect(ctrl.result(actor('runner'), 'pool', body)).rejects.toThrow();
    await expect(ctrl.result(actor('cashier'), 'pool', body)).rejects.toThrow();
    expect(audit).not.toHaveBeenCalled();
    await ctrl.result(actor('cashier'), 'pool', body);
    await ctrl.result(actor('cashier'), 'pool', body);
    expect(order.mock.calls[0]![0].where).toMatchObject({
      outletId: 'pool',
      propertyId: 'hotel',
      isSynthetic: false,
    });
    expect(audit.mock.calls[0]).toEqual(audit.mock.calls[1]);
    expect(audit.mock.calls[0]![0]).toMatchObject({
      skipDuplicates: true,
      data: [{ actorId: 'staff', action: 'document.submitted' }],
    });
  });
});

it('offers only matching unclaimed prep tickets to approved, assigned silent stations', async () => {
  const outletId = 'a800f993-7fe1-485e-990e-96e776881cab';
  const user = { ...actor('bar', outletId), familyId: 'family', propertyId: 'hotel' };
  const route = {
    outletId,
    route: 'bar',
    model: '80',
    address: '192.168.1.12:9100',
    backup: '',
    silent: true,
    prep: true,
  };
  const device = {
    propertyId: 'hotel',
    status: 'approved',
    platform: 'android',
    terminal: {
      outletId,
      name: 'Patio',
      kiosk: false,
      start: '/kds',
      station: 'all',
      cash: false,
      routes: [route],
    },
  };
  const items = (kitchenStation: string) => [{ outletMenuItem: { kitchenStation } }];
  const findMany = vi.fn().mockResolvedValue([
    { id: '1', items: items('bar') },
    { id: '2', items: items('bar') },
    { id: '3', items: items('hot') },
  ]);
  const integrationConfig = { printerProvider: 'none' };
  const controller = new MobilePrintController({
    outlet: {
      findFirst: async () => ({ propertyId: 'hotel' }),
      findUnique: async () => ({ property: { integrationConfig } }),
    },
    order: { findMany },
    staffRefreshSession: {
      findFirst: async () => ({ mobileDeviceId: 'device', mobileVersion: '2.2.0' }),
    },
    staffDevice: { findFirst: async () => device },
    auditLog: { findMany: async () => [{ targetId: '1', targetType: 'bot' }] },
  } as never);
  await expect(controller.preparation(user, 'another')).rejects.toThrow();
  route.silent = false;
  await expect(controller.preparation(user, outletId)).rejects.toThrow();
  route.silent = true;
  integrationConfig.printerProvider = 'gateway';
  expect((await controller.preparation(user, outletId)).jobs).toEqual([]);
  expect(findMany).not.toHaveBeenCalled();
  integrationConfig.printerProvider = 'none';
  expect((await controller.preparation(user, outletId)).jobs).toEqual([{ id: '2', kind: 'bot' }]);
  expect(findMany.mock.calls[0]![0].where).toMatchObject({
    propertyId: 'hotel',
    outletId,
    isSynthetic: false,
    printJob: null,
  });
});

it('syncs only template data for the assigned outlet and respects contact preferences', async () => {
  const hotel = {
    name: 'Test hotel',
    branding: { receiptPhone: false, hotelProfile: { telephone: '+2348000000000' } },
    timeZone: 'Africa/Lagos',
    receiptPrintDesign: 'ledger',
    receiptPrintPaper: '76mm',
    receiptPrintMarginMm: 5,
    receiptPrintRevision: 8,
    brandAssets: [],
  };
  const ctrl = new MobilePrintController({
    outlet: { findFirst: async () => ({ propertyId: 'hotel', property: hotel }) },
    property: { findUniqueOrThrow: vi.fn().mockResolvedValue(hotel) },
    $queryRaw: async () => [
      {
        kind: 'kot',
        settings: {
          paper: '58mm',
          logo: false,
          staff: false,
          contact: false,
          font: 'large',
          spacing: 'tight',
          footer: 'Kitchen',
          copies: 2,
        },
      },
    ],
  } as never);
  await expect(ctrl.templates(actor('cashier'), 'other')).rejects.toThrow();
  const data = await ctrl.templates(actor('kitchen'), 'pool');
  expect(data).toMatchObject({
    design: 'ledger',
    margin: 5,
    revision: 8,
    outletId: 'pool',
    propertyId: 'hotel',
    documents: [{ kind: 'kot', paper: '58mm', copies: 2, footer: 'Kitchen' }],
  });
  expect(data.contact.phone).toBeUndefined();
  expect(JSON.stringify(data)).not.toContain('2348000000000');
  const c = await ctrl.templates(actor('cashier'), 'pool');
  expect(c.documents.find((d) => d.kind === 'check')?.paper).toBe('76mm');
  expect((await ctrl.policy(actor('cashier'), 'pool')).documents.map((d) => d.kind)).not.toContain(
    'kot',
  );
});

it('verifies old and new slips in the authorized outlet only and rejects ambiguous matches', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const record = { id, number: 'TEST' };
  const paidAt = new Date('2026-12-30T08:12:00Z');
  const findMany = vi.fn().mockResolvedValue([record]);
  const findFirstOrThrow = vi.fn().mockResolvedValue({
    totalMinor: 500,
    status: 'placed',
    currency: 'NGN',
    paymentMethod: 'manual_cash',
    cashCollections: [{ amountMinor: 500, collectedAt: paidAt }],
    cashPayouts: [],
    managerActions: [],
    pmsPostings: [],
    payments: [],
  });
  const controller = new MobilePrintController({
    outlet: { findFirst: async () => ({ propertyId: 'hotel' }) },
    order: { findMany, findFirstOrThrow },
  } as never);
  for (const code of [id, 'HQ0000000000004000', '00000000000000016384']) {
    expect(await controller.verify(actor('cashier'), 'pool', code)).toEqual({
      number: 'TEST',
      paidAt,
      postedAt: null,
      clockState: 'Paid',
    });
    expect(findFirstOrThrow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id, propertyId: 'hotel', outletId: 'pool', isSynthetic: false },
      }),
    );
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          propertyId: 'hotel',
          outletId: 'pool',
          isSynthetic: false,
          id: code === id ? id : { startsWith: '00000000-0000-4000-' },
        },
        take: 2,
      }),
    );
  }
  await expect(controller.verify(actor('cashier'), 'bar', id)).rejects.toThrow();
  await expect(controller.verify(actor('cashier'), 'pool', '123')).rejects.toThrow();
  expect(findMany).toHaveBeenCalledTimes(3);
  findMany.mockResolvedValue([record, record]);
  await expect(controller.verify(actor('cashier'), 'pool', 'HQ0000000000004000')).rejects.toThrow();
  expect(findFirstOrThrow).toHaveBeenCalledTimes(3);
});
