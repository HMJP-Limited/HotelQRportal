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

| Service | Public hostname | Origin |
| --- | --- | --- |
| Guest portal | `order.ternopildew.com` | `http://hotelqrportal-guest:3000` |
| Staff portal | `staff.ternopildew.ltd.ng` | `http://hotelqrportal-staff:3002` |
| Hotel Super Admin portal | `qr-admin.ternopildew.ltd.ng` | `http://hotelqrportal-superadmin:3003` |

The shared API, WebSocket and webhook service is internal at `http://hotelqrportal-api:3001`.
Portal API/realtime requests proxy through the edge; a separate public API hostname is not required.
Staff and Hotel Super Admin use `/login` directly, without a `/staff` prefix. The current tunnel
ID is `8156d681-8366-4e31-8c6e-b9c462b190b1`; if creating DNS manually, all three proxied
CNAME records target `8156d681-8366-4e31-8c6e-b9c462b190b1.cfargotunnel.com`.

The external Docker network `hotelqr-dev_default` must already exist. Start the HotelQR application
stack before starting this connector.

Passkeys bind cryptographically to the public staff hostname, not the Docker origin. For the
current deployment set `STAFF_PUBLIC_ORIGIN=https://staff.ternopildew.ltd.ng`,
`SUPERADMIN_PUBLIC_ORIGIN=https://qr-admin.ternopildew.ltd.ng`,
`STAFF_WEBAUTHN_RP_ID=staff.ternopildew.ltd.ng` and
`STAFF_WEBAUTHN_ORIGIN=https://staff.ternopildew.ltd.ng`; Cloudflare must preserve that host and serve
it over HTTPS. The staff edge policy alone permits same-origin camera access for optional badge
scanning. Guest and Hotel Super Admin routes continue to deny camera access.

After a domain/configuration change, recreate the API container so it receives updated environment
variables. Keep API handlers separate from SPA fallback rewrites in Caddy. Validate routing with:

```bash
cd single
node scripts/portal-route-smoke.mjs https://staff.ternopildew.ltd.ng https://qr-admin.ternopildew.ltd.ng
```

This checks login pages/assets, setup JSON, unauthenticated owner access (401), missing API routes
(404), and malformed login rejection (400). It does not replace authenticated MFA/browser acceptance.
