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
