import { it, expect, vi, afterEach } from 'vitest';
import { EquipmentController } from './equipment.controller.js';
import { defaults } from '../printer/routes.js';
import { gatewayAuth } from '../printer/gateway-auth.js';
import { createHash, createHmac } from 'node:crypto';
const endpoint = 'https://gateway.invalid/jobs';
const actor = {
  id: 'u',
  roles: [{ role: 'cashier', outletId: 'pool', propertyId: 'hotel' }],
} as never;
function fixture() {
  vi.stubEnv('HOTELQR_GATEWAY_URL', endpoint);
  vi.stubEnv('HOTELQR_GATEWAY_SECRET', 'k'.repeat(40));
  vi.stubEnv('HOTELQR_GATEWAY_PROPERTY_ID', 'hotel');
  const send = vi.fn().mockImplementation(async () => Response.json({ status: 'accepted' }));
  vi.stubGlobal('fetch', send);
  const order = {
    id: 'id',
    propertyId: 'hotel',
    financialRevision: 3,
    number: 'A1',
    currency: 'NGN',
    status: 'placed',
    totalMinor: 1000,
    cashCollections: [{ amountMinor: 400 }],
    cashPayouts: [],
    payments: [],
    pmsPostings: [],
    managerActions: [],
    outlet: { printRoutes: { ...defaults, terminal: 'pos-a' } },
  };
  const db = {
    $transaction: async <T>(run: (tx: unknown) => Promise<T>): Promise<T> => run(db),
    $executeRaw: vi.fn(),
    order: { findFirst: vi.fn().mockResolvedValue(order) },
    auditLog: { create: vi.fn(), findFirst: vi.fn().mockResolvedValue(null) },
    managerActionRequest: { count: async () => 0 },
  };
  const controller = new EquipmentController(
    db as never,
    {} as never,
    { get: async () => ({ printerProvider: 'epson_escpos', printerEndpoint: endpoint }) } as never,
    {} as never,
  );
  return { db, send, controller };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('sends only the current POS balance with signed, repeatable keys and never captures payments', async () => {
  const { controller, db, send } = fixture();
  const request = () =>
    controller.terminal('pool', 'id', actor, { currency: 'NGN', amountMinor: 600 });
  await request();
  await request();
  expect(db.order.findFirst.mock.calls[0]![0].where).toMatchObject({
    outletId: 'pool',
    paymentMethod: 'manual_pos',
    outlet: { OR: [{ propertyId: 'hotel', id: 'pool' }] },
  });
  for (const [, init] of send.mock.calls) {
    const headers = init.headers;
    const key = 'terminal:id:3:600';
    expect(headers['x-idempotency-key']).toBe(key);
    const content = [
      headers['x-hotelqr-time'],
      'terminal',
      'pos-a',
      key,
      createHash('sha256').update(init.body).digest('hex'),
    ].join('\n');
    expect(headers['x-hotelqr-signature']).toBe(
      createHmac('sha256', 'k'.repeat(40)).update(content).digest('hex'),
    );
    expect(JSON.parse(Buffer.from(init.body).toString())).toMatchObject({
      amountMinor: 600,
      currency: 'NGN',
    });
  }
  expect(send).toHaveBeenCalledTimes(2);
  expect(() => gatewayAuth('other', endpoint, 'drawer', 'test', 'id', Buffer.alloc(1))).toThrow();
});
it('blocks missing bills, changed balances and incorrect currency before dispatch', async () => {
  const { controller, db, send } = fixture();
  for (const body of [
    { currency: 'USD', amountMinor: 600 },
    { currency: 'NGN', amountMinor: 1000 },
  ]) {
    await expect(controller.terminal('pool', 'id', actor, body)).rejects.toMatchObject({
      status: 409,
    });
  }
  db.order.findFirst.mockResolvedValueOnce(null);
  await expect(
    controller.terminal('pool', 'id', actor, { amountMinor: 600, currency: 'NGN' }),
  ).rejects.toMatchObject({ status: 404 });
  expect(send).not.toHaveBeenCalled();
});

it('requires step up, an enabled drawer and an audited outlet before a manual pulse', async () => {
  const { db, send } = fixture();
  const routes = { ...defaults, cashier: 'receipt', drawer: false };
  const service = new EquipmentController(
    {
      ...db,
      outlet: { findFirst: async () => ({ propertyId: 'hotel', printRoutes: routes }) },
    } as never,
    { verifyStepUp: (s: string) => s === 'test' } as never,
    { get: async () => ({ printerProvider: 'epson_escpos', printerEndpoint: endpoint }) } as never,
    {} as never,
  );
  const body = { requestId: 'ddfe4f08-a2b1-43f3-abff-bd63fc761ddc', reason: 'Change float' };
  await expect(service.drawer(actor, 'pool', '', body)).rejects.toMatchObject({ status: 403 });
  await expect(service.drawer(actor, 'pool', 'test', body)).rejects.toMatchObject({ status: 403 });
  expect(send).not.toHaveBeenCalled();
  routes.drawer = true;
  await service.drawer(actor, 'pool', 'test', body);
  expect(send).toHaveBeenCalledTimes(1);
  expect(db.auditLog.create.mock.invocationCallOrder[0]!).toBeLessThan(
    send.mock.invocationCallOrder[0]!,
  );
});
