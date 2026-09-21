import { randomBytes, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';

const apiOrigin = process.env.M3_API_ORIGIN ?? 'http://hotelqrportal-api:3001';
const databaseUrl =
  process.env.M3_DATABASE_URL ?? 'postgresql://hotelqr:hotelqr@hotelqrportal-postgres:5432/hotelqr';
const qrToken =
  process.env.M3_QR_TOKEN ??
  'v1.RmAlTZ4W26xihgsMGu6LrqAA.-kivyG2gnmVeEUlP1wtNU2ahSyCrWmgfYh1DzXWwNGQ';
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const marker = randomUUID();
const email = `m3-${marker}@acceptance.invalid`;
const password = `M3-${randomBytes(18).toString('base64url')}`;
let session;
let user;
let orderId;
const sockets = [];

try {
  session = await json('/api/v1/session', {
    method: 'POST',
    body: { qrToken },
  });
  const guestHeaders = { 'x-guest-session': session.guestSessionToken };
  const menu = await json('/api/v1/menu', { headers: guestHeaders });
  const menuItem = menu.items[0];
  if (!menuItem) throw new Error('Performance fixture menu is empty');
  const cart = await json('/api/v1/cart/items', {
    method: 'POST',
    headers: guestHeaders,
    body: {
      outletMenuItemId: menuItem.id,
      quantity: 1,
      selectedModifiers: [],
      notes: 'M3 realtime acceptance',
      allergenAcknowledgements: menuItem.allergenTags ?? [],
    },
  });
  const validation = await json('/api/v1/cart/validate', { method: 'POST', headers: guestHeaders });

  const passwordHash = await hashPassword(password);
  user = await prisma.user.create({
    data: {
      propertyId: session.propertyId,
      email,
      name: 'M3 Acceptance Operator',
      passwordHash,
      roleAssignments: {
        create: [
          { propertyId: session.propertyId, outletId: session.outletId, role: 'kitchen' },
          { propertyId: session.propertyId, outletId: session.outletId, role: 'runner' },
          { propertyId: session.propertyId, outletId: session.outletId, role: 'manager' },
        ],
      },
    },
  });
  const login = await json('/api/v1/auth/login', { method: 'POST', body: { email, password } });
  const staffHeaders = { authorization: `Bearer ${login.accessToken}` };

  const guestSocket = await connect({ guestSessionToken: session.guestSessionToken });
  const staffSocket = await connect({ token: login.accessToken });
  sockets.push(guestSocket, staffSocket);

  const newTicket = waitFor(staffSocket, 'order.new');
  const placed = await json('/api/v1/orders', {
    method: 'POST',
    headers: { ...guestHeaders, 'idempotency-key': `m3-${marker}` },
    body: {
      cartId: cart.cartId,
      paymentMethod: 'cash_on_delivery',
      scheduledFor: null,
      allergenAcknowledgements: validation.requiredAllergenAcknowledgements.map(
        (entry) => entry.itemId,
      ),
      buyer: null,
      roomCharge: null,
      notify: null,
    },
  });
  orderId = placed.order.id;
  const ticketEvent = await newTicket;
  if (ticketEvent.id !== orderId) throw new Error('KDS received the wrong ticket');

  const kds = await json(`/api/v1/staff/outlet/${session.outletId}/kds`, {
    headers: staffHeaders,
  });
  const ticket = kds.find((entry) => entry.id === orderId);
  if (!ticket || ticket.isSynthetic) throw new Error('Placed order missing from KDS');

  await json(`/api/v1/staff/outlet-menu/${ticket.items[0].outletMenuItemId}/86`, {
    method: 'POST',
    headers: staffHeaders,
    body: { reason: 'M3 acceptance sold out' },
  });
  if (
    (await prisma.availability86.count({
      where: { outletMenuItemId: ticket.items[0].outletMenuItemId },
    })) !== 1
  ) {
    throw new Error('86 state was not persisted');
  }
  await json(`/api/v1/staff/outlet-menu/${ticket.items[0].outletMenuItemId}/86`, {
    method: 'DELETE',
    headers: staffHeaders,
  });
  await json(`/api/v1/staff/outlet/${session.outletId}/pause`, {
    method: 'POST',
    headers: staffHeaders,
    body: { reason: 'M3 acceptance pause' },
  });
  if (
    (await prisma.outlet.findUniqueOrThrow({ where: { id: session.outletId } })).isAcceptingOrders
  ) {
    throw new Error('Outlet pause was not persisted');
  }
  await json(`/api/v1/staff/outlet/${session.outletId}/pause`, {
    method: 'DELETE',
    headers: staffHeaders,
  });

  await json(`/api/v1/staff/orders/${orderId}/accept`, {
    method: 'POST',
    headers: staffHeaders,
  });
  await json(`/api/v1/staff/orders/${orderId}/items/${ticket.items[0].id}/status`, {
    method: 'PATCH',
    headers: staffHeaders,
    body: { status: 'done' },
  });
  await json(`/api/v1/staff/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: staffHeaders,
    body: { status: 'preparing' },
  });
  const readyEvent = waitFor(staffSocket, 'ticket.ready');
  await json(`/api/v1/staff/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: staffHeaders,
    body: { status: 'ready' },
  });
  if ((await readyEvent)?.id !== orderId) throw new Error('Runner received the wrong ticket');

  await json(`/api/v1/staff/orders/${orderId}/claim`, {
    method: 'POST',
    headers: staffHeaders,
  });
  const atDoor = waitFor(guestSocket, 'runner.at_door');
  const outStatus = waitFor(
    guestSocket,
    'order.status',
    (event) => event.status === 'out_for_delivery',
  );
  await json(`/api/v1/staff/orders/${orderId}/out`, {
    method: 'POST',
    headers: staffHeaders,
  });
  await Promise.all([atDoor, outStatus]);
  const deliveredStatus = waitFor(
    guestSocket,
    'order.status',
    (event) => event.status === 'delivered',
  );
  await json(`/api/v1/staff/orders/${orderId}/delivered`, {
    method: 'POST',
    headers: staffHeaders,
  });
  await deliveredStatus;

  const stored = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { events: { orderBy: { revision: 'asc' } }, items: true },
  });
  const revisions = stored.events.map((event) => event.revision);
  if (
    stored.status !== 'delivered' ||
    stored.items[0]?.status !== 'done' ||
    revisions.some((revision, index) => index > 0 && revision <= revisions[index - 1])
  ) {
    throw new Error('Persisted lifecycle or revision stream is inconsistent');
  }
  console.log(`M3 live acceptance passed: order ${stored.number}, revision ${stored.revision}`);
} finally {
  sockets.forEach((socket) => socket.disconnect());
  if (orderId) {
    await prisma.idempotencyRecord.deleteMany({
      where: { OR: [{ resourceId: orderId }, { scope: { contains: session?.guestSessionId } }] },
    });
    await prisma.payment.deleteMany({ where: { orderId } });
    await prisma.pmsPosting.deleteMany({ where: { orderId } });
    await prisma.firsInvoiceRecord.deleteMany({ where: { orderId } });
    await prisma.orderEvent.deleteMany({ where: { orderId } });
    await prisma.orderItem.deleteMany({ where: { orderId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
  }
  if (session?.guestSessionId) {
    await prisma.pushSubscription.deleteMany({ where: { guestSessionId: session.guestSessionId } });
    await prisma.consentRecord.deleteMany({ where: { guestSessionId: session.guestSessionId } });
    await prisma.cartItem.deleteMany({
      where: { cart: { guestSessionId: session.guestSessionId } },
    });
    await prisma.cart.deleteMany({ where: { guestSessionId: session.guestSessionId } });
    await prisma.guestSession.deleteMany({ where: { id: session.guestSessionId } });
  }
  if (user?.id) {
    await prisma.roleAssignment.deleteMany({ where: { userId: user.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  }
  await prisma.$disconnect();
}

async function json(path, options = {}) {
  const response = await fetch(`${apiOrigin}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      `${options.method ?? 'GET'} ${path}: ${response.status} ${JSON.stringify(body)}`,
    );
  return body;
}

async function connect(auth) {
  const socket = io(`${apiOrigin}/realtime`, {
    auth,
    transports: ['websocket'],
    forceNew: true,
    timeout: 10_000,
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

function waitFor(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`${event} timed out`));
    }, 5_000);
    const listener = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(payload);
    };
    socket.on(event, listener);
  });
}

async function hashPassword(value) {
  const salt = randomBytes(16).toString('base64url');
  const key = await promisify(scrypt)(value, salt, 64);
  return `scrypt$${salt}$${key.toString('base64url')}`;
}
