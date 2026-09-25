import http from 'k6/http';
import { check } from 'k6';

const apiOrigin = (__ENV.K6_API_ORIGIN || 'http://hotelqrportal-api:3001').replace(/\/$/, '');
const qrToken = __ENV.K6_QR_TOKEN;
const ordersPerHour = Number(__ENV.K6_ORDERS_PER_HOUR || 200);
const duration = __ENV.K6_ORDER_DURATION || '1h';

export const options = {
  scenarios: {
    sustained_orders: {
      executor: 'constant-arrival-rate',
      rate: ordersPerHour,
      timeUnit: '1h',
      duration,
      preAllocatedVUs: Number(__ENV.K6_ORDER_PREALLOCATED_VUS || 10),
      maxVUs: Number(__ENV.K6_ORDER_MAX_VUS || 50),
    },
  },
  thresholds: {
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:place_order}': ['p(95)<1500'],
  },
};

export function setup() {
  if (!qrToken) throw new Error('K6_QR_TOKEN is required');
}

export default function () {
  const jsonHeaders = { 'content-type': 'application/json' };
  const exchange = http.post(`${apiOrigin}/api/v1/session`, JSON.stringify({ qrToken }), {
    headers: jsonHeaders,
    tags: { name: 'order_session' },
  });
  const session = exchange.status === 200 ? exchange.json() : null;
  if (!check(exchange, { 'order session exchanged': () => Boolean(session?.guestSessionToken) })) {
    return;
  }

  const headers = { ...jsonHeaders, 'x-guest-session': session.guestSessionToken };
  const menu = http.get(`${apiOrigin}/api/v1/menu?lang=en`, {
    headers,
    tags: { name: 'order_menu' },
  });
  const menuItem = menu.status === 200 ? menu.json('items').find((item) => item.available) : null;
  if (!check(menuItem, { 'available menu item found': Boolean })) return;

  const cart = http.post(
    `${apiOrigin}/api/v1/cart/items`,
    JSON.stringify({
      outletMenuItemId: menuItem.id,
      quantity: 1,
      selectedModifiers: [],
      notes: null,
      allergenAcknowledgements: [],
    }),
    { headers, tags: { name: 'cart_item' } },
  );
  const cartBody = cart.status === 201 ? cart.json() : null;
  if (!check(cart, { 'item added to cart': () => Boolean(cartBody?.cartId) })) return;

  const order = http.post(
    `${apiOrigin}/api/v1/orders`,
    JSON.stringify({
      cartId: cartBody.cartId,
      paymentMethod: 'cash_on_delivery',
      scheduledFor: null,
      allergenAcknowledgements: [],
      buyer: null,
      roomCharge: null,
      notify: null,
    }),
    {
      headers: {
        ...headers,
        'idempotency-key': `k6-${__VU}-${__ITER}-${Date.now()}`,
      },
      tags: { name: 'place_order' },
    },
  );
  check(order, {
    'order placed': (response) => response.status === 201 && Boolean(response.json('order.id')),
  });
}
