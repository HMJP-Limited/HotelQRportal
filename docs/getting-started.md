# Getting started

[Overview](../README.md) · [Operations](operations.md) · [Testing](testing-and-evidence.md)

## Prerequisites

Use Node **22.19.0**, pnpm **9.12.0**, PostgreSQL **17**, Valkey **8** and the frozen lockfile. Builds need dependency access; captures also need Chromium. The following creates disposable local fixtures, not production infrastructure.

The legacy `single/docker-compose.dev.yml` extends the retired `hotelqrportal` service. Do not treat old `make up` instructions as verified. Default production Compose now defines `api`, `guest`, `edge`, `postgres`, `valkey`, `migrate` and `bootstrap-admin`. Use the native path below until development Compose is repaired.

## Install and start dependencies

```bash
cd single
corepack enable
corepack prepare pnpm@9.12.0 --activate
pnpm install --frozen-lockfile

docker run --name hotelqr-docs-postgres \
  -e POSTGRES_USER=hotelqr -e POSTGRES_PASSWORD=hotelqr -e POSTGRES_DB=hotelqr_docs \
  -p 127.0.0.1:5432:5432 -d postgres:17-alpine
docker run --name hotelqr-docs-valkey \
  -p 127.0.0.1:6379:6379 -d valkey/valkey:8-alpine
```

Use unused ports/container names. These containers have no production backup or persistence policy. Never run destructive cleanup against a real hotel database.

## Configure each shell

Create ignored `single/.env.local`, adding fresh secrets rather than committing a completed environment file:

```dotenv
DATABASE_URL=postgresql://hotelqr:hotelqr@localhost:5432/hotelqr_docs
VALKEY_URL=redis://localhost:6379
API_URL=http://localhost:3001
GUEST_ORIGIN=http://localhost:3000
HOST=0.0.0.0
PORT=3001
BOOTSTRAP_ADMIN_EMAIL=admin@hotelqr.test
```

Generate three independent values with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` for `JWT_SECRET`, `QR_SIGNING_SECRET`, `SESSION_SIGNING_SECRET`. Generate `MFA_ENCRYPTION_KEY` using a 32-byte random buffer encoded as `base64`. Add a unique `BOOTSTRAP_ADMIN_PASSWORD` of at least 16 characters. Quote shell-special characters. Use no real provider credentials.

In every terminal, from `single/`, load only your trusted file:

```bash
set -a
. ./.env.local
set +a
```

Explicit exports matter because workspace processes have different working directories.

## Build, migrate and seed

```bash
pnpm build
pnpm --filter @hotelqr/api exec prisma migrate deploy
pnpm --filter @hotelqr/api seed:performance
pnpm --filter @hotelqr/api bootstrap:admin
```

The seed prints a signed menu URL for `Performance Fixture Hotel`; keep it as `E2E_MENU_URL`. It creates the Palm Court outlet and sample dishes. Seed before bootstrap to associate the first administrator with this property. Bootstrap does not overwrite an existing active administrator or reset its password.

Privileged sign-in requires TOTP enrollment/challenge. Keep the encryption key stable; rotation needs an explicit migration/re-enrollment procedure. Group administration is not a blanket operational-role bypass. Assign scoped manager/kitchen/runner roles through the administration workflow for ordinary use. Automated tests prepare a manager assignment only in the named, loopback fixture database.

## Start three processes

Run each command in its own configured terminal:

```bash
pnpm --filter @hotelqr/api start
pnpm --filter @hotelqr/guest start
pnpm --filter @hotelqr/staff preview --host 127.0.0.1
```

Addresses: guest `http://localhost:3000`; staff `http://localhost:3002/staff/login`; API `http://localhost:3001/health`; contract `http://localhost:3001/openapi.json`. Open the **signed seed URL**; `/menu` without a valid session is not a QR scan. For watch mode use the respective workspace `dev` scripts. Staff proxy targets use `API_URL` in dev and preview.

## Production is separate

Review `single/hotel.env.sample`, rendered Compose, migration ordering, TLS, secrets, providers and [release blockers](../IMPLEMENTATION-STATUS.md). Do not expose PostgreSQL/Valkey publicly. Local execution is not provider certification, compliance, residency, failover or recovery evidence.
