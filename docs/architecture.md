# Current architecture

[Overview](../README.md) · [API inventory](api-route-inventory.md)

![Current topology](images/architecture.svg)

## Runtime and deployment

Four applications and one shared-contract package live in the monorepo. Default `single/docker-compose.yml` deploys API, guest and edge application-facing services. Staff compiles into static assets served by Caddy. PostgreSQL and Valkey are private dependencies. Migration and first-admin bootstrap are one-shot services before API startup. The native rewards client is not another Compose daemon.

The API serves REST and Socket.IO. `WorkersModule` registers BullMQ processors inside that process for reconciliation, PMS/FIRS, privacy and public webhook work. There is no separate default worker entry point or worker dashboard. Separating workers is future operational work.

Local application ports are 3000/3001/3002. Production entry is Caddy on 80/443; internal service ports are not public endpoints. Read the committed Caddyfile and Compose configuration for authoritative routing/headers. Older monolithic fleet prose is design history where it conflicts with these files.

## Trust boundaries

Signed QR references resolve server-side into property/outlet/destination context. Guest sessions scope menu/cart/order access. The API owns monetary calculations, snapshots, idempotency and state transitions. Staff JWT and role guards check resource scope. Those guards do not satisfy the outstanding strict ORM tenant-middleware/RLS design requirement.

Hosted payment returns are not settlement proof. Authenticated callbacks/reconciliation establish payment state. Queued PMS/FIRS work preserves retries and failure state; adapter code is not vendor certification. External booking, storage, providers and physical printers need their own acceptance evidence.

The guest offline cache is read-only and must not store private API, checkout or order responses. Kitchen offline-action replay is a separate limited workflow, not a promise that an entire hotel operates during every outage.

## Contracts, data and observability

Shared Zod/OpenAPI contracts live in `single/packages/contracts/src`. The live endpoint is `/openapi.json`; no Swagger UI exists. Prisma schema/migrations define persistence. Money uses integer minor units; configured tax treatment is not a legal opinion.

Audit mutation protections exist, but access restrictions, protected backups and retention/recovery controls remain necessary. `/health/ready` currently returns a fixed response rather than probing database/cache dependencies. The logger configuration also needs production redaction review: fixture logs included request authorization headers. Treat diagnostics as sensitive and never commit raw logs.

SVG diagrams are editable explanatory graphics, not fabricated screenshots. Screenshot provenance is in the [manifest](../docs-evidence/screenshot-manifest.json).
