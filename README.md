# HotelQRportal

**QR ordering, hotel service requests, kitchen and runner operations, and property administration.**

A guest scans a room, table or outlet QR, browses a contextual menu, orders and follows progress. Staff manage menus, prepare and deliver orders, reconcile payments and handle privacy operations. A separate rewards application exposes membership balances and hotel handoffs.

> **Reviewed 21 September 2026:** substantial application code exists, but this is **not an approved production release**. Source implementation, historical requirement evidence and fresh automated results are different things. Provider certification, infrastructure evidence and implementation gaps remain. Read [current status](IMPLEMENTATION-STATUS.md) before deployment or sales claims.

[Setup](docs/getting-started.md) · [Architecture](docs/architecture.md) · [Service walkthroughs](docs/service-walkthroughs.md) · [API inventory](docs/api-route-inventory.md) · [Operations](docs/operations.md) · [Testing](docs/testing-and-evidence.md) · [Contributing](CONTRIBUTING.md)

## How it works

![Current deployment architecture](docs/images/architecture.svg)

![Guest ordering and hotel fulfilment](docs/images/order-lifecycle.svg)

The signed QR resolves server-side to a property, outlet and optional destination. The API owns prices, idempotency and state transitions. Provider redirects are not proof of payment: authenticated callbacks and reconciliation decide settlement. Socket.IO carries realtime updates. Background processors run inside the API process in the default deployment.

## Applications and services

| Component | Current stack | Local address / responsibility | Guide |
|---|---|---|---|
| Guest web | Next.js 15, React 19, TypeScript, SSR, read-only offline menu cache | `http://localhost:3000`; QR/menu/cart/checkout/order/receipt | [Guest](single/apps/guest/README.md) |
| Staff web | React 19, Vite 5, TanStack Router/Query, custom CSS; **not Laravel or Filament** | `http://localhost:3002/staff/`; authentication and seven operational workspaces | [Staff](single/apps/staff/README.md) |
| API, realtime and jobs | NestJS 11, Fastify 5, Prisma 5, Socket.IO, BullMQ, OpenTelemetry | `http://localhost:3001`; REST, WebSockets and queue processors | [API](single/apps/api/README.md) |
| Rewards app | Expo 57, React Native 0.86, native SecureStore | Membership, points and handoffs; web captures are labelled previews | [Mobile](single/apps/mobile/README.md) |
| Shared contracts | TypeScript/Zod and generated OpenAPI | Shared schemas, no standalone UI | [Contracts](single/packages/contracts/README.md) |
| Edge | Caddy | Public 80/443; staff assets and guest/API routing | [Architecture](docs/architecture.md) |
| Persistence and queue infrastructure | PostgreSQL 17, Valkey 8 | Private storage, queues and pub/sub; no bespoke application dashboard | [Operations](docs/operations.md) |
| One-shot services | Migration and first-admin bootstrap | Complete before API startup; not web services | [Setup](docs/getting-started.md) |

Versions describe committed manifests/lockfiles, not the latest upstream releases. The default deployment separates API, guest and edge images. Staff is compiled static content served by edge. Older monolithic deployment prose is historical planning where it conflicts with current Compose files.

## Real application screenshots

Synthetic local hotel data only: no production guests, live payments or certified provider/device integrations are implied. API images are real JSON responses. Native images are visibly labelled **web previews, not Android/iOS device evidence**.

<!-- BEGIN GALLERY -->
Run the documented capture and publication workflow to refresh evidence.
<!-- END GALLERY -->

## Complete feature catalogue and progress

The **106 defined product features** below come from [the original catalogue](docs-single/03-features.md). This is the complete repository-defined scope, not a claim to enumerate every conceivable future hotel feature. **Implemented in source** means code was found, not production acceptance. **Partial**, **External verification** and **Not implemented** identify the boundary of each advertised feature. [Machine-readable register](docs-evidence/product-feature-status.json).

<!-- BEGIN FEATURES -->
Generated inventory.
<!-- END FEATURES -->

### Additional implemented scope

| Capability | Progress and qualification | Source |
|---|---|---|
| TOTP MFA and finance step-up | Enrollment/challenge and encrypted authenticator secrets exist; operational recovery remains a deployment obligation | [Authentication](single/apps/api/src/auth) |
| OIDC and SCIM | Provider-facing code exists; real IdP acceptance remains external; not native SAML parity | [Authentication](single/apps/api/src/auth) |
| Append-only audit and viewer | PostgreSQL mutation protections and staff viewer exist; access reviews/backups remain necessary | [Audit](single/apps/api/src/audit) |
| Loyalty ledger and rewards app | Membership sessions, entries, earning/redemption and native UI exist; export is not device/store approval | [Loyalty](single/apps/api/src/loyalty) |
| Reservation handoff | Validated booking URL and tracking, **not** an internal reservations inventory engine | [Handoff](single/apps/api/src/pms/reservation-handoff.service.ts) |
| Browser subresource integrity | Guest configuration and staff SHA-384 asset manifest/injection/checks | [SRI](single/scripts/staff-sri.mjs) |
| Fleet, backup and synthetic tooling | Configuration/scripts exist; not measured availability or a completed recovery drill | [Configuration](single/config), [load](single/load) |

## All requirements and their evidence

The SRS describes finer-grained acceptance conditions than the product catalogue. Its original assessment date is preserved. Screenshots do not silently promote historical local evidence to current CI or production verification.

<!-- BEGIN SRS_COUNTS -->
Generated counts.
<!-- END SRS_COUNTS -->

<!-- BEGIN SRS -->
Generated requirement matrix.
<!-- END SRS -->

## Run and verify

Use **Node 22.19.0**, **pnpm 9.12.0**, PostgreSQL 17 and Valkey 8. Start with the [complete setup guide](docs/getting-started.md). Never reuse fixture passwords or signing keys in a real installation.

```bash
cd single
pnpm install --frozen-lockfile
pnpm build
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm sri:test
pnpm openapi
pnpm srs:audit
```

Integration and browser tests need fixture services and environment. [Testing documentation](docs/testing-and-evidence.md) explains reproduction and evidence limitations. `pnpm srs:release` intentionally rejects unresolved required/P0 records; do not disable it to obtain a green build. The mobile workspace's empty unit suite is not native test coverage.

## Remaining work

Restore a fully passing CI/security baseline; close strict tenant-isolation design, per-property integration/vault configuration, deferred capture, printers, configurable allergens/retention, correlation and RTL gaps. Complete the additional partial catalogue features and obtain provider, infrastructure, accessibility, security and real-device acceptance. The [handoff](IMPLEMENTATION-STATUS.md) records findings including legacy development Compose drift, shallow readiness responses and logging redaction review.

**No production deployment or live payment was performed by this documentation work.**

## Repository map

```text
single/apps/{guest,staff,api,mobile}/  Four applications
single/packages/contracts/           Shared schemas and OpenAPI
single/config/                       Deployment, backup and monitoring
single/e2e/                          Browser and accessibility journeys
single/docs-capture/                 Isolated screenshot tooling
scripts/docs/                        Documentation generation/checks
.github/workflows/                   CI, release and evidence workflows
docs/                                Current guides and images
docs-evidence/                       Requirement register and provenance
docs-single/                         Original product specification
docs-saas/                           SaaS variant planning
```

The [specification reading order](docs-single/README.md) describes design intent, not current completion. This update does not add a public reuse licence.
