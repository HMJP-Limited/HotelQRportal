import { requireCashierDuty } from '../auth/cashier-duty.js';
import { ForbiddenException } from '@nestjs/common';
import { reminders } from '../order/change-tickets.js';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { assertMobileDevice, deviceCookie } from '../auth/mobile-device.js';
import { notifyMobile } from './mobile-push.js';
import { sessionDeadline } from '../auth/staff-timeouts.js';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Logger, Optional, type OnModuleDestroy } from '@nestjs/common';
import type { OnGatewayInit } from '@nestjs/websockets';
import { StaffRevocationService } from './staff-revocation.service.js';
import { WsException } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ConfigService } from '@nestjs/config';
import { verifyGuestSessionToken } from '../session/session-token.js';
import {
  correlatedPayload,
  currentCorrelationId,
  ensureCorrelationId,
  runWithCorrelation,
} from '../telemetry/correlation.js';
import { resolveStaffTenantScope, runWithTenantScope } from '../prisma/tenant-context.js';

/**
 * WebSocket gateway — Socket.io on /realtime (05 §3, 08 §5).
 *
 * Rooms:
 *   guest:{sessionId}      — one guest per order tracker
 *   kitchen:{outletId}     — kitchen staff
 *   runner:{outletId}      — runners
 *   manager:{propertyId}   — F&B managers
 *
 * All state is in Postgres; WS is notification-only.
 * Reconnecting clients re-sync via the API using revision protocol.
 */
