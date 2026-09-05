# HotelQR Cloudflare Tunnel

This folder owns the dedicated HotelQR connector. It does not share a container, Compose project,
token, or Docker-network membership with another tunnel.

Create the ignored `token` file from the connector token issued for HotelQR, then run:

```bash
chown 65532:65532 token
chmod 400 token
docker compose up -d
```

Configure Cloudflare public-hostname routes with these Docker-network origins:

| Service                      | Origin                            |
| ---------------------------- | --------------------------------- |
| Guest portal                 | `http://hotelqrportal-guest:3000` |
| API, WebSocket, and webhooks | `http://hotelqrportal-api:3001`   |
| Staff/admin portal           | `http://hotelqrportal-staff:3002` |

The external Docker network `hotelqr-dev_default` must already exist. Start the HotelQR application
stack before starting this connector.
