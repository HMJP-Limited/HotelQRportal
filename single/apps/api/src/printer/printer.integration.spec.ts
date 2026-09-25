import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { PrinterService, type PrinterAdapter } from './printer.service.js';

class RecordingPrinterAdapter implements PrinterAdapter {
  fail = false;
  sends: Parameters<PrinterAdapter['send']>[0][] = [];

  async send(input: Parameters<PrinterAdapter['send']>[0]) {
    this.sends.push(input);
    if (this.fail) throw new Error('Gateway offline');
  }
}

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const audit = new AuditService(prisma);
const integrations = new IntegrationConfigService(
  prisma,
  new ConfigService({ pms: { adapter: 'local_ledger' }, psp: { provider: 'paystack' } }),
  audit,
);
const adapter = new RecordingPrinterAdapter();
const printers = new PrinterService(prisma, integrations, audit, adapter);
let propertyId = '';
let outletId = '';
let sessionId = '';
let menuItemId = '';
let bindingId = '';
const orderIds: string[] = [];

describe('FR-KT-008 durable thermal-printer fallback', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Printer ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Printer Kitchen' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `printer-${marker}`,
        signedTokenHash: `printer-${marker}`,
      },
    });
    sessionId = session.id;
    const item = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `PRINT-${marker}`,
        baseNameI18n: { en: 'Peanut noodles' },
        baseDescI18n: {},
        allergenTags: ['peanuts'],
        dietaryTags: [],
      },
    });
    menuItemId = item.id;
    const binding = await prisma.outletMenuItem.create({
      data: { outletId, menuItemId, priceMinor: 1_000 },
    });
    bindingId = binding.id;
    await integrations.update(
      propertyId,
      {
        pmsProvider: 'local_ledger',
        pmsCredentialsRef: null,
        pspProvider: 'paystack',
        pspCredentialsRef: null,
        printerProvider: 'epson_escpos',
        printerEndpoint: 'https://printer.integration.invalid/tickets',
        printerCredentialsRef: 'vault://hotel/printer/gateway',
      },
      'printer-admin',
    );
  });

  afterAll(async () => {
    await prisma.printJob.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.outletMenuItem.deleteMany({ where: { id: bindingId } });
    await prisma.menuItem.deleteMany({ where: { id: menuItemId } });
    await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    await prisma.propertyIntegrationConfig.deleteMany({ where: { propertyId } });
    await prisma.outlet.deleteMany({ where: { id: outletId } });
    await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });

  it('queues one immutable ESC/POS payload per eligible order and excludes synthetic orders', async () => {
    const orderId = await createOrder(false);
    const syntheticId = await createOrder(true);
    const job = await printers.enqueueOrder(orderId);
    expect(job).toMatchObject({
      propertyId,
      provider: 'epson_escpos',
      status: 'pending',
      attempts: 0,
    });
    if ('skipped' in job) throw new Error('Eligible order was skipped');
    expect(job.payloadHash).toMatch(/^[a-f0-9]{64}$/);
    expect(job.payload.toString('utf8')).toContain('ALLERGENS: PEANUTS');
    await expect(printers.enqueueOrder(orderId)).resolves.toMatchObject({ id: job.id });
    await expect(printers.enqueueOrder(syntheticId)).resolves.toEqual({ skipped: true });
  });

  it('retries failures durably and sends the same idempotent bytes after recovery', async () => {
    adapter.fail = true;
    await expect(printers.dispatchPending()).resolves.toEqual({
      checked: 1,
      printed: 0,
      failed: 1,
    });
    const failed = await prisma.printJob.findFirstOrThrow({ where: { propertyId } });
    expect(failed).toMatchObject({ status: 'failed', attempts: 1, lastError: 'Gateway offline' });
    await prisma.printJob.update({
      where: { id: failed.id },
      data: { nextAttemptAt: new Date(Date.now() - 1) },
    });
    adapter.fail = false;
    await expect(printers.dispatchPending()).resolves.toEqual({
      checked: 1,
      printed: 1,
      failed: 0,
    });
    const printed = await prisma.printJob.findUniqueOrThrow({ where: { id: failed.id } });
    expect(printed).toMatchObject({ status: 'printed', attempts: 2 });
    expect(printed.printedAt).toBeInstanceOf(Date);
    expect(adapter.sends).toHaveLength(2);
    expect(adapter.sends[0]!.idempotencyKey).toBe(adapter.sends[1]!.idempotencyKey);
    expect(adapter.sends[1]!.credentialReference).toBe('vault://hotel/printer/gateway');
    expect(adapter.sends[0]!.payload.equals(adapter.sends[1]!.payload)).toBe(true);
  });
});

async function createOrder(isSynthetic: boolean) {
  const order = await prisma.order.create({
    data: {
      propertyId,
      outletId,
      guestSessionId: sessionId,
      number: `${isSynthetic ? 'SYN' : 'PRN'}-${marker}`,
      isSynthetic,
      status: 'placed',
      subtotalMinor: 1_000,
      taxMinor: 0,
      serviceChargeMinor: 0,
      totalMinor: 1_000,
      paymentMethod: 'cash',
      notes: 'Guest has a severe allergy',
      items: {
        create: {
          outletMenuItemId: bindingId,
          menuItemSnapshot: {
            name: 'Peanut noodles',
            allergenTags: ['peanuts'],
            modifiers: [],
            notes: 'Use clean utensils',
          },
          quantity: 1,
          unitPriceMinor: 1_000,
          linePriceMinor: 1_000,
        },
      },
    },
  });
  orderIds.push(order.id);
  return order.id;
}
