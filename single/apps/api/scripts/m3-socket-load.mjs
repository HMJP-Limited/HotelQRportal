import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';

const apiOrigin = process.env.M3_API_ORIGIN ?? 'http://hotelqrportal-api:3001';
const databaseUrl =
  process.env.M3_DATABASE_URL ?? 'postgresql://hotelqr:hotelqr@hotelqrportal-postgres:5432/hotelqr';
const qrToken =
  process.env.M3_QR_TOKEN ??
  'v1.RmAlTZ4W26xihgsMGu6LrqAA.-kivyG2gnmVeEUlP1wtNU2ahSyCrWmgfYh1DzXWwNGQ';
const socketCount = Number(process.env.M3_SOCKET_COUNT ?? '120');
if (!Number.isInteger(socketCount) || socketCount < 1 || socketCount > 1_000) {
  throw new Error('M3_SOCKET_COUNT must be an integer between 1 and 1000');
}

const response = await fetch(`${apiOrigin}/api/v1/session`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ qrToken }),
});
if (!response.ok) throw new Error(`Session exchange failed: ${response.status}`);
const session = await response.json();
const sockets = Array.from({ length: socketCount }, () =>
  io(`${apiOrigin}/realtime`, {
    auth: { guestSessionToken: session.guestSessionToken },
    transports: ['websocket'],
    forceNew: true,
    timeout: 10_000,
  }),
);

try {
  await Promise.all(
    sockets.map(
      (socket) =>
        new Promise((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        }),
    ),
  );
  const connected = sockets.filter((socket) => socket.connected).length;
  if (connected !== socketCount)
    throw new Error(`Only ${connected}/${socketCount} sockets connected`);
  console.log(`Authenticated realtime load passed: ${connected}/${socketCount} sockets connected`);
} finally {
  sockets.forEach((socket) => socket.disconnect());
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.guestSession.deleteMany({ where: { id: session.guestSessionId } });
  await prisma.$disconnect();
}
