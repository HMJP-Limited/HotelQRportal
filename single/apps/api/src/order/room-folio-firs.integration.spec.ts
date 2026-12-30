import { FolioController } from '../pms/folio.controller.js';
import { OrderController } from './order.controller.js';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { PlaceOrderInput } from '@hotelqr/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ConsentService } from '../consent/consent.service.js';
import type { FirsInvoicePayload, FirsProviderAdapter } from '../firs/firs.adapters.js';
import { FirsService } from '../firs/firs.service.js';
import { PmsService } from '../pms/pms.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { OrderService } from './order.service.js';
import { OwnerOrdersController } from './owner-orders.js';
import type { AuthService } from '../auth/auth.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const config = new ConfigService({
  nodeEnv: 'test',
  hotel: {
    brandName: 'M2 Folio Integration Hotel',
    vatRate: 0.075,
    serviceChargeRate: 0.1,
    guestLanguages: ['en', 'pcm'],
  },
  firs: {
    mode: 'sandbox',
    provider: 'nibss_ninvoicex',
    merchantTin: '12345678-0001',
  },
  pms: { adapter: 'local_ledger' },
  privacy: {
    encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    encryptionKeyId: 'room-folio-integration-v1',
  },
  guestPhoneRetentionDays: 30,
  orderCancelGraceMinutes: 5,
});

let providerShouldFail = false;
const firsAdapter: FirsProviderAdapter = {
  async transmit(invoice: FirsInvoicePayload) {
    if (providerShouldFail) throw new Error('simulated provider outage');
    const suffix = createHash('sha256').update(invoice.invoiceNumber).digest('hex').slice(0, 12);
    return {
      firsReference: `FIRS-INT-${suffix}`,
      firsQr: `https://verify.integration.invalid/${suffix}`,
      providerResponse: { integration: true },
    };
  },
  async checkStatus() {
    return 'reported';
  },
};

const pricing = new PricingService(config);
const carts = new CartService(prisma, pricing);
const encryption = new PhoneEncryptionService(config);
const audit = new AuditService(prisma);
const consent = new ConsentService(prisma, encryption, config);
const roomCharges = new RoomChargeService(prisma, encryption, audit);
const pms = new PmsService(prisma, config);
const firs = new FirsService(prisma, config, audit, firsAdapter);
const orders = new OrderService(prisma, pricing, carts, consent, roomCharges, pms, firs, config);

let propertyId: string;
let outletId: string;
let roomId: string;
let guestSessionId: string;
let menuItemId: string;
let outletMenuItemId: string;
let stayId: string;
let successfulOrderId: string;
let blockedOrderId: string;

const operator = (): StaffUserData => ({
  ...staff(),
  id: 'cashier-' + marker,
  email: 'cashier-' + marker + '@integration.invalid',
  roles: [{ role: 'cashier', propertyId }],
});
const staff = (): StaffUserData => ({
  id: `front-desk-${marker}`,
  email: `front-desk-${marker}@integration.invalid`,
  name: 'Integration Front Desk',
  propertyId,
  roles: [{ role: 'manager', propertyId }],
});

