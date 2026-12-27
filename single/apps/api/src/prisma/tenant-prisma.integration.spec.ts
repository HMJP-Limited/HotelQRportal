import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  resolveStaffTenantScope,
  runWithTenantScope,
  tenantContextMiddleware,
} from './tenant-context.js';
import { TenantPrismaClient } from './tenant-prisma-client.js';

const control = new PrismaClient();
const tenant = new TenantPrismaClient();
const propertyIds: string[] = [];
const outletIds: string[] = [];
const userIds: string[] = [];
const groupId = randomUUID();

describe('NFR-DESIGN-002 Prisma tenant enforcement', () => {
  beforeAll(async () => {
    await Promise.all([control.$connect(), tenant.$connect()]);
  });

  afterAll(async () => {
    if (userIds.length) {
      await control.roleAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await control.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (outletIds.length) {
      await control.table.deleteMany({ where: { outletId: { in: outletIds } } });
      await control.outlet.deleteMany({ where: { id: { in: outletIds } } });
    }
    if (propertyIds.length) {
      await control.reservationHandoff.deleteMany({ where: { propertyId: { in: propertyIds } } });
      await control.property.deleteMany({ where: { id: { in: propertyIds } } });
    }
    await Promise.all([control.$disconnect(), tenant.$disconnect()]);
  });

  it('resolves all shift ledger relations for a hotel with no records', async () => {
    await runWithTenantScope([randomUUID()], async () => {
      const counts = await Promise.all([
        tenant.tillShift.count(),
        tenant.cashCollection.count(),
        tenant.cashPayout.count(),
        tenant.diningCheck.count(),
        tenant.settlementLine.count(),
      ]);
      expect(counts).toEqual([0, 0, 0, 0, 0]);
    });
  });
  it('intersects direct and relation-owned reads and mutations with the active property scope', async () => {
    const marker = randomUUID().slice(0, 8);
    const [propertyA, propertyB] = await Promise.all([
      control.property.create({ data: { name: `Tenant A ${marker}`, groupId } }),
      control.property.create({ data: { name: `Tenant B ${marker}`, groupId } }),
    ]);
    propertyIds.push(propertyA.id, propertyB.id);
    const [outletA, outletB] = await Promise.all([
      control.outlet.create({
        data: { propertyId: propertyA.id, nameI18n: { en: 'A' }, type: 'restaurant' },
      }),
      control.outlet.create({
        data: { propertyId: propertyB.id, nameI18n: { en: 'B' }, type: 'restaurant' },
      }),
    ]);
    outletIds.push(outletA.id, outletB.id);
    const [tableA, tableB] = await Promise.all([
      control.table.create({ data: { outletId: outletA.id, label: `A-${marker}` } }),
      control.table.create({ data: { outletId: outletB.id, label: `B-${marker}` } }),
    ]);
    const [handoffA, handoffB] = await Promise.all([
      control.reservationHandoff.create({ data: { propertyId: propertyA.id, source: 'guest_qr' } }),
      control.reservationHandoff.create({ data: { propertyId: propertyB.id, source: 'guest_qr' } }),
    ]);

    await runWithTenantScope([propertyA.id], async () => {
      await expect(
        tenant.reservationHandoff.findMany({
          where: { id: { in: [handoffA.id, handoffB.id] } },
        }),
      ).resolves.toMatchObject([{ id: handoffA.id }]);
      await expect(
        tenant.reservationHandoff.findUnique({ where: { id: handoffB.id } }),
      ).resolves.toBeNull();
      await expect(
        tenant.table.findMany({ where: { id: { in: [tableA.id, tableB.id] } } }),
      ).resolves.toMatchObject([{ id: tableA.id }]);
      await expect(tenant.table.findUnique({ where: { id: tableB.id } })).resolves.toBeNull();
      await expect(
        tenant.table.update({ where: { id: tableB.id }, data: { label: `blocked-${marker}` } }),
      ).rejects.toMatchObject({ code: 'P2025' });
      await expect(
        tenant.reservationHandoff.update({
          where: { id: handoffB.id },
          data: { source: 'native_app' },
        }),
      ).rejects.toMatchObject({ code: 'P2025' });
      await expect(
        tenant.reservationHandoff.update({
          where: { id: handoffA.id },
          data: { propertyId: propertyB.id },
        }),
      ).rejects.toThrow('Tenant scope rejected update');
      await expect(
        tenant.reservationHandoff.create({
          data: { propertyId: propertyB.id, source: 'native_app' },
        }),
      ).rejects.toThrow('Tenant scope rejected create');
      await expect(
        tenant.reservationHandoff.create({
          data: { propertyId: propertyA.id, source: 'native_app' },
        }),
      ).resolves.toMatchObject({ propertyId: propertyA.id });
      await expect(
        tenant.$transaction((transaction) => transaction.table.findMany()),
      ).resolves.toMatchObject([{ id: tableA.id }]);
    });

    await expect(
      control.reservationHandoff.findUniqueOrThrow({ where: { id: handoffB.id } }),
    ).resolves.toMatchObject({ source: 'guest_qr' });
  });

  it('allows a scoped group administrator to adopt a newly created property atomically', async () => {
    const anchor = propertyIds[0]!;
    const created = await runWithTenantScope(
      [anchor],
      async () => {
        const property = await tenant.property.create({ data: { name: 'New group property' } });
        await expect(
          tenant.reservationHandoff.create({
            data: { propertyId: property.id, source: 'native_app' },
          }),
        ).resolves.toMatchObject({ propertyId: property.id });
        return property;
      },
      { allowPropertyCreation: true },
    );
    propertyIds.push(created.id);
  });

  it('expands group-administrator scope without widening ordinary assignments', async () => {
    const ordinary = await resolveStaffTenantScope(control, [
      { propertyId: propertyIds[0]!, role: 'manager' },
    ]);
    expect([...ordinary.propertyIds]).toEqual([propertyIds[0]]);
    expect(ordinary.allowPropertyCreation).toBe(false);

    const outletScopedGroupAdmin = await resolveStaffTenantScope(control, [
      {
        propertyId: propertyIds[0]!,
        outletId: outletIds[0]!,
        role: 'group_admin',
      },
    ]);
    expect([...outletScopedGroupAdmin.propertyIds]).toEqual([propertyIds[0]]);
    expect(outletScopedGroupAdmin.allowPropertyCreation).toBe(false);

    const groupAdmin = await resolveStaffTenantScope(control, [
      { propertyId: propertyIds[0]!, role: 'group_admin' },
    ]);
    expect([...groupAdmin.propertyIds].sort()).toEqual(propertyIds.slice(0, 2).sort());
    expect(groupAdmin.allowPropertyCreation).toBe(true);
  });

  it('activates Prisma scope from an authenticated staff token', async () => {
    const user = await control.user.create({
      data: {
        propertyId: propertyIds[0],
        email: `tenant-guard-${randomUUID()}@example.invalid`,
        name: 'Tenant Guard Test',
        roleAssignments: {
          create: {
            propertyId: propertyIds[0]!,
            outletId: outletIds[0]!,
            role: 'kitchen',
          },
        },
      },
    });
    userIds.push(user.id);
    const guard = new JwtAuthGuard(
      tenant,
      new Reflector(),
      new ConfigService({ jwt: { secret: 'tenant-test-secret' }, nodeEnv: 'test' }),
    );
    const request = {
      headers: {
        authorization: `Bearer ${guard.signJwt({ sub: user.id, type: 'access', av: user.authVersion })}`,
      },
    };
    const context = {
      getHandler: () => tenantGuardHandler,
      getClass: () => TenantGuardController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    await withTenantRequest(async () => {
      await expect(guard.canActivate(context)).resolves.toBe(true);
      await expect(tenant.outlet.findMany()).resolves.toMatchObject([{ id: outletIds[0] }]);
    });

    await control.user.update({
      where: { id: user.id },
      data: { authVersion: { increment: 1 } },
    });
    await withTenantRequest(async () => {
      await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 401 });
    });
  });

  it('limits device approval and visibility to the active hotel', async () => {
    const a = await control.property.create({ data: { name: 'Mobile A' } });
    const b = await control.property.create({ data: { name: 'Mobile B' } });
    propertyIds.push(a.id, b.id);
    const data = { lastUser: 'Fixture', platform: 'android', digest: randomUUID() };
    const other = await control.staffDevice.create({ data: { ...data, propertyId: b.id } });
    await runWithTenantScope([a.id], async () => {
      const own = await tenant.staffDevice.create({ data: { ...data, propertyId: a.id } });
      expect(await tenant.staffDevice.findMany()).toMatchObject([{ id: own.id }]);
      expect(
        await tenant.staffDevice.updateMany({
          where: { id: other.id },
          data: { status: 'approved' },
        }),
      ).toEqual({ count: 0 });
      expect(
        await tenant.staffDevice.updateMany({
          where: { id: own.id },
          data: { status: 'approved' },
        }),
      ).toEqual({ count: 1 });
    });
  });
  it('applies a valid relation boundary to every property-owned Prisma model', async () => {
    const delegates = [
      'property',
      'reservationHandoff',
      'outlet',
      'room',
      'roomStay',
      'table',
      'tableMerge',
      'tableMergeMember',
      'qrToken',
      'user',
      'mfaEnrollment',
      'staffRefreshSession',
      'staffPasskey',
      'staffAuthChallenge',
      'staffBadge',
      'staffBadgePin',
      'staffBadgeBarcode',
      'staffCredentialToken',
      'staffMfaRecoveryCode',
      'ssoLoginAttempt',
      'roleAssignment',
      'staffShift',
      'menuItem',
      'menuCategory',
      'menuItemTranslation',
      'modifierGroup',
      'modifierOption',
      'outletMenuItem',
      'promotion',
      'menuRecommendation',
      'availability86',
      'guestSession',
      'pushSubscription',
      'cart',
      'cartItem',
      'order',
      'orderLocationEvent',
      'loyaltyAccount',
      'mobileLoyaltySession',
      'loyaltyEntry',
      'orderReview',
      'serviceRequest',
      'deliveryProof',
      'allergyMessage',
      'managerActionRequest',
      'orderItem',
      'deliveryException',
      'orderEvent',
      'payment',
      'expenseCategory',
      'supplier',
      'recurringExpense',
      'expense',
      'budget',
      'businessDay',
      'cashMovement',
      'pmsPosting',
      'webhookSubscription',
      'webhookEvent',
      'webhookDelivery',
      'firsInvoiceRecord',
      'firsProviderConfig',
      'propertyIntegrationConfig',
      'auditLog',
      'financialArchive',
      'printJob',
      'consentRecord',
    ] as const;
    const scopedClient = tenant as unknown as Record<
      (typeof delegates)[number],
      { findFirst(): Promise<unknown> }
    >;

    await runWithTenantScope([propertyIds[0]!], () =>
      Promise.all(delegates.map((delegate) => scopedClient[delegate].findFirst())),
    );
  });
});

function tenantGuardHandler() {}
class TenantGuardController {}

function withTenantRequest<T>(callback: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    tenantContextMiddleware({} as never, {} as never, () => {
      void callback().then(resolve, reject);
    });
  });
}
