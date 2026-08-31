import { io, type Socket } from 'socket.io-client';
import { accessToken } from './auth.js';

export function connectStaffRealtime(): Socket {
  return io('/realtime', {
    auth: { token: accessToken() },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelayMax: 5_000,
  });
}
