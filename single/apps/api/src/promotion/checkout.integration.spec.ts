import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import { OrderService } from '../order/order.service.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { SessionService } from '../session/session.service.js';
import { PromotionAdminController } from './admin.controller.js';
import { issueAppOrderLink } from './app-order-handoff.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PlaceOrderInput, PromotionCampaign } from '@hotelqr/contracts';

const settings: PromotionCampaign = {
  name: 'Test campaign',
  enabled: true,
  code: null,
  kind: 'percent',
  value: 1000,
  outletIds: [],
  menuSections: [],
  menuItemIds: [],
  channels: [],
  startsAt: null,
  endsAt: null,
  daysOfWeek: [],
  dailyStart: null,
  dailyEnd: null,
  minimumMinor: null,
  maximumMinor: null,
  maxUses: null,
  budgetMinor: null,
};

it('enforces access, receipts, payment totals, channel provenance and concurrent promotion caps', async () => {
  const db = new PrismaClient();
  const config = new ConfigService({
    nodeEnv: 'test',
    hotel: { vatRate: 0.075, serviceChargeRate: 0 },
  });
  const pricing = new PricingService(config);
  const carts = new CartService(db, pricing);
  const orders = new OrderService(
    db,
    pricing,
    carts,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    config,
  );
  const admin = new PromotionAdminController(db, {
    verifyStepUp: (token: string) => token === 'qa-proof',
  } as AuthService);
  const sessions = new SessionService(db, config);
  const bills = new ManualPaymentsController(db);
  const hotel = await db.property.create({
    data: { name: 'QA promotion hotel', checkoutMethods: ['manual_pos'], timeZone: 'Africa/Lagos' },
  });
  const otherHotel = await db.property.create({ data: { name: 'Other QA property' } });
  try {
    const outlet = await db.outlet.create({
      data: { propertyId: hotel.id, type: 'restaurant', nameI18n: { en: 'QA restaurant' } },
    });
    const elsewhere = await db.outlet.create({
      data: { propertyId: otherHotel.id, type: 'restaurant', nameI18n: { en: 'Elsewhere' } },
    });
    const user = {
      id: randomUUID(),
      propertyId: hotel.id,
      email: 'promo-qa@example.invalid',
      name: 'Test owner',
      roles: [{ propertyId: hotel.id, role: 'group_admin' }],
    };
    const cashier = {
      ...user,
      roles: [{ propertyId: hotel.id, outletId: outlet.id, role: 'cashier' }],
    };
    const item = await db.menuItem.create({
      data: {
        propertyId: hotel.id,
        sku: randomUUID(),
        baseNameI18n: { en: 'Food item' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const binding = await db.outletMenuItem.create({
      data: { outletId: outlet.id, menuItemId: item.id, priceMinor: 100000 },
    });
    const add = (session: string) =>
      carts.addItem(session, outlet.id, {
        outletMenuItemId: binding.id,
        quantity: 1,
        selectedModifiers: [],
        allergenAcknowledgements: [],
        notes: null,
      });
    await expect(
      admin.create(hotel.id, cashier, 'qa-proof', { revision: 0, settings }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(admin.create(hotel.id, user, '', { revision: 0, settings })).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(
      admin.create(hotel.id, user, 'qa-proof', {
        revision: 0,
        settings: { ...settings, outletIds: [elsewhere.id] },
      }),
    ).rejects.toMatchObject({ status: 400 });
    const automatic = await admin.create(hotel.id, user, 'qa-proof', { revision: 0, settings });
    const mobile: PromotionCampaign = {
      ...settings,
      name: 'Rewards app offer',
      code: 'APP20',
      kind: 'fixed',
      value: 20000,
      maximumMinor: 18000,
      maxUses: 1,
      budgetMinor: 18000,
      channels: ['guest_app'],
      menuItemIds: [item.id],
    };
    const campaign = await admin.create(hotel.id, user, 'qa-proof', {
      revision: 0,
      settings: mobile,
    });
    await expect(
      admin.create(hotel.id, user, 'qa-proof', { revision: 0, settings: mobile }),
    ).rejects.toMatchObject({ status: 409 });

    const qr = await db.guestSession.create({
      data: { outletId: outlet.id, qrToken: 'qa', signedTokenHash: randomUUID() },
    });
    const initial = await add(qr.id);
    expect(initial.promotion?.id).toBe(automatic.id);
    const qrCode = await carts.applyPromoCode(qr.id, outlet.id, 'APP20');
    expect(qrCode.promoCode?.status).toBe('unavailable');

    const handoff = async () => {
      const link = await issueAppOrderLink(db, hotel.id, 'https://guest.example.invalid');
      return new URL(link).pathname.split('/').at(-1)!;
    };
    const token = await handoff();
    expect((await sessions.appOrderOutlets(token)).outlets.map((o) => o.id)).toEqual([outlet.id]);
    await expect(sessions.exchangeAppOrder(token, elsewhere.id)).rejects.toMatchObject({
      status: 404,
    });
    const first = await sessions.exchangeAppOrder(token, outlet.id);
    const second = await sessions.exchangeAppOrder(await handoff(), outlet.id);
    await expect(sessions.exchangeAppOrder(token, outlet.id)).rejects.toMatchObject({
      status: 404,
    });
    await Promise.all([add(first.guestSessionId), add(second.guestSessionId)]);
    const quotes = await Promise.all(
      [first, second].map(({ guestSessionId }) =>
        carts.applyPromoCode(guestSessionId, outlet.id, 'APP20'),
      ),
    );
    expect(quotes.map((quote) => [quote.promoCode?.status, quote.totals.total])).toEqual([
      ['applied', '82000'],
      ['applied', '82000'],
    ]);
    const inputs: PlaceOrderInput[] = quotes.map((quote) => ({
      cartId: quote.cartId,
      expectedTotalMinor: 82000,
      expectedPromotionId: campaign.id,
      paymentMethod: 'manual_pos',
      scheduledFor: null,
      buyer: null,
      notify: null,
      roomCharge: null,
      allergenAcknowledgements: [],
    }));
    const keys = [randomUUID(), randomUUID()];
    const values = [first, second];
    const outcomes = await Promise.allSettled(
      values.map((session, i) => orders.placeOrder(session.guestSessionId, inputs[i]!, keys[i]!)),
    );
    const success = outcomes.findIndex((outcome) => outcome.status === 'fulfilled');
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const order = (
      await orders.placeOrder(values[success]!.guestSessionId, inputs[success]!, keys[success]!)
    ).order;
    expect(order.totalsMinor).toMatchObject({
      itemsSubtotal: '82000',
      ofWhichVat: '5721',
      total: '82000',
    });
    expect(await db.promoRedemption.findUnique({ where: { orderId: order.id } })).toMatchObject({
      codeUsed: true,
      campaignId: campaign.id,
      channel: 'guest_app',
      listSubtotalMinor: 100000,
      discountMinor: 18000,
      netSubtotalMinor: 82000,
    });
    await expect(
      bills.confirm(outlet.id, order.id, cashier, { amountMinor: 100000, reference: 'FULL-PRICE' }),
    ).rejects.toMatchObject({ status: 409 });
    await bills.confirm(outlet.id, order.id, cashier, {
      amountMinor: 82000,
      reference: 'PROMO-POS-APP20',
    });
    expect(
      (await orders.getReceipt(order.id, values[success]!.guestSessionId)).document.promotion,
    ).toBe('18000');
    expect((await admin.report(hotel.id, user)).rows[0]).toMatchObject({
      discounts: '18000',
      net: '82000',
      orders: 1,
    });
    expect(await db.promoCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({
      uses: 1,
      spentMinor: 18000n,
    });

    const staffQuote = await orders.assistedOrder(cashier, {
      outletId: outlet.id,
      destination: { kind: 'pickup' },
      payment: { method: 'manual_pos' },
      items: [
        {
          outletMenuItemId: binding.id,
          quantity: 1,
          unitPriceMinor: 100000,
          selectedModifiers: [],
          notes: null,
        },
      ],
    });
    expect(staffQuote).toMatchObject({ total: '90000', promotion: { id: automatic.id } });
  } finally {
    await db.$disconnect();
  }
});