describe.sequential('M-2 verified room charge → FIRS clearance → local folio', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: {
        name: `Room Folio Hotel ${marker}`,
        baseCurrency: 'NGN',
        timeZone: 'Africa/Lagos',
        taxConfig: { vatRate: '0.075' },
        serviceChargePolicy: { rate: '0.10' },
      },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: {
        propertyId,
        nameI18n: { en: 'Restaurant' },
        type: 'restaurant',
        daypartConfig: [{ daypart: 'all_day', start: '00:00', end: '00:00' }],
      },
    });
    outletId = outlet.id;
    const rooms = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Rooms' }, type: 'in_room_dining' },
    });
    const rateId = randomUUID();
    await prisma.property.update({
      where: { id: propertyId },
      data: {
        outletServiceCharges: {
          outlets: {
            [outletId]: { enabled: false, percentBps: null, specialRateId: null },
            [rooms.id]: { enabled: true, percentBps: null, specialRateId: rateId },
          },
          specialRates: [
            {
              id: rateId,
              name: 'Room delivery',
              enabled: true,
              rate: { type: 'fixed', value: 100_000 },
            },
          ],
        },
      },
    });
    const room = await prisma.room.create({
      data: { propertyId, number: '1204', floor: '12' },
    });
    roomId = room.id;
    const item = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `FOLIO-DINNER-${marker}`,
        baseNameI18n: { en: 'Folio dinner' },
        baseDescI18n: { en: 'Room-folio integration fixture' },
        allergenTags: [],
        dietaryTags: [],
      },
    });
    menuItemId = item.id;
    const binding = await prisma.outletMenuItem.create({
      data: {
        outletId,
        menuItemId,
        priceMinor: 1_075_000,
        currency: 'NGN',
        availabilityWindows: ['all_day'],
      },
    });
    outletMenuItemId = binding.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        roomId,
        qrToken: `room-folio-${marker}`,
        signedTokenHash: `room-folio-${marker}`,
        deviceLanguage: 'en',
      },
    });
    guestSessionId = session.id;
  });

  it('records customer VAT only when the executive elects personal payment', async () => {
    const manager = staff();
    const owner = {
      ...staff(),
      id: randomUUID(),
      name: 'Executive QA',
      email: randomUUID() + '@example.invalid',
      roles: [{ role: 'group_admin', propertyId }],
    };
    for (const account of [manager, owner, operator()])
      await prisma.user.create({
        data: {
          id: account.id,
          propertyId,
          name: account.name,
          email: account.email,
          passwordHash: 'disabled',
          roleAssignments: { create: { propertyId, role: account.roles[0]!.role, scope: 'hotel' } },
        },
      });
    const controller = new OwnerOrdersController(prisma, orders, {} as AuthService);
    const draft = {
      outletId,
      destination: { kind: 'pickup' as const },
      items: [
        {
          outletMenuItemId,
          quantity: 1,
          selectedModifiers: [],
          notes: null,
          unitPriceMinor: 1075000,
        },
      ],
    };
    const proxy = {
      ...owner,
      id: randomUUID(),
      name: 'Admin QA',
      email: randomUUID() + '@example.invalid',
    };
    await prisma.user.create({
      data: {
        id: proxy.id,
        propertyId,
        name: proxy.name,
        email: proxy.email,
        roleAssignments: { create: { role: 'group_admin', propertyId, scope: 'hotel' } },
      },
    });
    const requestId = randomUUID();
    await controller.change(propertyId, operator(), {
      action: 'request',
      id: requestId,
      beneficiary: owner.id,
      purpose: 'Personal meal',
      occasion: '',
      guests: 1,
      expected: 1075000,
      draft,
    });
    const inbox = await controller.list(propertyId, proxy, undefined, undefined, 'inbox');
    expect(inbox.entries.find((r) => r.id === requestId)?.actions).toEqual(['confirm', 'reassign']);
    const confirm = {
      action: 'decide' as const,
      decision: 'confirm' as const,
      id: requestId,
      revision: 1,
    };
    for (const actor of [
      manager,
      operator(),
      { ...proxy, roles: [{ propertyId, role: 'group_admin', outletId }] },
    ])
      await expect(controller.change(propertyId, actor, confirm)).rejects.toMatchObject({
        status: 403,
      });
    await expect(
      controller.change(propertyId, proxy, {
        ...confirm,
        decision: 'personal',
        method: 'cash_on_delivery',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await controller.change(propertyId, proxy, confirm);
    await expect(controller.change(propertyId, proxy, confirm)).rejects.toMatchObject({
      status: 409,
    });
    const placed = await prisma.order.findMany({
      where: { idempotencyKey: 'director:' + requestId },
    });
    expect(placed).toMatchObject([{ totalMinor: 1075000, paymentMethod: 'owner_internal' }]);
    const [row] = await prisma.$queryRaw<
      { beneficiary: string; state: string; history: unknown[] }[]
    >`select beneficiary,state,history from owner_orders where id=${requestId}`;
    expect(row).toMatchObject({
      beneficiary: owner.id,
      state: 'approved',
      history: [
        { action: 'request', actor: operator().id },
        { action: 'confirm', actor: proxy.id, onBehalfOf: owner.id, authority: 'group_admin' },
      ],
    });
    const second = randomUUID();
    await controller.change(propertyId, operator(), {
      action: 'request',
      id: second,
      beneficiary: owner.id,
      purpose: 'Personal meal',
      occasion: '',
      guests: 1,
      expected: 1075000,
      draft,
    });
    const batch = {
      action: 'bulkReassign' as const,
      source: owner.id,
      beneficiary: proxy.id,
      reason: 'Correct account',
      orders: [
        { id: requestId, revision: 2 },
        { id: second, revision: 1 },
      ],
    };
    await expect(controller.change(propertyId, operator(), batch)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      controller.change(propertyId, proxy, { ...batch, source: randomUUID() }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      controller.change(propertyId, proxy, {
        ...batch,
        orders: [batch.orders[0]!, { id: second, revision: 2 }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const moved = await controller.change(propertyId, proxy, batch);
    expect(moved).toMatchObject({ count: 2 });
    const logs = await prisma.auditLog.findMany({
      where: { targetId: { in: [requestId, second] }, action: 'owner_order.reassign' },
    });
    expect(logs).toHaveLength(2);
    for (const log of logs)
      expect(log.after).toMatchObject({
        from: owner.id,
        to: proxy.id,
        batchId: (moved as { id: string }).id,
      });
    const refreshed = await controller.list(propertyId, proxy, undefined, undefined, 'inbox');
    expect(refreshed.entries.find((r) => r.id === second)).toMatchObject({
      beneficiaryId: proxy.id,
      state: 'requested',
      revision: 2,
    });
    await expect(controller.change(propertyId, proxy, batch)).rejects.toMatchObject({
      status: 409,
    });
    for (const decision of ['confirm', 'personal'] as const) {
      const id = randomUUID();
      await controller.change(propertyId, operator(), {
        action: 'request',
        id,
        beneficiary: owner.id,
        purpose: 'Personal meal',
        occasion: '',
        guests: 1,
        expected: 1075000,
        draft,
      });
      await controller.change(propertyId, owner, {
        action: 'decide',
        id,
        revision: 1,
        decision,
        ...(decision === 'personal' ? { method: 'cash_on_delivery' } : {}),
      });
      const order = await prisma.order.findUniqueOrThrow({
        where: { idempotencyKey: 'director:' + id },
      });
      expect(order).toMatchObject({
        taxMinor: decision === 'confirm' ? 0 : 75000,
        appliedVatRate: decision === 'confirm' ? '0' : '0.075',
        paymentMethod: decision === 'confirm' ? 'owner_internal' : 'cash_on_delivery',
        totalMinor: 1075000,
      });
      if (decision === 'confirm') {
        expect(await firs.prepareOrder(order.id)).toMatchObject({
          skipped: true,
          reason: 'internal',
        });
        expect(await prisma.firsInvoiceRecord.count({ where: { orderId: order.id } })).toBe(0);
      }
    }
  });

  it('stores only a keyed guest-name digest and exposes a non-sensitive stay response', async () => {
    const stay = await roomCharges.syncStay(
      {
        roomId,
        guestName: 'Adaeze Okafor',
        folioRef: `FOLIO-${marker}`,
      },
      staff(),
    );
    stayId = stay.id;

    expect(stay).not.toHaveProperty('guestName');
    expect(stay).not.toHaveProperty('guestNameDigest');
    const stored = await prisma.roomStay.findUniqueOrThrow({ where: { id: stayId } });
    expect(stored.guestNameDigest).toBe(
      encryption.blindIndex('room-charge-guest-name', '  ADAEZE   OKAFOR  '),
    );
    expect(stored.guestNameDigest).not.toContain('adaeze');
  });

  it('uses one generic failure for either a wrong room or a wrong guest name', async () => {
    for (const verification of [
      { roomNumber: '1204', guestName: 'Wrong Guest' },
      { roomNumber: '9999', guestName: 'Adaeze Okafor' },
    ]) {
      await expect(roomCharges.verify(guestSessionId, verification)).rejects.toMatchObject({
        response: {
          error: {
            code: 'ROOM_CHARGE_VERIFICATION_FAILED',
            message: 'Room number and guest name could not be verified',
          },
        },
      });
    }
  });

  it('charges once for staff cash delivery to a room and rejects a stale pickup total', async () => {
    const draft = {
      outletId,
      destination: { kind: 'room' as const, id: roomId },
      items: [
        {
          outletMenuItemId,
          quantity: 2,
          selectedModifiers: [],
          notes: null,
          unitPriceMinor: 1_075_000,
        },
      ],
      payment: { method: 'cash_on_delivery' as const },
    };
    await expect(
      orders.assistedOrder(operator(), { ...draft, destination: { kind: 'pickup' } }),
    ).resolves.toMatchObject({ serviceCharge: '0', total: '2150000' });
    await expect(orders.assistedOrder(operator(), draft)).resolves.toMatchObject({
      serviceCharge: '100000',
      total: '2250000',
    });
    await expect(
      orders.assistedOrder(operator(), {
        ...draft,
        requestId: randomUUID(),
        expectedTotalMinor: 2_150_000,
      }),
    ).rejects.toMatchObject({ response: { error: { code: 'TOTAL_CHANGED' } } });
    const placement = { ...draft, requestId: randomUUID(), expectedTotalMinor: 2_250_000 };
    const result = await confirmedPlacement(placement);
    expect(result).toMatchObject({ totalMinor: 2_250_000, paymentMethod: 'cash_on_delivery' });
    expect(await orders.assistedOrder(operator(), placement)).toEqual(result);
    expect(await prisma.order.findMany({ where: { outletId, roomId } })).toMatchObject([
      { serviceChargeIsFixed: true, serviceChargeMinor: 100_000, totalMinor: 2_250_000 },
    ]);
  });

  async function confirmedPlacement(body: import('@hotelqr/contracts').AssistedPlacement) {
    const actor = operator();
    try {
      return await orders.assistedOrder(actor, body);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const issue = (error.getResponse() as { error: { code: string; details: { token: string } } })
        .error;
      expect(issue.code).toBe('CHECK_REPEAT');
      const reviewed = { ...body, repeatCheck: issue.details.token };
      const result = await orders.assistedOrder(actor, reviewed);
      expect(await orders.assistedOrder(actor, body)).toEqual(result);
      expect(
        await prisma.auditLog.count({
          where: { targetId: result.id, action: 'order.repeat_confirmed' },
        }),
      ).toBe(1);
      return result;
    }
  }
  it('adds the same product repeatedly on one unpaid order and on another order', async () => {
    const item = {
      outletMenuItemId,
      quantity: 1,
      selectedModifiers: [],
      notes: null,
      unitPriceMinor: 1_075_000,
    };
    const lineIds = new Set<string>();
    for (const count of [2, 1]) {
      const placed = await confirmedPlacement({
        outletId,
        destination: { kind: 'pickup' },
        items: [item],
        payment: { method: 'cash_on_delivery' },
        requestId: randomUUID(),
        expectedTotalMinor: item.unitPriceMinor,
      });
      const original = await prisma.order.findUniqueOrThrow({ where: { id: placed.id } });
      const edit = {
        revision: original.revision,
        reason: 'Guest requested another serving',
        additions: Array.from({ length: count }, () => ({ ...item })),
        reductions: [],
      };
      const preview = await orders.changeUnpaid(operator(), outletId, original.id, edit);
      expect(preview.totalMinor).toBe((count + 1) * item.unitPriceMinor);
      const confirm = { ...edit, expectedTotalMinor: preview.totalMinor };
      await orders.changeUnpaid(operator(), outletId, original.id, confirm);
      await expect(
        orders.changeUnpaid(operator(), outletId, original.id, confirm),
      ).rejects.toThrow();
      const saved = await prisma.order.findUniqueOrThrow({
        where: { id: original.id },
        include: { items: true },
      });
      expect(saved.dailyNumber).toBe(original.dailyNumber);
      expect(saved.items).toHaveLength(count + 1);
      for (const line of saved.items) {
        expect(line.outletMenuItemId).toBe(outletMenuItemId);
        expect(line.id).not.toBe(outletMenuItemId);
        lineIds.add(line.id);
      }
    }
    expect(lineIds.size).toBe(5);
  });

  it('binds SKU and barcode sales to separate lines and rejects stale assignments', async () => {
    const link = randomUUID(),
      sku = 'FOLIO-DINNER-' + marker;
    await prisma.$executeRaw`insert into sku_options(property_id) values (${propertyId})`;
    await prisma.$executeRaw`insert into sku_links(id,property_id,item_id,code,normalized,details,state,actor)
      values (${link},${propertyId},${menuItemId},'4006381333931','04006381333931','{"units":1}'::jsonb,'active',${staff().id})`;
    const base = {
      outletMenuItemId,
      quantity: 1,
      selectedModifiers: [],
      notes: null,
      unitPriceMinor: 1075000,
    };
    const draft = {
      outletId,
      destination: { kind: 'pickup' as const },
      payment: { method: 'cash_on_delivery' as const },
      items: [
        { ...base, scanLinkId: link },
        { ...base, scanSku: sku },
      ],
    };
    await expect(
      orders.assistedOrder(operator(), { ...draft, items: [{ ...base, scanSku: 'WRONG' }] }),
    ).rejects.toThrow(/assignment changed/);
    const placement = { ...draft, requestId: randomUUID(), expectedTotalMinor: 2150000 };
    const placed = await confirmedPlacement(placement);
    await prisma.$executeRaw`update sku_links set state='retired' where id=${link}`;
    await expect(orders.assistedOrder(operator(), placement)).resolves.toEqual(placed);
    await expect(
      orders.assistedOrder(operator(), { ...placement, requestId: randomUUID() }),
    ).rejects.toThrow(/assignment changed/);
    const events = await prisma.$queryRaw<{ code: string; line: string }[]>`
      select e.details->'data'->>'code' code, i.id line from sku_events e
      join order_items i on i.id=e.details->'data'->>'lineId' and i."orderId"=e.details->'data'->>'orderId'
      where e.property_id=${propertyId} and e.action='sale'`;
    expect(new Set(events.map((e) => e.line)).size).toBe(2);
    expect(events.map((e) => e.code).sort()).toEqual(['4006381333931', sku]);
  });

  it('pre-clears a B2B invoice, posts the exact folio total, and replays idempotently', async () => {
    const cart = await createCartItem();
    expect(await carts.getOrCreateCart(guestSessionId, outletId)).toMatchObject({
      serviceChargeBasis: { type: 'fixed', minor: '100000' },
      totals: { serviceCharge: '100000', total: '1175000' },
    });
    const input = roomOrderInput(cart.cartId, cart.itemId);
    const idempotencyKey = `room-success-${marker}`;
    const first = await orders.placeOrder(guestSessionId, input, idempotencyKey);
    const replay = await orders.placeOrder(guestSessionId, input, idempotencyKey);
    successfulOrderId = first.order.id;

    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: successfulOrderId } }),
    ).toMatchObject({ outletId, roomId, serviceChargeIsFixed: true, serviceChargeMinor: 100_000 });
    expect(replay.order.id).toBe(successfulOrderId);
    expect(first.order).toMatchObject({
      status: 'placed',
      totalsMinor: {
        itemsSubtotal: '1075000',
        ofWhichVat: '75000',
        serviceCharge: '100000',
        total: '1175000',
      },
    });
    const [record, posting, recordCount, postingCount] = await Promise.all([
      prisma.firsInvoiceRecord.findFirstOrThrow({ where: { orderId: successfulOrderId } }),
      prisma.pmsPosting.findFirstOrThrow({ where: { orderId: successfulOrderId } }),
      prisma.firsInvoiceRecord.count({ where: { orderId: successfulOrderId } }),
      prisma.pmsPosting.count({ where: { orderId: successfulOrderId } }),
    ]);
    expect(record).toMatchObject({
      invoiceType: 'b2b',
      invoiceRevision: 1,
      status: 'cleared',
      merchantTin: '12345678-0001',
      buyerTin: '99887766-0001',
      buyerName: 'Buyer Limited',
      sandbox: true,
      attempts: 1,
    });
    expect(record.firsReference).toMatch(/^FIRS-INT-/);
    expect(record.firsQr).toMatch(/^https:\/\/verify\.integration\.invalid\//);
    await expect(orders.getReceipt(successfulOrderId, guestSessionId)).resolves.toMatchObject({
      order: { id: successfulOrderId },
      firs: {
        invoiceType: 'b2b',
        status: 'cleared',
        merchantTin: '12345678-0001',
        buyer: { tin: '99887766-0001', name: 'Buyer Limited' },
      },
    });
    expect(posting).toMatchObject({
      pmsVendor: 'local_ledger',
      pmsFolioRef: `FOLIO-${marker}`,
      amountMinor: 1_175_000,
      status: 'posted',
      attempts: 1,
    });
    expect(recordCount).toBe(1);
    expect(postingCount).toBe(1);
  });

  it('separates guest downloads from internal records and rejects a sandbox VAT invoice', async () => {
    const guest = await new OrderController(orders).getReceipt(
      { id: guestSessionId } as never,
      successfulOrderId,
    );
    expect(guest.document).toMatchObject({
      status: 'Charged to room',
      vat: 'VAT 7.5% (incl.)',
      posted: '1175000',
      outstanding: '0',
    });
    expect(guest.vatAvailable).toBe(false);
    expect(guest.order).not.toHaveProperty('id');
    expect(guest).not.toHaveProperty('firs');
    await expect(
      orders.getReceiptPdf(successfulOrderId, guestSessionId, 'a4', 'vat'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      orders.getReceiptPdf(successfulOrderId, guestSessionId, 'a4', 'reconciliation'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      orders.getStaffOrderPrint(
        successfulOrderId,
        outletId,
        { ...staff(), roles: [{ role: 'front_desk', propertyId }] },
        'reconciliation',
      ),
    ).rejects.toMatchObject({ status: 404 });
    const report = await orders.getStaffOrderPrint(
      successfulOrderId,
      outletId,
      staff(),
      'reconciliation',
    );
    expect(report.fileName).toMatch(/^reconciliation-/);
    expect(Buffer.from(report.bytes).toString('ascii', 0, 4)).toBe('%PDF');
  });
  it('issues a folio for an authorized stay with confirmed charges and guards against stale edits', async () => {
    const folios = new FolioController(prisma);
    const actor: StaffUserData = {
      ...staff(),
      id: randomUUID(),
      roles: [{ role: 'front_desk', propertyId }],
    };
    const input = { accommodation: 5000000, paid: 500000, other: 0, revision: 0, currency: 'NGN' };
    const reply = {
      type() {
        return this;
      },
      header() {
        return this;
      },
      send(v: Buffer) {
        return v;
      },
    };
    await expect(folios.pdf(stayId, actor, reply as never)).rejects.toMatchObject({ status: 409 });
    await expect(
      folios.saveStatement(
        stayId,
        { ...actor, roles: [{ role: 'front_desk', propertyId: randomUUID() }] },
        input,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(await folios.saveStatement(stayId, actor, input)).toMatchObject({ revision: 1 });
    await expect(folios.saveStatement(stayId, actor, input)).rejects.toMatchObject({ status: 409 });
    await expect(
      folios.pdf(
        stayId,
        { ...actor, roles: [{ role: 'front_desk', propertyId, outletId }] },
        reply as never,
      ),
    ).rejects.toMatchObject({ status: 404 });
    const bytes = await folios.pdf(stayId, actor, reply as never);
    expect((bytes as unknown as Buffer).toString('ascii', 0, 4)).toBe('%PDF');
  });

  it('creates an immutable financial revision and posts only the room-tip delta', async () => {
    for (const status of ['accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered']) {
      await orders.transitionStatus(successfulOrderId, status, 'staff', staff().id);
    }
    const key = `room-tip-${marker}`;
    const first = await orders.addTip(successfulOrderId, 20_000, guestSessionId, key);
    const replay = await orders.addTip(successfulOrderId, 20_000, guestSessionId, key);
    expect(replay.order.totalsMinor).toEqual(first.order.totalsMinor);

    const [storedOrder, records, postings] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: successfulOrderId } }),
      prisma.firsInvoiceRecord.findMany({
        where: { orderId: successfulOrderId },
        orderBy: { invoiceRevision: 'asc' },
      }),
      prisma.pmsPosting.findMany({
        where: { orderId: successfulOrderId, status: 'posted' },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    expect(storedOrder).toMatchObject({
      financialRevision: 2,
      tipMinor: 20_000,
      totalMinor: 1_195_000,
    });
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.invoiceRevision)).toEqual([1, 2]);
    expect(records[0]!.payload).toMatchObject({ totalMinor: 1_175_000 });
    expect(records[1]).toMatchObject({
      invoiceNumber: expect.stringMatching(/-R2$/),
      status: 'cleared',
    });
    expect(records[1]!.payload).toMatchObject({
      totalMinor: 1_195_000,
      lineItems: expect.arrayContaining([
        expect.objectContaining({ description: 'Gratuity', lineTotalMinor: 20_000 }),
      ]),
    });
    expect(postings.map((posting) => posting.amountMinor)).toEqual([1_175_000, 20_000]);
  });

  it('holds the folio on provider failure and releases it only after an audited override', async () => {
    providerShouldFail = true;
    const cart = await createCartItem();
    const placed = await orders.placeOrder(
      guestSessionId,
      roomOrderInput(cart.cartId, cart.itemId),
      `room-blocked-${marker}`,
    );
    blockedOrderId = placed.order.id;

    const failed = await prisma.firsInvoiceRecord.findFirstOrThrow({
      where: { orderId: blockedOrderId },
    });
    expect(failed).toMatchObject({
      status: 'failed',
      errorCode: 'PROVIDER_UNAVAILABLE',
      attempts: 1,
    });
    expect(await prisma.pmsPosting.count({ where: { orderId: blockedOrderId } })).toBe(0);
    await expect(pms.postFolio(blockedOrderId)).resolves.toEqual({
      blocked: true,
      reason: 'awaiting_firs_clearance',
    });
    await expect(orders.getReceipt(blockedOrderId, guestSessionId)).rejects.toMatchObject({
      response: { error: { code: 'AWAITING_FIRS_CLEARANCE' } },
    });

    const reason = 'Provider outage approved by the duty manager at end of shift';
    await firs.overrideClearance(failed.id, reason, staff());
    await expect(pms.postFolio(blockedOrderId)).resolves.toMatchObject({ status: 'posted' });
    await expect(orders.getReceipt(blockedOrderId, guestSessionId)).resolves.toMatchObject({
      order: { id: blockedOrderId },
      firs: { status: 'failed' },
    });
    const auditEntry = await prisma.auditLog.findFirstOrThrow({
      where: { targetId: failed.id, action: 'firs.clearance_overridden' },
    });
    expect(auditEntry).toMatchObject({
      actorId: staff().id,
      propertyId,
      reason,
      targetType: 'firs_invoice_record',
    });
  });

  it('keeps B2C ordering non-blocking and reports the invoice when service completes', async () => {
    providerShouldFail = false;
    const cart = await createCartItem();
    const placed = await orders.placeOrder(
      guestSessionId,
      {
        cartId: cart.cartId,
        paymentMethod: 'cash_on_delivery',
        scheduledFor: null,
        allergenAcknowledgements: [],
        buyer: null,
        roomCharge: null,
        notify: null,
      },
      `b2c-report-${marker}`,
    );
    expect(placed).toMatchObject({ order: { status: 'placed' }, firs: null });
    expect(await prisma.firsInvoiceRecord.count({ where: { orderId: placed.order.id } })).toBe(0);

    for (const status of [
      'accepted',
      'preparing',
      'ready',
      'out_for_delivery',
      'delivered',
      'completed',
    ]) {
      await orders.transitionStatus(placed.order.id, status, 'staff', staff().id);
    }
    const completed = await orders.getReceipt(placed.order.id, guestSessionId);
    expect(completed).toMatchObject({
      order: { status: 'completed' },
      firs: {
        invoiceType: 'b2c',
        status: 'reported',
        buyer: null,
        merchantTin: '12345678-0001',
      },
    });
    expect(await prisma.firsInvoiceRecord.count({ where: { orderId: placed.order.id } })).toBe(1);
  });

  it('invalidates room-charge verification immediately after checkout', async () => {
    await expect(roomCharges.checkout(roomId, staff())).rejects.toMatchObject({ status: 409 });
    for (const status of ['accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered'])
      await orders.transitionStatus(blockedOrderId, status, 'staff', staff().id);
    await expect(roomCharges.checkout(roomId, staff())).rejects.toThrow(/late orders/);
    await prisma.order.updateMany({
      where: { roomId, paymentMethod: 'cash_on_delivery', status: 'placed' },
      data: { status: 'cancelled' },
    });
    const meal = await prisma.order.findFirstOrThrow({
      where: { roomId, paymentMethod: 'cash_on_delivery', status: 'completed' },
    });
    await prisma.payment.create({
      data: {
        id: randomUUID(),
        orderId: meal.id,
        method: 'pos',
        provider: 'test',
        amountMinor: meal.totalMinor,
        status: 'captured',
        idempotencyKey: randomUUID(),
      },
    });
    await expect(roomCharges.checkout(roomId, staff())).rejects.toThrow(/full stay balance/);
    const charges = await prisma.pmsPosting.aggregate({
      where: { order: { roomStayId: stayId }, status: 'posted' },
      _sum: { amountMinor: true },
    });
    await new FolioController(prisma).saveStatement(
      stayId,
      { ...staff(), roles: [{ role: 'front_desk', propertyId }] },
      {
        accommodation: 5000000,
        other: 0,
        paid: 5000000 + (charges._sum.amountMinor ?? 0),
        revision: 1,
        currency: 'NGN',
      },
    );
    await expect(roomCharges.checkout(roomId, staff())).resolves.toEqual({ checkedOut: true });
    const cart = await createCartItem();

    await expect(
      orders.placeOrder(
        guestSessionId,
        roomOrderInput(cart.cartId, cart.itemId),
        `room-after-checkout-${marker}`,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      await prisma.order.count({ where: { idempotencyKey: `room-after-checkout-${marker}` } }),
    ).toBe(0);
  });

  it('prices tray deliveries once across dishes, revises the count and audits manager waivers', async () => {
    const rooms = await prisma.outlet.findFirstOrThrow({
      where: { propertyId, type: 'in_room_dining' },
    });
    const id = randomUUID();
    await prisma.property.update({
      where: { id: propertyId },
      data: {
        outletServiceCharges: {
          outlets: { [rooms.id]: { enabled: true, percentBps: null, specialRateId: id } },
          specialRates: [
            {
              id,
              name: 'Room trays',
              enabled: true,
              rate: { type: 'tray', scope: 'food', categoryIds: [], value: 100000 },
            },
          ],
        },
      },
    });
    const line = {
      outletMenuItemId,
      quantity: 3,
      selectedModifiers: [],
      notes: null,
      unitPriceMinor: 1075000,
    };
    const draft = {
      outletId,
      destination: { kind: 'room' as const, id: roomId },
      items: [line],
      payment: { method: 'cash_on_delivery' as const },
    };
    await expect(orders.assistedOrder(operator(), draft)).rejects.toThrow(/trays/);
    const two = { ...draft, serviceUnits: 2 };
    await expect(orders.assistedOrder(operator(), two)).resolves.toMatchObject({
      total: '3425000',
      serviceCharge: '200000',
    });
    await confirmedPlacement({
      ...two,
      requestId: randomUUID(),
      expectedTotalMinor: 3425000,
    });
    const order = await prisma.order.findFirstOrThrow({
      where: { propertyId, totalMinor: 3425000 },
    });
    const edit = {
      revision: order.revision,
      reductions: [],
      additions: [{ ...line, quantity: 1 }],
      reason: 'Extra dish on same tray',
      serviceUnits: 2,
    };
    await expect(
      orders.changeUnpaid(operator(), outletId, order.id, { ...edit, expectedTotalMinor: 4500000 }),
    ).resolves.toMatchObject({ serviceChargeMinor: 200000, totalMinor: 4500000 });
    await expect(
      orders.changeUnpaid(operator(), outletId, order.id, {
        ...edit,
        revision: order.revision + 1,
        additions: [],
        serviceUnits: 3,
        reason: 'Third tray requested',
        expectedTotalMinor: 4600000,
      }),
    ).resolves.toMatchObject({ serviceChargeMinor: 300000 });
    const revised = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect(revised).toHaveLength(2);
    for (const i of revised)
      expect(i.menuItemSnapshot).toMatchObject({
        serviceCount: { units: 3, unit: 'tray', rateMinor: 100000 },
      });
    const waived = {
      ...two,
      waiverReason: 'Complimentary delivery',
      requestId: randomUUID(),
      expectedTotalMinor: 3225000,
    };
    await expect(
      orders.assistedOrder({ ...staff(), roles: [{ role: 'cashier', propertyId }] }, waived),
    ).rejects.toThrow(/manager/);
    await expect(orders.assistedOrder(staff(), waived)).rejects.toThrow(/order taker/);
    expect(
      await prisma.auditLog.count({
        where: { propertyId, action: 'order.service_charge_waived' },
      }),
    ).toBe(0);
    const cart = await carts.getOrCreateCart(guestSessionId, outletId);
    expect(cart.serviceChargeBasis).toMatchObject({ unit: 'tray', minor: '100000' });
    const input = {
      ...roomOrderInput(cart.cartId, cart.items[0]!.id),
      buyer: null,
      roomCharge: null,
      paymentMethod: 'cash_on_delivery' as const,
      serviceUnits: 2,
      expectedTotalMinor: Number(cart.totals.itemsSubtotal) + 200000,
    };
    await expect(
      orders.placeOrder(guestSessionId, input, 'trays-' + marker),
    ).resolves.toMatchObject({ order: { totalsMinor: { serviceCharge: '200000' } } });
  });

  it('splits a mixed order from staff, replays, changes the drink quantity and cancels the drink only', async () => {
    const { operations, prepBoard } = await import('../manager/pos-operations.js');
    await prisma.property.update({
      where: { id: propertyId },
      data: {
        outletServiceCharges: {
          outlets: { [outletId]: { enabled: false, percentBps: null, specialRateId: null } },
          specialRates: [],
        },
      },
    });
    const bar = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Inner Bar' }, type: 'bar' },
    });
    const drink = await prisma.menuItem.create({
      data: { propertyId, sku: 'TDH-RED-123', baseNameI18n: { en: 'Water' }, baseDescI18n: {} },
    });
    const local = await prisma.outletMenuItem.create({
      data: { menuItemId: drink.id, outletId, priceMinor: 100000 },
    });
    await prisma.outletMenuItem.create({
      data: { menuItemId: drink.id, outletId: bar.id, priceMinor: 110000 },
    });
    await operations(prisma, propertyId, staff().id, {
      area: 'routing',
      revision: 0,
      reason: 'Test rules',
      settings: {
        enabled: true,
        rules: [{ source: outletId, food: outletId, drinks: bar.id, autoPrint: false }],
      },
    });
    const draft = {
      outletId,
      destination: { kind: 'pickup' as const },
      items: [
        {
          outletMenuItemId,
          quantity: 1,
          selectedModifiers: [],
          notes: null,
          unitPriceMinor: 1075000,
        },
        {
          outletMenuItemId: local.id,
          quantity: 2,
          selectedModifiers: [],
          notes: 'Chilled',
          unitPriceMinor: 100000,
        },
      ],
      payment: { method: 'cash_on_delivery' as const },
    };
    const placement = { ...draft, requestId: randomUUID(), expectedTotalMinor: 1275000 };
    const sale = await confirmedPlacement(placement);
    expect(await orders.assistedOrder(operator(), placement)).toEqual(sale);
    const view = async () => (await prepBoard(prisma, propertyId, staff())).tickets;
    expect(await view()).toHaveLength(2);
    const original = (await view()).find((t) => t.section === 'drinks')!;
    expect(original.destination).toBe(bar.id);
    expect(original.lines[0].notes).toBe('Chilled');
    await operations(prisma, propertyId, staff().id, {
      area: 'routing',
      revision: 1,
      reason: 'Test pause',
      settings: { enabled: false, rules: [] },
    });
    const change = async (n: number, amount: number) => {
      const order = await prisma.order.findUniqueOrThrow({
        where: { id: original.order_id },
        include: { items: true },
      });
      const line = order.items.find((i) => i.outletMenuItemId === local.id)!;
      await orders.changeUnpaid(operator(), outletId, order.id, {
        revision: order.revision,
        reason: 'Wrong quantity',
        additions: [],
        reductions: [{ id: line.id, remaining: n }],
        expectedTotalMinor: amount,
      });
    };
    await change(1, 1175000);
    expect((await view()).find((t) => t.section === 'drinks')?.delta).toEqual([
      'REMOVE 1 x Water · Chilled',
    ]);
    await change(0, 1075000);
    expect((await view()).find((t) => t.section === 'drinks')?.stage).toBe('cancelled');
    expect((await view()).find((t) => t.section === 'food')?.revision).toBe(1);
  });

  afterAll(async () => {
    if (propertyId) {
      const orderIds = (
        await prisma.order.findMany({ where: { propertyId }, select: { id: true } })
      ).map((order) => order.id);
      await prisma.$executeRaw`delete from prep_tickets where order_id in (select id from orders where "propertyId"=${propertyId})`;
      await prisma.$executeRaw`delete from prep_orders where order_id in (select id from orders where "propertyId"=${propertyId})`;
      await prisma.$executeRaw`delete from pos_options where property_id=${propertyId}`;
      await prisma.idempotencyRecord.deleteMany({ where: { resourceId: { in: orderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.pmsPosting.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.firsInvoiceRecord.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.$executeRaw`DELETE FROM owner_orders WHERE property_id=${propertyId}`;
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      await prisma.cartItem.deleteMany({ where: { cart: { outletId } } });
      await prisma.cart.deleteMany({ where: { outletId } });
      await prisma.consentRecord.deleteMany({ where: { guestSessionId } });
      await prisma.guestSession.deleteMany({ where: { outletId } });
      await prisma.$executeRaw`delete from hotel_room_work where room=${roomId}`;
      await prisma.roomStay.deleteMany({ where: { roomId } });
      await prisma.outletMenuItem.deleteMany({ where: { outlet: { propertyId } } });
      await prisma.$executeRaw`delete from sku_links where property_id=${propertyId}`;
      await prisma.menuItem.deleteMany({ where: { propertyId } });
      await prisma.room.deleteMany({ where: { id: roomId } });
      await prisma.outlet.deleteMany({ where: { propertyId } });
      await prisma.roleAssignment.deleteMany({ where: { propertyId } });
      await prisma.user.deleteMany({ where: { propertyId } });
      // Immutable posting dates retain their test property in the disposable database.
      await prisma.$executeRaw`delete from properties where id=${propertyId}
        and not exists (select 1 from lodging_event_dates where property_id=${propertyId})`;
    }
    await prisma.$disconnect();
  });
});

async function createCartItem() {
  const cart = await carts.addItem(guestSessionId, outletId, {
    outletMenuItemId,
    quantity: 1,
    selectedModifiers: [],
    notes: null,
    allergenAcknowledgements: [],
  });
  return { cartId: cart.cartId, itemId: cart.items[0]!.id };
}

function roomOrderInput(cartId: string, cartItemId: string): PlaceOrderInput {
  return {
    cartId,
    paymentMethod: 'room_charge',
    scheduledFor: null,
    allergenAcknowledgements: [cartItemId],
    buyer: { tin: '99887766-0001', name: 'Buyer Limited', kind: 'b2b' },
    roomCharge: { roomNumber: ' 1204 ', guestName: 'adaeze   okafor' },
    notify: null,
  };
}