@WebSocketGateway({ namespace: '/realtime', cors: false })
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly sessionSigningSecret: string;
  private unwatchRevocations?: () => void;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwt: JwtAuthGuard,
    config: ConfigService,
    @Optional() private readonly revocations?: StaffRevocationService,
  ) {
    this.sessionSigningSecret =
      config.get<string>('session.signingSecret') ??
      'hotelqr-development-session-secret-change-before-production';
  }

  private reminderTimer?: ReturnType<typeof setInterval>;
  afterInit(server: Server) {
    this.server = server;
    this.reminderTimer = setInterval(
      () => void reminders(this.prisma).catch(() => this.logger.warn('Amendment reminder failed')),
      60000,
    );
    this.reminderTimer.unref();
    this.unwatchRevocations = this.revocations?.watch((userId) => {
      const sockets = this.server.local.in(userId ? `staff-auth:user:${userId}` : 'staff-auth:all');
      if (userId) sockets.emit('auth.revoked', { reason: 'Staff access changed. Sign in again.' });
      sockets.disconnectSockets(true);
    });
  }
  onModuleDestroy() {
    clearInterval(this.reminderTimer);
    this.unwatchRevocations?.();
  }

  async handleConnection(client: Socket) {
    return runWithCorrelation(this.socketCorrelation(client), () => this.connect(client));
  }

  private async connect(client: Socket) {
    client.data.correlationId = currentCorrelationId();
    try {
      const bearer = String(
        client.handshake.auth?.token ?? client.handshake.headers.authorization ?? '',
      ).replace(/^Bearer\s+/i, '');

      if (bearer) {
        if (this.revocations && !this.revocations.isReady())
          throw new Error('Staff live access is temporarily unavailable');
        const payload = this.jwt.verifyJwt(bearer);
        if (payload.type !== 'access') throw new Error('Access token required');
        const deadline = payload.fid
          ? await sessionDeadline(this.prisma, payload.sub, payload.fid)
          : null;
        if (payload.fid)
          await assertMobileDevice(
            this.prisma,
            payload.fid,
            this.readCookie(String(client.handshake.headers.cookie ?? ''), deviceCookie),
          );
        await client.join([`staff-auth:user:${payload.sub}`, 'staff-auth:all']);
        client.data.staffTokenExpiry = setTimeout(
          () => {
            client.emit('auth.refresh');
            client.disconnect(true);
          },
          Math.max(
            0,
            Math.min(
              payload.exp * 1000,
              deadline?.idleUntil ?? Infinity,
              deadline?.expiresAt ?? Infinity,
            ) - Date.now(),
          ),
        );
        client.data.staffTokenExpiry.unref?.();
        const user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          include: { roleAssignments: true },
        });
        if (!user || user.status !== 'active') throw new Error('Inactive user');
        if (!Number.isInteger(payload.av) || payload.av !== user.authVersion)
          throw new Error('Staff session was revoked');
        const tenantScope = await resolveStaffTenantScope(this.prisma, user.roleAssignments);
        client.data.tenantPropertyIds = [...tenantScope.propertyIds];
        await runWithTenantScope(tenantScope.propertyIds, async () => {
          const actor = {
            id: user.id,
            email: user.email,
            name: user.name,
            propertyId: user.propertyId,
            roles: user.roleAssignments.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
          };
          // Keep the personal room for approval signals, even while off duty.
          try {
            const expiry = await requireCashierDuty(this.prisma, actor, '/realtime');
            if (expiry) {
              client.data.shiftTimer = setTimeout(
                () => {
                  client.data.auth.roles = [];
                  client.data.auth.rooms = [];
                  for (const room of client.rooms)
                    if (!room.startsWith('staff-auth:') && room !== client.id)
                      void client.leave(room);
                },
                Math.max(0, expiry - Date.now()),
              );
              client.data.shiftTimer.unref?.();
            }
          } catch (e) {
            if (!(e instanceof ForbiddenException)) throw e;
            actor.roles = [];
          }
          client.data.auth = {
            kind: 'staff',
            userId: user.id,
            roles: actor.roles,
            rooms: [] as string[],
          };
          const authorizedRooms = new Set<string>();
          const operationalRoles = actor.roles.some(
            (a) => a.role === 'director' || a.role === 'front_desk',
          )
            ? []
            : actor.roles;
          for (const assignment of operationalRoles) {
            // A refresh hint only. The inbox checks current assignments on every request.
            if (
              ASSISTED_ORDER_ROLES.some((role) => role === assignment.role) ||
              (assignment.role === 'group_admin' && !assignment.outletId)
            ) {
              authorizedRooms.add(
                assignment.outletId
                  ? 'arrival-outlet:' + assignment.outletId
                  : 'arrival-property:' + assignment.propertyId,
              );
            }
            if (
              !assignment.outletId &&
              ['manager', 'property_admin', 'group_admin'].includes(assignment.role)
            ) {
              authorizedRooms.add(`manager:${assignment.propertyId}`);
            }
            if (assignment.outletId && assignment.role === 'kitchen') {
              authorizedRooms.add(`kitchen:${assignment.outletId}`);
            }
            if (assignment.outletId && assignment.role === 'runner') {
              authorizedRooms.add(`runner:${assignment.outletId}`);
            }
            if (['manager', 'property_admin'].includes(assignment.role)) {
              const outlets = assignment.outletId
                ? [{ id: assignment.outletId }]
                : await this.prisma.outlet.findMany({
                    where: { propertyId: assignment.propertyId },
                    select: { id: true },
                  });
              for (const outlet of outlets) {
                authorizedRooms.add(`kitchen:${outlet.id}`);
                authorizedRooms.add(`runner:${outlet.id}`);
              }
            }
          }
          if (operationalRoles.some(({ role, outletId }) => role === 'group_admin' && !outletId)) {
            const properties = [...tenantScope.propertyIds];
            for (const propertyId of properties) authorizedRooms.add(`manager:${propertyId}`);
            const outlets = await this.prisma.outlet.findMany({
              where: { propertyId: { in: properties } },
              select: { id: true },
            });
            for (const outlet of outlets) {
              authorizedRooms.add(`kitchen:${outlet.id}`);
              authorizedRooms.add(`runner:${outlet.id}`);
            }
          }
          if (!client.connected) return;
          client.data.auth.rooms = [...authorizedRooms];
          await client.join([...authorizedRooms]);
          if (payload.fid) await client.join('staff-auth:family:' + payload.fid);
        });
      } else {
        const cookieSession = this.readCookie(String(client.handshake.headers.cookie ?? ''), 'sid');
        const sessionToken = String(
          client.handshake.auth?.guestSessionToken ?? cookieSession ?? '',
        );
        const sessionId = verifyGuestSessionToken(sessionToken, this.sessionSigningSecret);
        const session = sessionId
          ? await this.prisma.guestSession.findUnique({
              where: { id: sessionId },
              include: { outlet: { select: { propertyId: true } } },
            })
          : null;
        if (!session) throw new Error('Guest session required');

        client.data.auth = {
          kind: 'guest',
          sessionId: session.id,
          outletId: session.outletId,
          propertyId: session.outlet.propertyId,
        };
        client.data.tenantPropertyIds = [session.outlet.propertyId];
        await client.join(`guest:${session.id}`);
        await client.join(`guest-outlet:${session.outletId}`);
      }

      if (!client.connected) return;
      this.logger.log({
        event: 'realtime.connected',
        socketId: client.id,
        correlationId: currentCorrelationId(),
      });
    } catch (error) {
      this.logger.warn({
        event: 'realtime.rejected',
        socketId: client.id,
        reason: (error as Error).message,
        correlationId: currentCorrelationId(),
      });
      if (client.data.staffTokenExpiry) clearTimeout(client.data.staffTokenExpiry);
      if ((error as Error).message === 'Token expired') client.emit('auth.refresh');
      else if (['Staff session was revoked', 'Inactive user'].includes((error as Error).message))
        client.emit('auth.revoked', { reason: 'Staff access changed. Sign in again.' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    if (client.data.shiftTimer) clearTimeout(client.data.shiftTimer);
    if (client.data.staffTokenExpiry) clearTimeout(client.data.staffTokenExpiry);
    return runWithCorrelation(this.socketCorrelation(client), () =>
      this.logger.log({
        event: 'realtime.disconnected',
        socketId: client.id,
        correlationId: currentCorrelationId(),
      }),
    );
  }

  /** Client joins a room based on their role/session. */
  @SubscribeMessage('join')
  handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data: { room: string }) {
    return runWithCorrelation(this.socketCorrelation(client), () => {
      if (data.room && this.canJoinRoom(client, data.room)) {
        void client.join(data.room);
        this.logger.log({
          event: 'realtime.room_joined',
          socketId: client.id,
          room: data.room,
          correlationId: currentCorrelationId(),
        });
        return {
          event: 'joined',
          data: correlatedPayload({ room: data.room }),
        };
      }
      throw new WsException('Not authorized for realtime room');
    });
  }

  /** Client leaves a room. */
  @SubscribeMessage('leave')
  handleLeave(@ConnectedSocket() client: Socket, @MessageBody() data: { room: string }) {
    return runWithCorrelation(this.socketCorrelation(client), () => {
      if (data.room) {
        if (data.room.startsWith('staff-auth:'))
          throw new WsException('Staff session rooms cannot be left');
        void client.leave(data.room);
        return { event: 'left', data: correlatedPayload({ room: data.room }) };
      }
      return undefined;
    });
  }

  /**
   * Reconnect protocol (08 §6): client sends their last known revision,
   * server would replay events since that revision.
   */
  @SubscribeMessage('order.subscribe')
  async handleOrderSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { orderId: string; sinceRevision: number },
  ) {
    return runWithCorrelation(this.socketCorrelation(client), () =>
      runWithTenantScope(this.socketTenantProperties(client), () =>
        this.subscribeToOrder(client, data),
      ),
    );
  }

  private async subscribeToOrder(client: Socket, data: { orderId: string; sinceRevision: number }) {
    const auth = client.data.auth;
    if (auth?.kind === 'staff' && auth.roles.some((r: { role: string }) => r.role === 'director'))
      throw new WsException('Order subscription not authorized');
    const sinceRevision =
      Number.isInteger(data.sinceRevision) && data.sinceRevision >= 0 ? data.sinceRevision : 0;
    const order = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      select: {
        guestSessionId: true,
        propertyId: true,
        outletId: true,
        status: true,
        revision: true,
        deliveryEtaSeconds: true,
      },
    });
    const allowed =
      order &&
      (auth?.kind === 'guest'
        ? order.guestSessionId === auth.sessionId
        : auth?.kind === 'staff' &&
          auth.roles.some(
            (assignment: { role: string; propertyId: string; outletId: string | null }) =>
              assignment.role !== 'accountant' &&
              assignment.propertyId === order.propertyId &&
              (!assignment.outletId || assignment.outletId === order.outletId),
          ));
    if (!allowed) throw new WsException('Order subscription not authorized');

    await client.join(`order:${data.orderId}`);
    const events = await this.prisma.orderEvent.findMany({
      where: { orderId: data.orderId, revision: { gt: sinceRevision } },
      orderBy: { revision: 'asc' },
      select: { fromStatus: true, toStatus: true, note: true, revision: true, createdAt: true },
    });
    return {
      event: 'order.subscribed',
      data: correlatedPayload({
        orderId: data.orderId,
        status: order.status,
        revision: order.revision,
        etaSeconds: order.deliveryEtaSeconds ?? 0,
        events: events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
      }),
    };
  }

  @SubscribeMessage('kds.heartbeat')
  handleKdsHeartbeat(@ConnectedSocket() client: Socket, @MessageBody() data: unknown) {
    return runWithCorrelation(this.socketCorrelation(client), () => {
      if (client.data.auth?.kind !== 'staff') throw new WsException('Staff access required');
      return {
        event: 'kds.heartbeat',
        data: correlatedPayload({ received: data, at: new Date().toISOString() }),
      };
    });
  }

  private socketCorrelation(client: Socket) {
    return (
      client.data.correlationId ??
      client.handshake.auth?.correlationId ??
      client.handshake.headers['x-correlation-id']
    );
  }

  private socketTenantProperties(client: Socket): string[] {
    return Array.isArray(client.data.tenantPropertyIds)
      ? client.data.tenantPropertyIds.map(String)
      : [];
  }

  private canJoinRoom(client: Socket, room: string): boolean {
    const auth = client.data.auth;
    if (auth?.kind === 'guest') return room === `guest:${auth.sessionId}`;
    if (auth?.kind !== 'staff') return false;
    return Array.isArray(auth.rooms) && auth.rooms.includes(room);
  }

  private readCookie(header: string, name: string): string | undefined {
    for (const part of header.split(';')) {
      const [key, ...valueParts] = part.trim().split('=');
      if (key === name) return decodeURIComponent(valueParts.join('='));
    }
    return undefined;
  }

  // ─── Emitter methods (called by services) ───

  /** Emit order status change to guest + manager rooms. */
  emitOrderStatus(
    sessionId: string,
    propertyId: string,
    outletId: string,
    payload: {
      orderId: string;
      status: string;
      revision: number;
      etaSeconds?: number;
    },
  ) {
    const eventPayload = correlatedPayload(payload);
    this.server.to(`guest:${sessionId}`).emit('order.status', eventPayload);
    this.server.to(`manager:${propertyId}`).emit('order.status', eventPayload);
    this.server.to(`order:${payload.orderId}`).emit('order.status', eventPayload);
  }

  disconnectMobile(id: string) {
    const sockets = this.server.in('staff-auth:family:' + id);
    sockets.emit('auth.revoked', { reason: 'Mobile session ended.' });
    sockets.disconnectSockets(true);
  }
  /** Emit new order to kitchen. */
  emitNewOrderToKitchen(outletId: string, payload: unknown) {
    void notifyMobile(this.prisma, outletId, 'placed', (payload as { id?: string })?.id).catch(() =>
      this.logger.warn('Mobile order alert unavailable'),
    );
    this.server.to(`kitchen:${outletId}`).emit('order.new', correlatedPayload(payload));
  }

  /** Atomically publish a placed ticket once, including across webhook retries/instances. */
  async publishPlacedOrder(orderId: string): Promise<boolean> {
    const claimed = await this.prisma.order.updateMany({
      where: { id: orderId, status: 'placed', isSynthetic: false, kdsNotifiedAt: null },
      data: { kdsNotifiedAt: new Date() },
    });
    if (claimed.count !== 1) return false;
    const { guestSession, ...order } = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: true, guestSession: { select: { qrToken: true } } },
    });
    if (['manual_pos', 'manual_transfer'].includes(order.paymentMethod)) {
      void notifyMobile(this.prisma, order.outletId, 'payment').catch(() =>
        this.logger.warn('Mobile payment alert unavailable'),
      );
    }
    if (!order.createdByStaff && guestSession && guestSession.qrToken !== 'staff-assisted')
      this.server
        .to(['arrival-outlet:' + order.outletId, 'arrival-property:' + order.propertyId])
        .emit('orders.incoming');
    this.emitNewOrderToKitchen(order.outletId, {
      ...order,
      placedAt: order.placedAt.toISOString(),
      kdsNotifiedAt: order.kdsNotifiedAt?.toISOString() ?? null,
    });
    return true;
  }

  /** Emit ticket ready to runners. */
  emitTicketReady(outletId: string, payload: unknown) {
    void notifyMobile(this.prisma, outletId, 'ready').catch(() =>
      this.logger.warn('Mobile collection alert unavailable'),
    );
    this.server.to(`runner:${outletId}`).emit('ticket.ready', correlatedPayload(payload));
  }

  /** Emit 86 toggle to all guest menus. */
  emitMenu86(outletId: string, payload: { outletMenuItemId: string; is86d: boolean }) {
    const correlationId = ensureCorrelationId();
    this.server
      .to(`kitchen:${outletId}`)
      .emit('menu.86', correlatedPayload(payload, correlationId));
    this.server.to(`guest-outlet:${outletId}`).emit(
      'menu.86',
      correlatedPayload(
        {
          outletId,
          outletMenuItemIds: [payload.outletMenuItemId],
        },
        correlationId,
      ),
    );
  }

  /** Emit outlet pause to all guests. */
  emitOutletPaused(outletId: string, paused: boolean, reason?: string) {
    this.server
      .to(`guest-outlet:${outletId}`)
      .emit('outlet.paused', correlatedPayload({ outletId, paused, reason }));
  }

  /** Emit runner at door to guest. */
  emitRunnerAtDoor(sessionId: string, payload: { orderId: string }) {
    this.server.to(`guest:${sessionId}`).emit('runner.at_door', correlatedPayload(payload));
  }

  /** Emit ETA update. */
  emitEtaUpdate(sessionId: string, payload: { orderId: string; etaSeconds: number }) {
    this.server.to(`guest:${sessionId}`).emit('order.eta', correlatedPayload(payload));
  }

  // Invalidate authorised dashboards only. All financial details are fetched over scoped HTTP.
  shiftChanged(property: string, users: string[]) {
    if (users.length)
      this.server
        .to(users.map((id) => 'staff-auth:user:' + id))
        .emit('shift.changed', { property });
  }

  collectionsChanged(property: string, outlet?: string) {
    const rooms = ['manager:' + property];
    if (outlet) rooms.push('arrival-outlet:' + outlet, 'arrival-property:' + property);
    this.server.to(rooms).emit('collections.changed');
  }

  emitOrderUpdated(outletId: string, payload: unknown) {
    if ((payload as { amendment?: boolean })?.amendment) {
      void notifyMobile(
        this.prisma,
        outletId,
        'amended',
        (payload as { orderId?: string })?.orderId,
      ).catch(() => this.logger.warn('Amendment alert unavailable'));
      this.server.to('runner:' + outletId).emit('order.updated', correlatedPayload(payload));
    }
    this.server.to(`kitchen:${outletId}`).emit('order.updated', correlatedPayload(payload));
  }

  emitOrderCancelled(outletId: string, payload: unknown) {
    void notifyMobile(
      this.prisma,
      outletId,
      'cancelled',
      (payload as { orderId?: string })?.orderId,
    ).catch(() => this.logger.warn('Cancellation alert unavailable'));
    const eventPayload = correlatedPayload(payload);
    this.server.to(`kitchen:${outletId}`).emit('order.cancelled', eventPayload);
    this.server.to(`runner:${outletId}`).emit('ticket.revoked', eventPayload);
  }

  emitTicketClaimed(outletId: string, payload: { orderId: string; runnerId: string }) {
    this.server.to(`runner:${outletId}`).emit('ticket.claimed', correlatedPayload(payload));
  }

  emitAllergyMessage(outletId: string, guestSessionId: string | null, payload: unknown) {
    const eventPayload = correlatedPayload(payload);
    this.server.to(`kitchen:${outletId}`).emit('allergy.message', eventPayload);
    if (guestSessionId)
      this.server.to(`guest:${guestSessionId}`).emit('allergy.message', eventPayload);
  }
}
