import { ConfigService } from '@nestjs/config';
import type { Socket } from 'socket.io';
import { describe, expect, it, vi } from 'vitest';
import { runWithCorrelation } from '../telemetry/correlation.js';
import { RealtimeGateway } from './realtime.gateway.js';

function gateway() {
  return new RealtimeGateway(
    {} as never,
    {} as never,
    new ConfigService({ session: { signingSecret: 'test-secret' } }),
  );
}

describe('RealtimeGateway correlation propagation', () => {
  it('adds the active API correlation identifier to outbound events', () => {
    const emit = vi.fn();
    const realtime = gateway();
    realtime.server = { to: vi.fn(() => ({ emit })) } as never;

    runWithCorrelation('api-to-ws', () =>
      realtime.emitRunnerAtDoor('session-1', { orderId: 'order-1' }),
    );

    expect(emit).toHaveBeenCalledWith('runner.at_door', {
      orderId: 'order-1',
      correlationId: 'api-to-ws',
    });
  });

  it('restores the socket correlation identifier for inbound messages', () => {
    const realtime = gateway();
    const socket = {
      data: { auth: { kind: 'staff' }, correlationId: 'ws-to-api' },
      handshake: { auth: {}, headers: {} },
    } as unknown as Socket;

    expect(realtime.handleKdsHeartbeat(socket, { revision: 7 })).toEqual({
      event: 'kds.heartbeat',
      data: {
        received: { revision: 7 },
        at: expect.any(String),
        correlationId: 'ws-to-api',
      },
    });
  });
});

describe('RealtimeGateway staff access revocation', () => {
  it('disconnects only the revoked user locally; PostgreSQL fans out to other API instances', () => {
    let notice: ((id?: string) => void) | undefined;
    const unwatch = vi.fn(),
      emit = vi.fn(),
      disconnectSockets = vi.fn(),
      room = vi.fn(() => ({ emit, disconnectSockets }));
    const service = {
      watch: vi.fn((handler) => {
        notice = handler;
        return unwatch;
      }),
      isReady: () => true,
    };
    const realtime = new RealtimeGateway(
      {} as never,
      {} as never,
      new ConfigService({}),
      service as never,
    );
    realtime.afterInit({ local: { in: room } } as never);
    notice!('user-1');
    expect(room).toHaveBeenCalledWith('staff-auth:user:user-1');
    expect(emit).toHaveBeenCalledWith('auth.revoked', expect.any(Object));
    expect(disconnectSockets).toHaveBeenCalledWith(true);
    emit.mockClear();
    notice!();
    expect(room).toHaveBeenLastCalledWith('staff-auth:all');
    expect(emit).not.toHaveBeenCalled();
    realtime.onModuleDestroy();
    expect(unwatch).toHaveBeenCalledOnce();
  });
  it('prevents clients from leaving the mandatory revocation rooms', () => {
    const realtime = gateway();
    const socket = {
      data: { auth: { kind: 'staff' } },
      handshake: { auth: {}, headers: {} },
      leave: vi.fn(),
    } as never;
    expect(() => realtime.handleLeave(socket, { room: 'staff-auth:user:user-1' })).toThrow(
      'cannot be left',
    );
  });
  it('rejects a previously issued access JWT after a security reset', async () => {
    const join = vi.fn(async () => {}),
      emit = vi.fn(),
      disconnect = vi.fn();
    const realtime = new RealtimeGateway(
      {
        user: {
          findUnique: async () => ({
            id: 'user-1',
            status: 'active',
            authVersion: 2,
            roleAssignments: [],
          }),
        },
      } as never,
      {
        verifyJwt: () => ({
          sub: 'user-1',
          type: 'access',
          av: 1,
          exp: Math.floor(Date.now() / 1000) + 600,
        }),
      } as never,
      new ConfigService({}),
    );
    const socket = {
      connected: true,
      data: {},
      handshake: { auth: { token: 'fixture' }, headers: {} },
      join,
      emit,
      disconnect,
    } as never;
    await realtime.handleConnection(socket);
    expect(disconnect).toHaveBeenCalledWith(true);
    expect(emit).toHaveBeenCalledWith('auth.revoked', expect.any(Object));
    expect(join).toHaveBeenCalledTimes(1);
  });
});

describe('POS arrivals', () => {
  it('only sends an empty refresh hint to the assigned rooms for a guest order, once', async () => {
    const row = {
      id: 'one',
      outletId: 'bar',
      propertyId: 'hotel',
      paymentMethod: 'cash_on_delivery',
      placedAt: new Date(),
      guestSession: { qrToken: 'private' },
    };
    const db = {
      order: {
        updateMany: vi
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 0 })
          .mockResolvedValueOnce({ count: 1 }),
        findUniqueOrThrow: async () => row,
      },
    };
    const emit = vi.fn(),
      to = vi.fn(() => ({ emit }));
    const realtime = new RealtimeGateway(db as never, {} as never, new ConfigService({}));
    realtime.server = { to } as never;
    const kitchen = vi.spyOn(realtime, 'emitNewOrderToKitchen').mockImplementation(() => {});
    expect(await realtime.publishPlacedOrder('one')).toBe(true);
    expect(await realtime.publishPlacedOrder('one')).toBe(false);
    expect(to).toHaveBeenCalledWith(['arrival-outlet:bar', 'arrival-property:hotel']);
    expect(emit.mock.calls).toEqual([['orders.incoming']]);
    expect(kitchen.mock.calls[0]![1]).not.toHaveProperty('guestSession');
    row.guestSession.qrToken = 'staff-assisted';
    expect(await realtime.publishPlacedOrder('two')).toBe(true);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(kitchen).toHaveBeenCalledTimes(2);
  });
});

it('keeps live order subscriptions out of the reporting workspace', async () => {
  const client = {
    data: {
      correlationId: 'director-test',
      tenantPropertyIds: ['760a1de0-b82a-4c1b-9585-28b19a5f34b2'],
      auth: { kind: 'staff', roles: [{ role: 'director' }] },
    },
  };
  await expect(
    gateway().handleOrderSubscribe(client as never, { orderId: 'sample', sinceRevision: 0 }),
  ).rejects.toThrow('Order subscription not authorized');
});
