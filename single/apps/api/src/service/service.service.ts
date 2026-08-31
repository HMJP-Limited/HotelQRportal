import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

@Injectable()
export class ServiceCallService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly gateway: RealtimeGateway,
  ) {}

  async callWaiter(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { outlet: true, room: true, table: true },
    });

    if (!session) throw new NotFoundException('Session not found');

    const location = session.roomId
      ? `Room ${session.room?.number}`
      : `Table ${session.table?.label}`;

    // Broadcast to manager/runner room
    this.gateway.server.to(`manager:${session.outlet?.propertyId}`).emit('service.call', {
      outletId: session.outletId,
      location,
      type: 'waiter',
      timestamp: new Date(),
    });

    return { success: true };
  }

  async requestBill(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { outlet: true, room: true, table: true },
    });

    if (!session) throw new NotFoundException('Session not found');

    const location = session.roomId
      ? `Room ${session.room?.number}`
      : `Table ${session.table?.label}`;

    this.gateway.server.to(`manager:${session.outlet?.propertyId}`).emit('service.call', {
      outletId: session.outletId,
      location,
      type: 'bill',
      timestamp: new Date(),
    });

    return { success: true };
  }
}
