import ws from 'k6/ws';
import { check } from 'k6';

const apiOrigin = (__ENV.K6_API_ORIGIN || 'http://hotelqrportal-api:3001').replace(/\/$/, '');
const accessToken = __ENV.K6_STAFF_ACCESS_TOKEN;
const vus = Number(__ENV.K6_WS_VUS || 120);
const holdSeconds = Number(__ENV.K6_WS_HOLD_SECONDS || 60);

export const options = {
  scenarios: {
    authenticated_staff_sockets: {
      executor: 'per-vu-iterations',
      vus,
      iterations: 1,
      maxDuration: `${holdSeconds + 30}s`,
    },
  },
  thresholds: {
    checks: ['rate>0.99'],
    ws_connecting: ['p(95)<1000'],
    ws_session_duration: [`p(95)<${(holdSeconds + 10) * 1000}`],
  },
};

export function setup() {
  if (!accessToken) throw new Error('K6_STAFF_ACCESS_TOKEN is required');
}

export default function () {
  const socketOrigin = apiOrigin.replace(/^http/, 'ws');
  const response = ws.connect(
    `${socketOrigin}/socket.io/?EIO=4&transport=websocket`,
    { tags: { name: 'staff_realtime' } },
    (socket) => {
      let namespaceConnected = false;

      socket.on('message', (message) => {
        if (message.startsWith('0')) {
          socket.send(`40/realtime,{"token":"${accessToken}"}`);
        } else if (message.startsWith('40/realtime')) {
          namespaceConnected = true;
        } else if (message === '2') {
          socket.send('3');
        }
      });

      socket.setTimeout(() => {
        check(namespaceConnected, { 'realtime namespace authenticated': (value) => value });
        socket.close();
      }, holdSeconds * 1000);
    },
  );

  check(response, { 'websocket upgraded': (result) => result?.status === 101 });
}
