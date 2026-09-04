import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { AllergyChatService } from './allergy-chat.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const emitAllergyMessage = vi.fn();
const chat = new AllergyChatService(prisma, { emitAllergyMessage } as unknown as RealtimeGateway);
let propertyId = '';
let outletId = '';
let sessionId = '';
let orderId = '';

describe('v2 order allergy clarification', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Chat Hotel ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Chat outlet' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        qrToken: `chat-${marker}`,
        signedTokenHash: `chat-${marker}`,
      },
    });
    sessionId = session.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        guestSessionId: sessionId,
        number: `CHAT-${marker}`,
        status: 'preparing',
        subtotalMinor: 10_000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10_000,
        paymentMethod: 'cash_on_delivery',
      },
    });
    orderId = order.id;
  });

  it('keeps an ordered message history and notifies both authenticated realtime rooms', async () => {
    const guestMessage = await chat.sendForGuest(orderId, sessionId, {
      body: 'Does the replacement sauce contain groundnuts?',
    });
    expect(guestMessage).toMatchObject({ senderType: 'guest', senderName: 'Guest' });
    expect(guestMessage).not.toHaveProperty('senderId');
    const kitchenMessage = await chat.sendForStaff(orderId, randomUUID(), 'Chef Ada', {
      body: 'No. It is groundnut-free, and we changed gloves.',
    });
    await expect(chat.listForGuest(orderId, sessionId)).resolves.toEqual([
      guestMessage,
      kitchenMessage,
    ]);
    expect(emitAllergyMessage).toHaveBeenNthCalledWith(1, outletId, sessionId, guestMessage);
    expect(emitAllergyMessage).toHaveBeenNthCalledWith(2, outletId, sessionId, kitchenMessage);
    await expect(chat.listForGuest(orderId, randomUUID())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('closes new messages once food has left the clarification workflow', async () => {
    await prisma.order.update({ where: { id: orderId }, data: { status: 'delivered' } });
    await expect(
      chat.sendForGuest(orderId, sessionId, { body: 'Late message' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(chat.listForGuest(orderId, sessionId)).resolves.toHaveLength(2);
  });

  afterAll(async () => {
    if (orderId) await prisma.order.deleteMany({ where: { id: orderId } });
    if (sessionId) await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    if (outletId) await prisma.outlet.deleteMany({ where: { id: outletId } });
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
