import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_RETENTION_POLICY } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import {
  FinancialArchiveService,
  type FinancialArchiveStore,
} from './financial-archive.service.js';
import { RetentionPolicyService } from './retention-policy.service.js';

class MemoryArchiveStore implements FinancialArchiveStore {
  uploads: { key: string; body: Buffer; retainedUntil: Date }[] = [];

  async put(key: string, body: Buffer, retainedUntil: Date) {
    this.uploads.push({ key, body, retainedUntil });
  }
}

const prisma = new PrismaClient();
const audit = new AuditService(prisma);
const policies = new RetentionPolicyService(prisma, audit);
const store = new MemoryArchiveStore();
const archives = new FinancialArchiveService(
  prisma,
  new ConfigService({ financialArchive: { prefix: 'integration-archives' } }),
  policies,
  audit,
  store,
);
const marker = randomUUID().slice(0, 8);
let propertyId = '';
let outletId = '';
let sessionId = '';
let orderId = '';
let menuItemId = '';
let outletMenuItemId = '';

describe('NFR-COMP-006 property retention and annual financial archive', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Retention ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Archive outlet' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `retention-${marker}`,
        signedTokenHash: `retention-${marker}`,
        notifyPhoneEnc: 'encrypted-contact',
        notifyPhonePurgeAt: new Date('2030-01-01T00:00:00.000Z'),
      },
    });
    sessionId = session.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        guestSessionId: sessionId,
        number: `ARCH-${marker}`,
        placedAt: new Date('2025-06-15T12:00:00.000Z'),
        status: 'delivered',
        deliveredAt: new Date('2025-06-15T12:30:00.000Z'),
        subtotalMinor: 10_000,
        taxMinor: 750,
        serviceChargeMinor: 1_000,
        totalMinor: 11_750,
        paymentMethod: 'card',
        buyerTin: '12345678-0001',
        buyerName: 'Archived Buyer Ltd',
      },
    });
    orderId = order.id;
    await Promise.all([
      prisma.payment.create({
        data: {
          orderId,
          method: 'card',
          provider: 'paystack',
          providerRef: `archive-ref-${marker}`,
          amountMinor: 11_750,
          status: 'captured',
          idempotencyKey: `archive-payment-${marker}`,
          capturedAt: new Date('2025-06-15T12:01:00.000Z'),
        },
      }),
      prisma.firsInvoiceRecord.create({
        data: {
          orderId,
          provider: 'nibss_ninvoicex',
          invoiceType: 'b2b',
          merchantTin: '87654321-0001',
          buyerTin: '12345678-0001',
          buyerName: 'Archived Buyer Ltd',
          invoiceNumber: `INV-${marker}`,
          payloadHash: 'a'.repeat(64),
          providerRawResponse: { clearance: `FIRS-${marker}` },
          idempotencyKey: `archive-firs-${marker}`,
          status: 'cleared',
        },
      }),
      prisma.deliveryProof.create({
        data: {
          orderId,
          objectKey: `proof/${marker}`,
          contentType: 'image/jpeg',
          sizeBytes: 100,
          createdBy: 'runner',
          createdAt: new Date('2025-06-15T12:00:00.000Z'),
          expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        },
      }),
    ]);
  });

  afterAll(async () => {
    await prisma.financialArchive.deleteMany({ where: { propertyId } });
    await prisma.firsInvoiceRecord.deleteMany({ where: { orderId } });
    await prisma.payment.deleteMany({ where: { orderId } });
    await prisma.deliveryProof.deleteMany({ where: { orderId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.cartItem.deleteMany({ where: { cart: { outletId } } });
    await prisma.cart.deleteMany({ where: { outletId } });
    if (outletMenuItemId)
      await prisma.outletMenuItem.deleteMany({ where: { id: outletMenuItemId } });
    if (menuItemId) await prisma.menuItem.deleteMany({ where: { id: menuItemId } });
    await prisma.pushSubscription.deleteMany({ where: { guestSessionId: sessionId } });
    await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    await prisma.outlet.deleteMany({ where: { id: outletId } });
    await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });

  it('exposes safe defaults and persists all record classes independently', async () => {
    await expect(policies.get(propertyId)).resolves.toEqual(DEFAULT_RETENTION_POLICY);
    const policy = {
      guestContactDays: 5,
      deliveryProofDays: 7,
      abandonedCartDays: 2,
      pushSubscriptionDays: 3,
      financialRecordDays: 365,
      auditLogDays: 730,
    };
    await expect(policies.update(propertyId, policy, 'retention-admin')).resolves.toEqual(policy);
    await expect(policies.get(propertyId)).resolves.toEqual(policy);
    const [session, proof] = await Promise.all([
      prisma.guestSession.findUniqueOrThrow({ where: { id: sessionId } }),
      prisma.deliveryProof.findUniqueOrThrow({ where: { orderId } }),
    ]);
    expect(session.notifyPhonePurgeAt!.getTime()).toBeLessThan(Date.now() + 6 * 86_400_000);
    expect(proof.expiresAt).toEqual(new Date('2025-06-22T12:00:00.000Z'));
  });

  it('purges stale operational classes according to the property policy', async () => {
    const old = new Date(Date.now() - 10 * 86_400_000);
    const cart = await prisma.cart.create({
      data: { guestSessionId: sessionId, outletId, status: 'open', createdAt: old, updatedAt: old },
    });
    await prisma.cartItem.create({
      data: {
        cartId: cart.id,
        outletMenuItemId: await createCatalogBinding(),
        quantity: 1,
        selectedModifiers: [],
        unitPriceMinor: 100,
        linePriceMinor: 100,
      },
    });
    await prisma.pushSubscription.create({
      data: {
        guestSessionId: sessionId,
        endpoint: `https://push.invalid/${marker}`,
        p256dh: 'key',
        auth: 'auth',
        createdAt: old,
        updatedAt: old,
      },
    });
    await expect(policies.purgeOperationalData()).resolves.toEqual({
      abandonedCarts: 1,
      pushSubscriptions: 1,
    });
  });

  it('writes an idempotent, integrity-addressed and retention-locked annual export', async () => {
    const archive = await archives.archiveYear(propertyId, 2025, 'retention-admin');
    expect(archive).toMatchObject({ calendarYear: 2025, recordCount: 1 });
    expect(archive.retainedUntil).toEqual(new Date('2027-01-01T00:00:00.000Z'));
    expect(store.uploads).toHaveLength(1);
    const upload = store.uploads[0]!;
    expect(createHash('sha256').update(upload.body).digest('hex')).toBe(archive.sha256);
    const document = JSON.parse(gunzipSync(upload.body).toString('utf8')) as {
      orders: { buyerName: string; payments: unknown[]; firsRecords: unknown[] }[];
    };
    expect(document.orders[0]).toMatchObject({
      buyerName: 'Archived Buyer Ltd',
      payments: [{ status: 'captured' }],
      firsRecords: [{ providerRawResponse: { clearance: `FIRS-${marker}` } }],
    });
    await expect(archives.archiveYear(propertyId, 2025)).resolves.toMatchObject({ id: archive.id });
    expect(store.uploads).toHaveLength(1);
  });
});

async function createCatalogBinding() {
  const item = await prisma.menuItem.create({
    data: {
      propertyId,
      sku: `RET-${marker}`,
      baseNameI18n: { en: 'Retention item' },
      baseDescI18n: {},
      allergenTags: [],
      dietaryTags: [],
    },
  });
  menuItemId = item.id;
  const binding = await prisma.outletMenuItem.create({
    data: { outletId, menuItemId: item.id, priceMinor: 100 },
  });
  outletMenuItemId = binding.id;
  return binding.id;
}
