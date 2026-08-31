import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaClient } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ConfigService } from '@nestjs/config';
import { verifyGuestSessionToken } from '../session/session-token.js';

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
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly sessionSigningSecret: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwt: JwtAuthGuard,
    config: ConfigService,
  ) {
    this.sessionSigningSecret =
      config.get<string>('session.signingSecret') ??
      'hotelqr-development-session-secret-change-before-production';
  }

  async handleConnection(client: Socket) {
    try {
      const bearer = String(
        client.handshake.auth?.token ?? client.handshake.headers.authorization ?? '',
      ).replace(/^Bearer\s+/i, '');

      if (bearer) {
        const payload = this.jwt.verifyJwt(bearer);
        if (payload.type !== 'access') throw new Error('Access token required');
        const user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          include: { roleAssignments: true },
        });
        if (!user || user.status !== 'active') throw new Error('Inactive user');

        client.data.auth = {
          kind: 'staff',
          userId: user.id,
          roles: user.roleAssignments,
        };
        for (const assignment of user.roleAssignments) {
          if (['manager', 'property_admin', 'group_admin'].includes(assignment.role)) {
            await client.join(`manager:${assignment.propertyId}`);
          }
          if (assignment.outletId && assignment.role === 'kitchen') {
            await client.join(`kitchen:${assignment.outletId}`);
          }
          if (assignment.outletId && assignment.role === 'runner') {
            await client.join(`runner:${assignment.outletId}`);
          }
        }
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
        await client.join(`guest:${session.id}`);
        await client.join(`guest-outlet:${session.outletId}`);
      }

      this.logger.log(`Authenticated socket connected: ${client.id}`);
    } catch (error) {
      this.logger.warn(`Rejected socket ${client.id}: ${(error as Error).message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  /** Client joins a room based on their role/session. */
  @SubscribeMessage('join')
  handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data: { room: string }) {
    if (data.room && this.canJoinRoom(client, data.room)) {
      void client.join(data.room);
      this.logger.log(`Client ${client.id} joined room ${data.room}`);
      return { event: 'joined', data: { room: data.room } };
    }
    throw new WsException('Not authorized for realtime room');
  }

  /** Client leaves a room. */
  @SubscribeMessage('leave')
  handleLeave(@ConnectedSocket() client: Socket, @MessageBody() data: { room: string }) {
    if (data.room) {
      void client.leave(data.room);
      return { event: 'left', data: { room: data.room } };
    }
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
    const order = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      select: { guestSessionId: true, propertyId: true, outletId: true },
    });
    const auth = client.data.auth;
    const allowed =
      order &&
      (auth?.kind === 'guest'
        ? order.guestSessionId === auth.sessionId
        : auth?.kind === 'staff' &&
          auth.roles.some(
            (assignment: { propertyId: string; outletId: string | null }) =>
              assignment.propertyId === order.propertyId &&
              (!assignment.outletId || assignment.outletId === order.outletId),
          ));
    if (!allowed) throw new WsException('Order subscription not authorized');

    await client.join(`order:${data.orderId}`);
    return { event: 'order.subscribed', data: { orderId: data.orderId } };
  }

  private canJoinRoom(client: Socket, room: string): boolean {
    const auth = client.data.auth;
    if (auth?.kind === 'guest') return room === `guest:${auth.sessionId}`;
    if (auth?.kind !== 'staff') return false;

    return auth.roles.some(
      (assignment: { role: string; propertyId: string; outletId: string | null }) => {
        if (room === `manager:${assignment.propertyId}`) {
          return ['manager', 'property_admin', 'group_admin'].includes(assignment.role);
        }
        if (assignment.outletId && room === `kitchen:${assignment.outletId}`) {
          return ['kitchen', 'manager', 'property_admin'].includes(assignment.role);
        }
        if (assignment.outletId && room === `runner:${assignment.outletId}`) {
          return ['runner', 'manager', 'property_admin'].includes(assignment.role);
        }
        return false;
      },
    );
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
    this.server.to(`guest:${sessionId}`).emit('order.status', payload);
    this.server.to(`manager:${propertyId}`).emit('order.status', payload);
    this.server.to(`order:${payload.orderId}`).emit('order.status', payload);
  }

  /** Emit new order to kitchen. */
  emitNewOrderToKitchen(outletId: string, payload: any) {
    this.server.to(`kitchen:${outletId}`).emit('order.new', payload);
  }

  /** Emit ticket ready to runners. */
  emitTicketReady(outletId: string, payload: any) {
    this.server.to(`runner:${outletId}`).emit('ticket.ready', payload);
  }

  /** Emit 86 toggle to all guest menus. */
  emitMenu86(outletId: string, payload: { outletMenuItemId: string; is86d: boolean }) {
    this.server.to(`kitchen:${outletId}`).emit('menu.86', payload);
    this.server.to(`guest-outlet:${outletId}`).emit('menu.86', {
      outletId,
      outletMenuItemIds: [payload.outletMenuItemId],
    });
  }

  /** Emit outlet pause to all guests. */
  emitOutletPaused(outletId: string, paused: boolean, reason?: string) {
    this.server.to(`guest-outlet:${outletId}`).emit('outlet.paused', { outletId, paused, reason });
  }

  /** Emit runner at door to guest. */
  emitRunnerAtDoor(sessionId: string, payload: { orderId: string }) {
    this.server.to(`guest:${sessionId}`).emit('runner.at_door', payload);
  }

  /** Emit ETA update. */
  emitEtaUpdate(sessionId: string, payload: { orderId: string; etaSeconds: number }) {
    this.server.to(`guest:${sessionId}`).emit('order.eta', payload);
  }
}
