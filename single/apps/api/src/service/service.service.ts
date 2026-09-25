import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { CreateServiceRequest, ServiceRequestType } from '@hotelqr/contracts';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { correlatedPayload } from '../telemetry/correlation.js';

@Injectable()
export class ServiceCallService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly gateway: RealtimeGateway,
  ) {}

  async create(sessionId: string, input: CreateServiceRequest | ServiceRequestType) {
    const requestInput: CreateServiceRequest =
      typeof input === 'string'
        ? { type: input, details: null, quantity: null, requestedFor: null }
        : input;
    const { type } = requestInput;
    if (requestInput.requestedFor) {
      const requestedFor = new Date(requestInput.requestedFor);
      if (
        requestedFor.getTime() < Date.now() + 15 * 60_000 ||
        requestedFor.getTime() > Date.now() + 90 * 86_400_000
      ) {
        throw new ConflictException({
          error: {
            code: 'INVALID_SERVICE_TIME',
            message: 'Preferred time must be 15 minutes to 90 days from now',
          },
        });
      }
    }
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { outlet: true, room: true, table: true },
    });
    if (!session) throw new NotFoundException('Session not found');

    const existing = await this.prisma.serviceRequest.findFirst({
      where: { guestSessionId: sessionId, type, status: { in: ['open', 'claimed'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) return this.response(existing);

    const locationLabel = session.room
      ? `Room ${session.room.number}`
      : session.table
        ? `Table ${session.table.label}`
        : 'Outlet pickup';
    try {
      const request = await this.prisma.serviceRequest.create({
        data: {
          propertyId: session.outlet.propertyId,
          outletId: session.outletId,
          guestSessionId: session.id,
          roomId: session.roomId,
          tableId: session.tableId,
          type,
          locationLabel,
          details: requestInput.details,
          quantity: requestInput.quantity,
          requestedFor: requestInput.requestedFor ? new Date(requestInput.requestedFor) : null,
          assignedSection: session.room?.section ?? session.table?.section ?? null,
        },
      });
      const response = this.response(request);
      this.emit('service.request', request, response);
      return response;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.prisma.serviceRequest.findFirst({
        where: { guestSessionId: sessionId, type, status: { in: ['open', 'claimed'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (!raced) throw error;
      return this.response(raced);
    }
  }

  async list(outletId: string, status?: string) {
    const statuses = status ? [status] : ['open', 'claimed'];
    if (statuses.some((value) => !['open', 'claimed', 'completed'].includes(value))) {
      throw new ConflictException('Unsupported service request status');
    }
    const requests = await this.prisma.serviceRequest.findMany({
      where: { outletId, status: { in: statuses } },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return requests.map((request) => this.response(request));
  }

  async claim(id: string, staffId: string) {
    const result = await this.prisma.serviceRequest.updateMany({
      where: { id, status: 'open' },
      data: { status: 'claimed', assignedStaffId: staffId, claimedAt: new Date() },
    });
    if (result.count !== 1) {
      const request = await this.prisma.serviceRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('Service request not found');
      throw new ConflictException('Service request has already been claimed');
    }
    return this.updated(id, 'service.claimed');
  }

  async complete(id: string, staffId: string) {
    const result = await this.prisma.serviceRequest.updateMany({
      where: { id, status: 'claimed', assignedStaffId: staffId },
      data: { status: 'completed', completedAt: new Date() },
    });
    if (result.count !== 1) {
      const request = await this.prisma.serviceRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('Service request not found');
      throw new ConflictException('Only the assigned staff member can complete this request');
    }
    return this.updated(id, 'service.completed');
  }

  private async updated(id: string, event: string) {
    const request = await this.prisma.serviceRequest.findUniqueOrThrow({ where: { id } });
    const response = this.response(request);
    this.emit(event, request, response);
    return response;
  }

  private emit(
    event: string,
    request: { propertyId: string; outletId: string },
    response: ReturnType<ServiceCallService['response']>,
  ) {
    const payload = correlatedPayload(response);
    this.gateway.server.to(`manager:${request.propertyId}`).emit(event, payload);
    this.gateway.server.to(`runner:${request.outletId}`).emit(event, payload);
  }

  private response(request: {
    id: string;
    outletId: string;
    type: string;
    status: string;
    locationLabel: string;
    assignedSection: string | null;
    assignedStaffId: string | null;
    details: string | null;
    quantity: number | null;
    requestedFor: Date | null;
    createdAt: Date;
  }) {
    return {
      id: request.id,
      outletId: request.outletId,
      type: request.type,
      status: request.status,
      locationLabel: request.locationLabel,
      assignedSection: request.assignedSection,
      assignedStaffId: request.assignedStaffId,
      details: request.details,
      quantity: request.quantity,
      requestedFor: request.requestedFor?.toISOString() ?? null,
      createdAt: request.createdAt.toISOString(),
    };
  }
}
