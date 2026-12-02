import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { AllergyMessageInput } from '@hotelqr/contracts';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

const CHAT_STATUSES = ['placed', 'accepted', 'preparing', 'ready'];

@Injectable()
export class AllergyChatService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly realtime: RealtimeGateway,
  ) {}

  async listForGuest(orderId: string, guestSessionId: string) {
    await this.requireGuestOrder(orderId, guestSessionId);
    return this.list(orderId);
  }

  async sendForGuest(orderId: string, guestSessionId: string, input: AllergyMessageInput) {
    const order = await this.requireGuestOrder(orderId, guestSessionId);
    return this.create(order, 'guest', guestSessionId, 'Guest', input.body);
  }

  async listForStaff(orderId: string) {
    await this.requireOrder(orderId);
    return this.list(orderId);
  }

  async sendForStaff(
    orderId: string,
    staffId: string,
    staffName: string,
    input: AllergyMessageInput,
  ) {
    const order = await this.requireOrder(orderId);
    return this.create(order, 'kitchen', staffId, staffName, input.body);
  }

  private async list(orderId: string) {
    const messages = await this.prisma.allergyMessage.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    return messages.map((message) => this.response(message));
  }

  private async create(
    order: { id: string; status: string; outletId: string; guestSessionId: string | null },
    senderType: 'guest' | 'kitchen',
    senderId: string,
    senderName: string,
    body: string,
  ) {
    if (!CHAT_STATUSES.includes(order.status)) {
      throw new ConflictException({
        error: {
          code: 'ALLERGY_CHAT_CLOSED',
          message: 'Allergy clarification is closed for the current order state',
        },
      });
    }
    const message = await this.prisma.allergyMessage.create({
      data: { orderId: order.id, senderType, senderId, senderName, body },
    });
    const response = this.response(message);
    this.realtime.emitAllergyMessage(order.outletId, order.guestSessionId, response);
    return response;
  }

  private async requireGuestOrder(orderId: string, guestSessionId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, guestSessionId },
      include: { property: { select: { allergensEnabled: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.property?.allergensEnabled === false)
      throw new ConflictException({
        error: { code: 'ALLERGENS_DISABLED', message: 'The hotel allergen feature is disabled' },
      });
    return order;
  }

  private async requireOrder(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { property: { select: { allergensEnabled: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.property?.allergensEnabled === false)
      throw new ConflictException({
        error: { code: 'ALLERGENS_DISABLED', message: 'The hotel allergen feature is disabled' },
      });
    return order;
  }

  private response(message: {
    id: string;
    orderId: string;
    senderType: string;
    senderName: string;
    body: string;
    createdAt: Date;
  }) {
    return {
      id: message.id,
      orderId: message.orderId,
      senderType: message.senderType,
      senderName: message.senderName,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
