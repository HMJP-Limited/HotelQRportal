# Getting started

[Overview](../README.md) · [Operations](operations.md) · [Testing](testing-and-evidence.md)

## Prerequisites

Use Node **22.19.0**, pnpm **9.12.0**, PostgreSQL **17**, Valkey **8** and the frozen lockfile. Builds need dependency access; captures also need Chromium. The development Compose stack creates disposable fixtures, not production infrastructure.

## Install and configure

```bash
cd single
corepack enable
corepack prepare pnpm@9.12.0 --activate
pnpm install --frozen-lockfile
cp .env.example .env
```

Keep the committed named service origins in `.env` and replace every placeholder secret with an independent generated value:

```dotenv
DATABASE_URL=postgresql://hotelqr:hotelqr@hotelqrportal-postgres:5432/hotelqr
VALKEY_URL=redis://hotelqrportal-valkey:6379
API_URL=http://hotelqrportal-api:3001
GUEST_ORIGIN=http://hotelqrportal-guest:3000
HOST=0.0.0.0
PORT=3001
SUPERADMIN_SETUP_TOKEN=replace-with-an-independent-random-setup-token
```

Generate three independent values with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` for `JWT_SECRET`, `QR_SIGNING_SECRET`, and `SESSION_SIGNING_SECRET`. Generate `MFA_ENCRYPTION_KEY` using a 32-byte random buffer encoded as `base64`. Quote shell-special characters and use no real provider credentials in development.

## Start the project

```bash
cd ..
make up
```

Compose migrates before the application container starts. Its project network provides these stable origins:

The Compose `apps` service runs only the API and the guest, staff, and Hotel Super Admin web
portals. Container dependencies stay in the `dev_node_modules` volume, preventing Alpine artifacts
from replacing host dependencies. Start rewards, waiter, kitchen, or bar from its own workspace
only when native development is required.

| Surface           | Internal origin                              |
| ----------------- | -------------------------------------------- |
| Guest             | `http://hotelqrportal-guest:3000`            |
| API               | `http://hotelqrportal-api:3001`              |
| Staff             | `http://hotelqrportal-staff:3002/login`      |
| Hotel Super Admin | `http://hotelqrportal-superadmin:3003/login` |
| PostgreSQL        | `hotelqrportal-postgres:5432`                |
| Valkey            | `hotelqrportal-valkey:6379`                  |
| Object storage    | `http://hotelqrportal-object-storage:9000`   |

Browser access uses the dedicated HTTPS hostnames configured in [the project tunnel](../cloudflareTunnel/README.md). The first hotel owner opens the Super Admin Portal `/setup`, supplies `SUPERADMIN_SETUP_TOKEN`, and then completes mandatory authenticator enrollment. The one-time setup closes after that owner is created; the owner subsequently creates and controls staff access. Keep `MFA_ENCRYPTION_KEY` stable because rotation requires an explicit migration or re-enrollment procedure.

The named Compose origins intentionally use HTTP inside the isolated project network. HSTS and
`upgrade-insecure-requests` are applied only by the production Caddy/Cloudflare TLS edge; applying
them in Vite would upgrade internal JavaScript and CSS requests to a TLS port that does not exist.
Browser idempotency keys use the Web Crypto UUID API on HTTPS and an RFC 4122 v4
`getRandomValues()` implementation on named internal HTTP, preserving secure randomness in both
environments.

The development volumes have no production backup policy. Never run destructive cleanup against a real hotel database.

## Production is separate

Review `single/hotel.env.sample`, rendered Compose, migration ordering, TLS, secrets, providers and [release blockers](../IMPLEMENTATION-STATUS.md). Do not expose PostgreSQL/Valkey publicly. Local execution is not provider certification, compliance, residency, failover or recovery evidence.
