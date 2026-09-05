import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { FirsSandboxAdapter } from '../firs/firs.adapters.js';
import { FirsService } from '../firs/firs.service.js';
import { PmsService } from '../pms/pms.service.js';
import { IntegrationConfigService } from './integration-config.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const config = new ConfigService({
  firs: { mode: 'disabled', provider: 'none', merchantTin: '' },
  pms: { adapter: 'local_ledger' },
  psp: { provider: 'paystack' },
  hotel: { brandName: 'Integration Hotel' },
});
const audit = new AuditService(prisma);
const integrations = new IntegrationConfigService(prisma, config, audit);
const firs = new FirsService(prisma, config, audit, new FirsSandboxAdapter(), integrations);
const pms = new PmsService(prisma, config, integrations);
const propertyIds: string[] = [];
const outletIds: string[] = [];
const sessionIds: string[] = [];
const orderIds: string[] = [];
const menuItemIds: string[] = [];
const bindingIds: string[] = [];

describe('FR-AC-009 / FR-FE-010/011 property integration configuration', () => {
  beforeAll(async () => {
    await prisma.$connect();
    for (const name of ['Disabled', 'Sandbox']) {
      const property = await prisma.property.create({ data: { name: `${name} ${marker}` } });
      propertyIds.push(property.id);
      const outlet = await prisma.outlet.create({
        data: { propertyId: property.id, nameI18n: { en: name }, type: 'restaurant' },
      });
      outletIds.push(outlet.id);
      const session = await prisma.guestSession.create({
        data: {
          outletId: outlet.id,
          qrToken: `${name}-${marker}`,
          signedTokenHash: `${name}-${marker}`,
        },
      });
      sessionIds.push(session.id);
      const item = await prisma.menuItem.create({
        data: {
          propertyId: property.id,
          sku: `${name}-${marker}`,
          baseNameI18n: { en: 'Configured item' },
          baseDescI18n: {},
          allergenTags: [],
          dietaryTags: [],
        },
      });
      menuItemIds.push(item.id);
      const binding = await prisma.outletMenuItem.create({
        data: { outletId: outlet.id, menuItemId: item.id, priceMinor: 10_750 },
      });
      bindingIds.push(binding.id);
      const order = await prisma.order.create({
        data: {
          propertyId: property.id,
          outletId: outlet.id,
          guestSessionId: session.id,
          number: `${name.slice(0, 3).toUpperCase()}-${marker}`,
          subtotalMinor: 10_750,
          taxMinor: 750,
          serviceChargeMinor: 0,
          totalMinor: 10_750,
          paymentMethod: 'card',
          items: {
            create: {
              outletMenuItemId: binding.id,
              menuItemSnapshot: { name: 'Configured item' },
              quantity: 1,
              unitPriceMinor: 10_750,
              linePriceMinor: 10_750,
            },
          },
        },
      });
      orderIds.push(order.id);
    }
  });

  afterAll(async () => {
    await prisma.firsInvoiceRecord.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.outletMenuItem.deleteMany({ where: { id: { in: bindingIds } } });
    await prisma.menuItem.deleteMany({ where: { id: { in: menuItemIds } } });
    await prisma.guestSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.firsProviderConfig.deleteMany({ where: { propertyId: { in: propertyIds } } });
    await prisma.propertyIntegrationConfig.deleteMany({
      where: { propertyId: { in: propertyIds } },
    });
    await prisma.outlet.deleteMany({ where: { id: { in: outletIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });

  it('persists PMS, PSP, and printer choices using references rather than secrets', async () => {
    const saved = await integrations.update(
      propertyIds[0]!,
      {
        pmsProvider: 'none',
        pmsCredentialsRef: null,
        pspProvider: 'flutterwave',
        pspCredentialsRef: 'vault://hotel/disabled/psp',
        printerProvider: 'epson_escpos',
        printerEndpoint: 'https://printer.integration.invalid/tickets',
        printerCredentialsRef: 'vault://hotel/disabled/printer',
      },
      'integration-admin',
    );
    expect(saved).toMatchObject({
      pmsProvider: 'none',
      pspProvider: 'flutterwave',
      printerProvider: 'epson_escpos',
    });
    await expect(pms.supportsRoomCharge(sessionIds[0]!)).resolves.toBe(false);
    await expect(pms.supportsRoomCharge(sessionIds[1]!)).resolves.toBe(true);
    const logs = await prisma.auditLog.findMany({
      where: { propertyId: propertyIds[0], action: 'admin.integration_config.updated' },
    });
    expect(JSON.stringify(logs)).not.toContain('vault://');
  });

  it('makes disabled FIRS explicit and skips every invoice transmission', async () => {
    await integrations.updateFirs(
      propertyIds[0]!,
      {
        provider: 'none',
        mode: 'disabled',
        merchantTin: null,
        credentialsRef: null,
        transmissionSchedule: '24h',
      },
      'integration-admin',
    );
    await expect(integrations.getFirs(propertyIds[0]!)).resolves.toMatchObject({
      provider: 'none',
      mode: 'disabled',
    });
    await expect(firs.prepareOrder(orderIds[0]!)).resolves.toEqual({ skipped: true });
    await expect(prisma.firsInvoiceRecord.count({ where: { orderId: orderIds[0] } })).resolves.toBe(
      0,
    );
  });

  it('runs a property sandbox end to end without affecting the disabled property', async () => {
    await integrations.updateFirs(
      propertyIds[1]!,
      {
        provider: 'local_sandbox',
        mode: 'sandbox',
        merchantTin: '98765432-0001',
        credentialsRef: null,
        transmissionSchedule: 'immediate',
      },
      'integration-admin',
    );
    const prepared = await firs.prepareOrder(orderIds[1]!);
    expect(prepared).toMatchObject({ status: 'pending', sandbox: true });
    if ('skipped' in prepared) throw new Error('Sandbox invoice was unexpectedly skipped');
    await integrations.updateFirs(
      propertyIds[1]!,
      {
        provider: 'none',
        mode: 'disabled',
        merchantTin: null,
        credentialsRef: null,
        transmissionSchedule: '24h',
      },
      'integration-admin',
    );
    await expect(firs.transmitRecord(prepared.id)).resolves.toMatchObject({ status: 'pending' });
    await integrations.updateFirs(
      propertyIds[1]!,
      {
        provider: 'local_sandbox',
        mode: 'sandbox',
        merchantTin: '98765432-0001',
        credentialsRef: null,
        transmissionSchedule: 'immediate',
      },
      'integration-admin',
    );
    const record = await firs.transmitRecord(prepared.id);
    expect(record).toMatchObject({
      provider: 'local_sandbox',
      merchantTin: '98765432-0001',
      sandbox: true,
      status: 'reported',
    });
    expect(record.firsReference).toMatch(/^FIRS-SB-/);
    await expect(firs.prepareOrder(orderIds[0]!)).resolves.toEqual({ skipped: true });
  });
});
