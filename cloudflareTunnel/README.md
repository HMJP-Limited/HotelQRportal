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

| Service                      | Origin                                 |
| ---------------------------- | -------------------------------------- |
| Guest portal                 | `http://hotelqrportal-guest:3000`      |
| API, WebSocket, and webhooks | `http://hotelqrportal-api:3001`        |
| Staff/admin portal           | `http://hotelqrportal-staff:3002`      |
| Hotel Super Admin portal     | `http://hotelqrportal-superadmin:3003` |

The external Docker network `hotelqr-dev_default` must already exist. Start the HotelQR application
stack before starting this connector.

Passkeys bind cryptographically to the public staff hostname, not the Docker origin. For the
current deployment set `STAFF_WEBAUTHN_RP_ID=staff.ternopildew.com` and
`STAFF_WEBAUTHN_ORIGIN=https://staff.ternopildew.com`; Cloudflare must preserve that host and serve
it over HTTPS. The staff edge policy alone permits same-origin camera access for optional badge
scanning. Guest and Hotel Super Admin routes continue to deny camera access.
