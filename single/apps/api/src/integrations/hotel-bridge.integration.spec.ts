import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { MobileAdminController, MobileController } from '../staff/mobile.controller.js';
import { releases } from '../auth/staff-release.js';
import { defaults } from '../printer/routes.js';
import { postToHotel } from './hotel-bridge.js';

it('requires a matching provider response, outlet, cashier, outstanding balance and dispatch before settlement', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID(),
    outletId = randomUUID(),
    id = randomUUID(),
    target = 'till1';
  const actor = {
    id: randomUUID(),
    email: 'pilot@example.invalid',
    name: 'Pilot',
    propertyId,
    roles: [{ role: 'cashier', outletId, propertyId }],
  };
  const config = { propertyId, url: 'https://pos.example.invalid', token: 'x'.repeat(32) };
  const pos = { ...config, outletId, target, terminalId: 'TERM1', provider: 'paystack' };
  const api = new ManualPaymentsController(db);
  const guestSessionId = randomUUID();
  const response = (changes: object) =>
    vi.stubGlobal('fetch', async (_: string, opt: RequestInit) =>
      Response.json({
        ...JSON.parse(String(opt.body)),
        status: 'captured',
        transactionId: 'CHECK-1',
        ...changes,
      }),
    );
  try {
    vi.stubEnv('HOTELQR_TERMINAL_BRIDGES', JSON.stringify([pos]));
    response({});
    await db.property.create({ data: { id: propertyId, name: 'Mobile test' } });
    await db.outlet.create({
      data: {
        id: outletId,
        propertyId,
        nameI18n: { en: 'Test' },
        type: 'room_service',
        printRoutes: { ...defaults, terminal: target },
      },
    });
    await db.guestSession.create({
      data: {
        id: guestSessionId,
        outletId,
        qrToken: 'staff-assisted',
        signedTokenHash: randomUUID(),
      },
    });
    const order = await db.order.create({
      data: {
        id,
        number: id.slice(0, 12),
        guestSessionId,
        propertyId,
        outletId,
        subtotalMinor: 100,
        totalMinor: 100,
        taxMinor: 0,
        serviceChargeMinor: 0,
        status: 'placed',
        paymentMethod: 'manual_pos',
        createdByStaff: actor.id,
      },
    });
    const staff = new MobileController(db, {} as never);
    expect((await staff.activity(actor, outletId)).placed).toBe(1);
    await expect(
      staff.activity(
        { ...actor, roles: [{ ...actor.roles[0]!, outletId: randomUUID() }] },
        outletId,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(api.status(outletId, id, actor)).rejects.toMatchObject({ status: 409 });
    await db.auditLog.create({
      data: {
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        targetId: id,
        action: 'pos.amount.requested',
        after: { target, key: ['terminal', id, order.financialRevision, 100].join(':') },
      },
    });
    await expect(
      api.status(outletId, id, { ...actor, roles: [{ ...actor.roles[0]!, role: 'waiter' }] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(api.status(randomUUID(), id, actor)).rejects.toMatchObject({ status: 404 });
    for (const bad of [
      { currency: 'USD' },
      { amountMinor: 99 },
      { orderId: 'wrong' },
      { target: 'wrong' },
      { terminalId: 'other' },
      { reference: 'wrong' },
      { status: 'accepted' },
    ]) {
      response(bad);
      await expect(api.status(outletId, id, actor)).rejects.toThrow();
    }
    response({ status: 'pending' });
    expect(await api.status(outletId, id, actor)).toEqual({ pending: true });
    expect(await db.payment.count({ where: { orderId: id } })).toBe(0);
    response({});
    await api.status(outletId, id, actor);
    await expect(api.status(outletId, id, actor)).rejects.toMatchObject({ status: 409 });
    expect(await db.payment.count({ where: { orderId: id, status: 'captured' } })).toBe(1);
    const admin = new MobileAdminController(
      db,
      { verifyStepUp: (s: string) => s === 'test' } as never,
      {} as never,
    );
    const owner = { ...actor, roles: [{ role: 'group_admin', propertyId }] };
    const policy = {
      platform: 'android' as const,
      minimum: '1.0.3',
      latest: '1.0.4',
      url: 'https://play.google.com/store/apps/',
    };
    await expect(admin.publish(actor, propertyId, 'test', policy)).rejects.toMatchObject({
      status: 403,
    });
    await expect(admin.publish(owner, propertyId, '', policy)).rejects.toMatchObject({
      status: 403,
    });
    await admin.publish(owner, propertyId, 'test', policy);
    expect(await releases(db, propertyId)).toEqual([policy]);
    for (const vendor of ['protel', 'opera', 'cloudbeds', 'mews']) {
      vi.stubEnv(
        'HOTELQR_FOLIO_BRIDGES',
        JSON.stringify([{ ...config, vendor, start: '2026-01-01T00:00:00Z' }]),
      );
      const data = {
        orderId: id,
        folioRef: 'F01',
        amountMinor: 100,
        currency: 'NGN',
        roomNumber: '1',
        description: 'Test',
      };
      response({ status: 'posted', folioRef: 'wrong' });
      expect((await postToHotel(propertyId, vendor, id, data)).success).toBe(false);
      response({ status: 'posted' });
      expect((await postToHotel(propertyId, vendor, id, data)).success).toBe(true);
      response({ status: 'reversed' });
      expect((await postToHotel(propertyId, vendor, id, data, true)).success).toBe(true);
    }
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await db.payment.deleteMany({ where: { orderId: id } });
    await db.order.deleteMany({ where: { id } });
    await db.guestSession.deleteMany({ where: { id: guestSessionId } });
    await db.outlet.deleteMany({ where: { id: outletId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
