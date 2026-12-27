import { ConfigService } from '@nestjs/config';
import { HotelInformationSchema } from '@hotelqr/contracts';
import { describe, expect, it, vi } from 'vitest';
import { storedBrand, invoiceName, receiptHeader } from '../common/hotel-identity.js';
import { resolvePropertyContext } from '../common/property-context.js';
import { HotelInformationController } from './hotel-information.js';
import { FirsService } from '../firs/firs.service.js';

const property = {
  id: 'hotel',
  name: 'Example Hotel',
  locale: 'en',
  baseCurrency: 'NGN',
  currencyDisplay: null,
  reservationUrl: null,
  receiptRegistration: 'RC 321',
  branding: {
    hotelProfile: {
      address: { streetAddress: '12 Marina Road', city: 'Asaba' },
      telephone: '08005555555',
    },
    brandKit: { displayName: 'Harbour View', email: 'hello@harbour.example', authLogoWidth: 190 },
    invoiceName: 'Example Holdings Ltd',
    otherSettings: { keep: true },
  },
};
const actor = {
  id: 'owner',
  email: 'owner@example.invalid',
  name: 'Owner',
  propertyId: 'hotel',
  roles: [{ role: 'group_admin' as const, propertyId: 'hotel' }],
};
function fixture() {
  const tx = {
    $queryRaw: vi.fn(),
    property: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ ...property, brandRevision: 3, receiptPrintRevision: 2 }),
      update: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    firsProviderConfig: { upsert: vi.fn() },
  };
  const db = { ...tx, $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) };
  const controller = new HotelInformationController(
    db as never,
    { authorize: vi.fn() } as never,
    { verifyStepUp: () => false } as never,
    new ConfigService(),
  );
  return { controller, tx };
}

describe('Hotel information', () => {
  it('validates Record ID widths and reset policy and audits changes', async () => {
    const { controller, tx } = fixture();
    const values = await controller.read('hotel', actor);
    expect(values.dailyNumberDigits).toBe(4);
    for (const digits of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 4.5]) {
      expect(
        HotelInformationSchema.safeParse({ ...values, dailyNumberDigits: digits }).success,
      ).toBe([4, 5, 6, 7, 8, 9, 10, 12].includes(digits));
    }
    expect(values.recordIdReset).toBe('daily');
    await controller.update('hotel', actor, undefined, {
      ...values,
      dailyNumberDigits: 12,
      recordIdReset: 'quarterly',
    });
    expect(tx.property.update.mock.calls[0]![0].data).toMatchObject({
      dailyNumberDigits: 12,
      branding: { recordIdReset: 'quarterly' },
    });
    expect(tx.auditLog.create.mock.calls[0]![0].data.after.changed).toContain('dailyNumberDigits');
  });
  it('combines existing contact and styling without exposing the private supplier name to guests', () => {
    const guest = resolvePropertyContext(property);
    expect(guest.branding.brandKit).toMatchObject({
      ...property.branding.brandKit,
      address: '12 Marina Road, Asaba',
      phone: '08005555555',
    });
    expect(JSON.stringify(guest)).not.toContain('Example Holdings');
    expect(invoiceName({ ...property, branding: null })).toBe(property.name);
  });
  it('keeps other profile fields readable when an old website is malformed', () => {
    const { identity } = storedBrand({
      ...property,
      branding: {
        ...property.branding,
        brandKit: { ...property.branding.brandKit, websiteUrl: 'bad url' },
      },
    });
    expect(identity).toMatchObject({ ...property.branding.brandKit, websiteUrl: null });
  });
  it('defaults to all contacts and filters them independently without erasing the hotel profile', async () => {
    const { controller, tx } = fixture();
    const values = await controller.read('hotel', actor);
    expect(values).toMatchObject({ receiptEmail: true, receiptPhone: true, receiptWebsite: true });
    await controller.update('hotel', actor, undefined, {
      ...values,
      websiteUrl: 'https://harbour.example',
      receiptEmail: false,
      receiptWebsite: false,
    });
    const branding = tx.property.update.mock.calls[0]![0].data.branding;
    const { identity } = storedBrand({ ...property, branding });
    expect(identity).toMatchObject({
      email: 'hello@harbour.example',
      websiteUrl: expect.stringContaining('harbour.example'),
    });
    expect(receiptHeader(branding, identity)).toEqual({
      address: '12 Marina Road, Asaba',
      phone: '08005555555',
      email: undefined,
      website: undefined,
    });
    expect(receiptHeader({ receiptPhone: false }, identity)).toMatchObject({
      phone: undefined,
      email: identity.email,
      website: identity.websiteUrl,
    });
  });
  it('validates websites, protects identity fields and rejects stale updates before writing', async () => {
    const { controller, tx } = fixture();
    const values = await controller.read('hotel', actor);
    for (const websiteUrl of [
      'incomplete',
      'javascript:void(0)',
      'http://example.org',
      'https://user:password@example.org',
    ])
      expect(HotelInformationSchema.safeParse({ ...values, websiteUrl }).success).toBe(false);
    await expect(
      controller.update('hotel', actor, undefined, { ...values, merchantTin: '10000001' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.update('hotel', actor, undefined, { ...values, revision: '0'.repeat(64) }),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.property.update).not.toHaveBeenCalled();
    expect(tx.firsProviderConfig.upsert).not.toHaveBeenCalled();
  });
  it('preserves styling, invoice settings and unrelated branding when editing a phone number', async () => {
    const { controller, tx } = fixture();
    const values = await controller.read('hotel', actor);
    await controller.update('hotel', actor, undefined, { ...values, phone: '08002222222' });
    expect(tx.property.update.mock.calls[0]![0].data.branding).toMatchObject({
      ...property.branding,
      brandKit: { ...property.branding.brandKit, phone: '08002222222' },
    });
    expect(tx.firsProviderConfig.upsert).not.toHaveBeenCalled();
    expect(tx.auditLog.create.mock.calls[0]![0].data.after.changed).toEqual(['phone']);
  });
  it('snapshots the correct supplier when preparing a new invoice', async () => {
    const order = {
      property,
      propertyId: property.id,
      items: [{ linePriceMinor: 1075, quantity: 1, menuItemSnapshot: { name: 'Dinner' } }],
      subtotalMinor: 1075,
      taxMinor: 75,
      totalMinor: 1075,
      currency: 'NGN',
      number: 'S1',
      managerActions: [],
      payments: [],
      cashCollections: [],
      cashPayouts: [],
      pmsPostings: [],
      financialRevision: 1,
      placedAt: new Date(),
      invoiceType: 'b2c',
    };
    const upsert = vi.fn().mockResolvedValue({ invoiceType: 'b2c' });
    const db = {
      order: { findUnique: async () => order },
      firsInvoiceRecord: { upsert },
      $queryRaw: async () => [],
    };
    const service = new FirsService(
      { ...db, $transaction: (work: (tx: typeof db) => unknown) => work(db) } as never,
      new ConfigService({
        firs: { mode: 'sandbox', provider: 'local_sandbox', merchantTin: '10000000' },
      }),
      {} as never,
    );
    await service.prepareOrder('test');
    expect(upsert.mock.calls[0]![0]).toMatchObject({
      update: {},
      create: {
        payload: {
          merchantName: 'Example Holdings Ltd',
          merchantTin: '10000000',
          registration: 'RC 321',
          contact: { email: 'hello@harbour.example', address: '12 Marina Road, Asaba' },
        },
      },
    });
  });
});
