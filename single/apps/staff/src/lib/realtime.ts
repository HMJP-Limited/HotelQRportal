import { pos } from '../desktop/bridge.js';
import { io, type Socket } from 'socket.io-client';
import { accessToken, clearSession } from './auth.js';
import { refreshStaffAccessToken } from './api.js';
export function connectStaffRealtime(): Socket {
  const socket = io('/realtime', {
    auth: (callback) => callback({ token: accessToken() }),
    // The production HTTP proxy supports Socket.IO long polling end to end.
    transports: pos ? ['polling'] : ['websocket'],
    reconnection: true,
    reconnectionDelayMax: 5000,
  });
  let retry: ReturnType<typeof setTimeout> | undefined,
    needsRefresh = false,
    closed = false;
  const disconnect = socket.disconnect.bind(socket);
  socket.disconnect = () => {
    closed = true;
    if (retry) clearTimeout(retry);
    return disconnect();
  };
  const again = () => {
    if (closed || !accessToken()) return;
    retry = setTimeout(async () => {
      if (closed || !socket.disconnected || !accessToken()) return;
      try {
        if (needsRefresh) {
          const token = await refreshStaffAccessToken();
          if (!token) {
            clearSession();
            socket.disconnect();
            window.location.assign('/login');
            return;
          }
          needsRefresh = false;
        }
        if (!closed && accessToken()) socket.connect();
      } catch {
        again();
      }
    }, 2000);
  };
  socket.on('auth.refresh', () => {
    needsRefresh = true;
  });
  socket.on('auth.revoked', () => {
    clearSession();
    socket.disconnect();
    window.location.assign('/login');
  });
  socket.on('disconnect', (reason) => {
    if (retry) clearTimeout(retry);
    if (reason === 'io server disconnect') again();
  });
  return socket;
}
