import sharp from 'sharp';
import { ServiceRequestTypeSchema } from '@hotelqr/contracts';
import { canSellProduct, availableStock, loadSupply } from '../catalog/catalog-inventory.js';
import { parseItemDayparts, resolveOutletDaypart } from '../menu/daypart.js';
import { effectivePriceMinor } from '../menu/promotion.js';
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

  async catalogue(propertyId: string, outletId: string) {
    const outlet = await this.prisma.outlet.findFirstOrThrow({
      where: { id: outletId, propertyId },
      include: { property: true },
    });
    const types = ['towels', 'concierge', 'spa'] as const;
    const services = await this.prisma.menuItem.findMany({
      where: {
        propertyId,
        OR: types.map((type) => ({ sourceData: { path: ['hotelService'], equals: type } })),
      },
      include: {
        stockBalances: true,
        outletMenuItems: {
          where: { outletId },
          include: {
            promotions: true,
            availability86s: {
              where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            },
          },
        },
      },
    });
    await loadSupply(
      this.prisma,
      propertyId,
      outletId,
      services.flatMap((s) => s.outletMenuItems),
    );
    const daypart = resolveOutletDaypart(outlet, outlet.property.timeZone);
    return ServiceRequestTypeSchema.options.map((type) => {
      const item = services.find(
        (i) => (i.sourceData as { hotelService: string }).hotelService === type,
      );
      const binding = item?.outletMenuItems[0];
      const windows = parseItemDayparts(binding?.availabilityWindows);
      const priceMinor = binding ? effectivePriceMinor(binding, outlet.property.timeZone) : 0;
      const available =
        !item ||
        Boolean(
          binding &&
          binding.isAvailable &&
          canSellProduct(item, outletId) &&
          !binding.availability86s.length &&
          (availableStock(item, binding) ?? 1) > 0 &&
          (windows.includes('all_day') || windows.includes(daypart)) &&
          (!priceMinor || outlet.isAcceptingOrders),
        );
      return {
        type,
        priceMinor,
        currency: binding?.currency ?? outlet.property.baseCurrency,
        available,
        outletMenuItemId: binding?.id ?? null,
      };
    });
  }

  async create(sessionId: string, input: CreateServiceRequest | ServiceRequestType) {
    const requestInput: CreateServiceRequest =
      typeof input === 'string'
        ? { type: input, details: null, quantity: null, requestedFor: null }
        : input;
    const { type } = requestInput;
    this.validateTime(requestInput);
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { outlet: true, room: true, table: true },
    });
    if (!session) throw new NotFoundException('Session not found');

    if (type === 'towels' || type === 'concierge' || type === 'spa') {
      const offers = await this.catalogue(session.outlet.propertyId, session.outletId);
      const offer = offers.find((row) => row.type === type)!;
      if (!offer.available)
        throw new ConflictException('This service is unavailable at this outlet.');
      if (offer.priceMinor > 0)
        throw new ConflictException('Add this paid service to your order and check out.');
    }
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

  validateTime(requestInput: CreateServiceRequest) {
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
  }

  async summary(outletId: string) {
    return this.prisma.$queryRaw<
      Array<{ department: string; total: number; completed: number; minutes: number | null }>
    >`
   SELECT initcap(coalesce(routed,"serviceTeam")) department,
     count(*)::int total, (count(*) filter(where status='completed'))::int completed,
     round(avg(extract(epoch FROM "completedAt"-"createdAt"))/60)::int minutes
     FROM service_requests WHERE "outletId"=${outletId} AND "createdAt">=now()-interval '24 hours'
     AND status IN ('open','claimed','completed') GROUP BY 1 ORDER BY 1`;
  }
  async acknowledge(session: string, id: string) {
    const n = await this.prisma
      .$executeRaw`update service_requests set "receivedAt"=coalesce("receivedAt",now()) where id=${id} and "guestSessionId"=${session} and status='completed'`;
    if (!n) throw new NotFoundException('Completed request unavailable');
    return { received: true };
  }
  async tracking(session: string) {
    return this.prisma
      .$queryRaw`select id,type,status,"createdAt","requestedFor","completedAt",quantity,"receivedAt" from service_requests where "guestSessionId"=${session} and status in ('open','claimed','completed','cancelled','scheduled') order by "createdAt" desc limit 40`;
  }
  async list(outletId: string, status?: string) {
    const statuses = status ? [status] : ['open', 'claimed'];
    if (statuses.some((value) => !['open', 'claimed', 'completed'].includes(value))) {
      throw new ConflictException('Unsupported service request status');
    }
    await this.prisma.$executeRaw`UPDATE service_requests r SET status='open',"updatedAt"=now()
      FROM order_items i JOIN active_orders o ON i."orderId"=o.id
      WHERE r."paidItemId"=i.id AND r."outletId"=${outletId} AND r.status='scheduled'
      AND o.status IN ('placed','accepted','preparing','ready','out_for_delivery','delivered','collected') AND o."releaseAt"<=now()`;
    const requests = await this.prisma.serviceRequest.findMany({
      where: { outletId, status: { in: statuses } },
      orderBy: { createdAt: status === 'completed' ? 'desc' : 'asc' },
      take: 5000,
    });
    return requests.map((request) => this.response(request));
  }

  async claim(id: string, staffId: string, teams?: string[]) {
    if (teams && !teams.length) throw new ConflictException('Refresh your service queue');
    const count = await this.prisma
      .$executeRaw`update service_requests set status='claimed',"assignedStaffId"=${staffId},"claimedAt"=now(),"updatedAt"=now() where id=${id} and status='open' ${teams ? Prisma.sql`and coalesce(routed,"serviceTeam") in (${Prisma.join(teams)})` : Prisma.empty}`;
    if (count !== 1) {
      const request = await this.prisma.serviceRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('Service request not found');
      throw new ConflictException('Service request has already been claimed');
    }
    return this.updated(id, 'service.claimed');
  }

  async complete(id: string, staffId: string, note?: string, photo?: string) {
    const jpeg = photo
      ? await sharp(Buffer.from(photo, 'base64'), { limitInputPixels: 26000000 })
          .rotate()
          .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 75 })
          .toBuffer()
          .catch(() => {
            throw new ConflictException('Invalid service photo');
          })
      : undefined;

    const result = await this.prisma.$transaction(async (tx) => {
      const [task] = await tx.$queryRaw<
        { approval: boolean; team: string; oid: string }[]
      >`select t.approval,coalesce(r.routed,r."serviceTeam") team,r."outletId" oid from service_requests r left join service_teams t on t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam") where r.id=${id} and r.status='claimed' and r."assignedStaffId"=${staffId} and r."reviewAt" is null for update of r`;
      if (!task) return { count: 0 };
      if (jpeg)
        await tx.$executeRaw`insert into service_photos(request,jpeg) values(${id},${jpeg}) on conflict(request) do update set jpeg=excluded.jpeg,created=now()`;
      if (task.approval) {
        await tx.$executeRaw`update service_requests set "reviewAt"=now(),"completionNote"=${note ?? null},"updatedAt"=now() where id=${id}`;
        await tx.$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${task.oid},${id},${task.team},${staffId},'review')`;
        await tx.$executeRaw`insert into service_alerts(request,kind) values(${id},'overdue')`;
        return { count: 1, pending: true };
      }
      const done = await tx.serviceRequest.updateMany({
        where: { id, status: 'claimed', assignedStaffId: staffId },
        data: { status: 'completed', completedAt: new Date() },
      });
      if (done.count && note)
        await tx.$executeRaw`update service_requests set "completionNote"=${note} where id=${id}`;
      return done;
    });
    if (result.count !== 1) {
      const request = await this.prisma.serviceRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('Service request not found');
      throw new ConflictException('Only the assigned staff member can complete this request');
    }
    if ('pending' in result) return { pending: true };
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
    // Broadcast an invalidation only. Team-scoped reads return the actual request.
    const payload = correlatedPayload({ outletId: response.outletId });
    this.gateway.server.to(`manager:${request.propertyId}`).emit(event, payload);
    this.gateway.server.to(`runner:${request.outletId}`).emit(event, payload);
  }

  response(request: {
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
