import http from 'k6/http';
import { check } from 'k6';

const apiOrigin = (__ENV.K6_API_ORIGIN || 'http://hotelqrportal-api:3001').replace(/\/$/, '');
const qrToken = __ENV.K6_QR_TOKEN;
const vus = Number(__ENV.K6_MENU_VUS || 200);

export const options = {
  scenarios: {
    concurrent_menu_opens: {
      executor: 'per-vu-iterations',
      vus,
      iterations: 1,
      maxDuration: '2m',
    },
  },
  thresholds: {
    checks: ['rate>0.99'],
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<5000'],
  },
};

export function setup() {
  if (!qrToken) throw new Error('K6_QR_TOKEN is required');
}

export default function () {
  const exchange = http.post(`${apiOrigin}/api/v1/session`, JSON.stringify({ qrToken }), {
    headers: { 'content-type': 'application/json' },
    tags: { name: 'session_exchange' },
  });
  const session = exchange.status === 200 ? exchange.json() : null;
  const exchanged = check(exchange, {
    'session exchanged': (response) =>
      response.status === 200 && Boolean(session?.guestSessionToken),
  });
  if (!exchanged) return;

  const menu = http.get(`${apiOrigin}/api/v1/menu?lang=en`, {
    headers: { 'x-guest-session': session.guestSessionToken },
    tags: { name: 'menu_load' },
  });
  check(menu, {
    'menu loaded': (response) => response.status === 200,
    'menu contains items': (response) => Array.isArray(response.json('items')),
  });
}
