import { kitchenPolicy } from './kitchen-policy.js';
import { defaults } from './routes.js';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { PrinterService, type PrinterAdapter } from './printer.service.js';

class RecordingPrinterAdapter implements PrinterAdapter {
  fail = false;
  failAt = -1;
  sends: Parameters<PrinterAdapter['send']>[0][] = [];

  async send(input: Parameters<PrinterAdapter['send']>[0]) {
    this.sends.push(input);
    if (this.fail || this.sends.length === this.failAt) throw new Error('Gateway offline');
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
let drinkId = '';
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
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.printJob.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.outletMenuItem.deleteMany({ where: { outletId } });
    await prisma.menuItem.deleteMany({
      where: { id: { in: [menuItemId, ...(drinkId ? [drinkId] : [])] } },
    });
    await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    await prisma.propertyIntegrationConfig.deleteMany({ where: { propertyId } });
    await prisma.outlet.deleteMany({ where: { id: outletId } });
    await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });

  it('keeps desktop copies off until opted in and excludes gateway duplicates', async () => {
    await prisma.$transaction(async (tx) => {
      const db = tx as unknown as typeof prisma;
      await tx.outlet.update({
        where: { id: outletId },
        data: { printRoutes: { ...defaults, desktopKitchen: true } },
      });
      expect(await kitchenPolicy(db, outletId)).toBe(false);
      await tx.propertyIntegrationConfig.update({
        where: { propertyId },
        data: { printerProvider: 'none', printerEndpoint: null, printerCredentialsRef: null },
      });
      expect(await kitchenPolicy(db, outletId)).toBe(true);
      for (const routes of [defaults, { ...defaults, desktopKitchen: true, enabled: false }]) {
        await tx.outlet.update({ where: { id: outletId }, data: { printRoutes: routes } });
        expect(await kitchenPolicy(db, outletId)).toBe(false);
      }
      await tx.propertyIntegrationConfig.update({
        where: { propertyId },
        data: {
          printerProvider: 'epson_escpos',
          printerEndpoint: 'https://printer.integration.invalid/tickets',
          printerCredentialsRef: 'vault://hotel/printer/gateway',
        },
      });
      await tx.outlet.update({ where: { id: outletId }, data: { printRoutes: defaults } });
    });
  });
  it('queues one immutable ESC/POS payload per eligible order and excludes synthetic orders', async () => {
    const orderId = await createOrder(false);
    const syntheticId = await createOrder(true);
    expect(await printers.enqueueOrder(orderId)).toEqual({ skipped: true });
    await prisma.payment.create({
      data: {
        orderId,
        provider: 'hotel_manual',
        method: 'manual_pos',
        status: 'captured',
        amountMinor: 500,
        idempotencyKey: randomUUID(),
        capturedAt: new Date(),
      },
    });
    expect(await printers.enqueueEligible()).toBe(0);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      'placed',
    );
    await prisma.payment.create({
      data: {
        orderId,
        provider: 'hotel_manual',
        method: 'manual_pos',
        status: 'captured',
        amountMinor: 500,
        idempotencyKey: randomUUID(),
        capturedAt: new Date(),
      },
    });
    const signals: string[] = [];
    const notify = (outlet: string, id: string) => signals.push(outlet + '/' + id);
    await printers.acceptPayments(notify);
    await printers.acceptPayments(notify);
    expect(signals.filter((s) => s === outletId + '/' + orderId)).toHaveLength(1);
    expect(await printers.enqueueEligible()).toBe(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      'accepted',
    );
    expect(await printers.enqueueEligible()).toBe(0);
    expect(await prisma.orderEvent.count({ where: { orderId, toStatus: 'accepted' } })).toBe(1);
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
    expect(job.payload.toString('utf8')).toContain('TOTAL NGN 10.00');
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

  it('only retries the unacknowledged station on a split ticket', async () => {
    await prisma.outlet.update({
      where: { id: outletId },
      data: { printRoutes: { ...defaults, kitchen: 'hot', bar: 'bar' } },
    });
    const drink = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: 'DRINK-' + marker,
        baseNameI18n: { en: 'Juice' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    drinkId = drink.id;
    const binding = await prisma.outletMenuItem.create({
      data: { outletId, menuItemId: drink.id, kitchenStation: 'bar', priceMinor: 150 },
    });
    const id = await createOrder(false);
    await prisma.orderItem.create({
      data: {
        orderId: id,
        outletMenuItemId: binding.id,
        menuItemSnapshot: { name: 'Juice' },
        quantity: 1,
        unitPriceMinor: 150,
        linePriceMinor: 150,
      },
    });
    const { dailyKitchen } = await import('../staff/kitchen-report.js');
    const bar = await dailyKitchen(prisma, outletId, 'bar', { station: 'hot' });
    expect(bar.tickets).toBe(1);
    expect(bar.items).toMatchObject([{ name: 'Juice', units: 1, ready: 0 }]);
    const all = await dailyKitchen(prisma, outletId, undefined, {});
    expect(all.items.map((i) => i.name)).toContain('Peanut noodles');
    expect(JSON.stringify(all)).not.toContain('severe allergy');
    expect((await dailyKitchen(prisma, outletId, undefined, { day: '2000-01-01' })).tickets).toBe(
      0,
    );
    await expect(
      dailyKitchen(prisma, outletId, undefined, { day: '2026-02-30' }),
    ).rejects.toThrow();
    await expect(
      prisma.$transaction(async (tx) => {
        const receiving = await tx.outlet.create({
          data: { propertyId, type: 'restaurant', nameI18n: { en: 'Receiving' } },
        });
        const item = await tx.orderItem.findFirstOrThrow({
          where: { orderId: id, outletMenuItemId: binding.id },
        });
        await tx.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${id},${outletId},1,'{}'::jsonb)`;
        const ticket = randomUUID();
        await tx.$executeRaw`insert into prep_tickets(id,order_id,destination,section,lines) values(${ticket},${id},${receiving.id},'drinks',${JSON.stringify([{ id: item.id, name: 'Juice', qty: 1 }])}::jsonb)`;
        expect((await dailyKitchen(tx, outletId, 'bar', {})).tickets).toBe(0);
        const report = () => dailyKitchen(tx, receiving.id, undefined, {});
        expect(await report()).toMatchObject({
          tickets: 1,
          incoming: 1,
          items: [{ units: 1, incoming: 1 }],
        });
        await tx.$executeRaw`update prep_tickets set archived_at=now() where id=${ticket}`;
        expect((await report()).items[0]?.archived).toBe(1);
        await tx.$executeRaw`update prep_tickets set stage='cancelled' where id=${ticket}`;
        expect(await report()).toMatchObject({
          tickets: 0,
          incoming: 0,
          items: [{ units: 0, removed: 1 }],
        });
        throw Error('rollback kitchen routing fixture');
      }),
    ).rejects.toThrow('rollback kitchen routing fixture');
    await prisma.order.update({
      where: { id },
      data: { status: 'accepted', acceptedAt: new Date() },
    });
    await printers.enqueueOrder(id);
    adapter.sends = [];
    adapter.failAt = 2;
    expect(await printers.dispatchPending()).toMatchObject({ failed: 1 });
    await printers.retry(id, randomUUID());
    expect(await printers.dispatchPending()).toMatchObject({ printed: 1 });
    expect(adapter.sends).toHaveLength(3);
    const [first, second, third] = adapter.sends;
    expect(first!.printer).not.toEqual(second!.printer);
    expect(third).toEqual(second);
    for (const job of adapter.sends) {
      expect(job.payload.toString()).toContain(job.printer === 'hot' ? 'Peanut noodles' : 'Juice');
      expect(job.payload.toString()).not.toContain(
        job.printer === 'hot' ? 'Juice' : 'Peanut noodles',
      );
    }
  });
  it('routes one job with two kitchen copies and suppresses the bar independently', async () => {
    const key = 'rules:' + outletId;
    const json = JSON.stringify([
      { kind: 'kot', event: 'automatic', printer: null, gateway: 'prep2', copies: 2 },
      { kind: 'bot', event: 'automatic', printer: null, gateway: null, copies: 0 },
    ]);
    await prisma.$executeRaw`INSERT INTO print_profiles ("propertyId",kind,settings) VALUES (${propertyId},${key},${json}::jsonb)`;
    try {
      const id = await createOrder(false);
      const binding = await prisma.outletMenuItem.findFirstOrThrow({
        where: { outletId, kitchenStation: 'bar' },
      });
      await prisma.orderItem.create({
        data: {
          orderId: id,
          outletMenuItemId: binding.id,
          menuItemSnapshot: { name: 'Juice' },
          quantity: 1,
          unitPriceMinor: 150,
          linePriceMinor: 150,
        },
      });
      await prisma.order.update({
        where: { id },
        data: { status: 'accepted', acceptedAt: new Date() },
      });
      await printers.enqueueOrder(id);
      adapter.sends = [];
      adapter.failAt = -1;
      await printers.dispatchPending();
      expect(adapter.sends).toHaveLength(1);
      expect(adapter.sends[0]?.printer).toBe('prep2');
      const output = adapter.sends[0]!.payload.toString();
      expect(output.match(/Peanut noodles/g)).toHaveLength(2);
      expect(output).not.toContain('Juice');
    } finally {
      await prisma.$executeRaw`DELETE FROM print_profiles WHERE "propertyId"=${propertyId} AND kind=${key}`;
    }
  });
});

async function createOrder(isSynthetic: boolean) {
  const order = await prisma.order.create({
    data: {
      propertyId,
      outletId,
      guestSessionId: sessionId,
      number: `${isSynthetic ? 'SYN' : 'PRN'}-${marker}-${orderIds.length}`,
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
