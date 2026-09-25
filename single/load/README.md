# Capacity tests

These k6 scenarios prove the M-4 launch targets against a dedicated performance fixture:

- `menu-sessions.js`: 200 concurrent QR exchanges and menu loads.
- `websockets.js`: 120 authenticated staff Socket.IO connections held for 60 seconds.
- `orders.js`: a sustained 200 placed orders per hour.

The menu scenario is a saturation check and allows up to 5 seconds at p95 under the instantaneous
200-client burst. The separate Lighthouse budget enforces the 2.5-second mobile 4G user journey,
while the order scenario enforces the server-side placement latency budget.

Create the fixture with `pnpm --filter @hotelqr/api seed:performance`; the last URL segment is the
signed value supplied as `K6_QR_TOKEN`. Obtain `K6_STAFF_ACCESS_TOKEN` from the staff login API. Do
not commit either token.

Run k6 from the repository's `single` directory on the HotelQR Docker network:

```sh
docker run --rm --network hotelqr-dev_default -v "$PWD/load:/scripts:ro" \
  -e K6_API_ORIGIN=http://hotelqrportal-api:3001 -e K6_QR_TOKEN \
  grafana/k6 run /scripts/menu-sessions.js

docker run --rm --network hotelqr-dev_default -v "$PWD/load:/scripts:ro" \
  -e K6_API_ORIGIN=http://hotelqrportal-api:3001 -e K6_STAFF_ACCESS_TOKEN \
  grafana/k6 run /scripts/websockets.js

docker run --rm --network hotelqr-dev_default -v "$PWD/load:/scripts:ro" \
  -e K6_API_ORIGIN=http://hotelqrportal-api:3001 -e K6_QR_TOKEN \
  grafana/k6 run /scripts/orders.js
```

Use `K6_MENU_VUS`, `K6_WS_VUS`, `K6_WS_HOLD_SECONDS`, `K6_ORDERS_PER_HOUR`, and
`K6_ORDER_DURATION` for a smaller smoke run. The acceptance run uses the defaults.
