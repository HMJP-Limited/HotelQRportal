# API, realtime and processors

NestJS 11 / Fastify 5 / Prisma 5, backed by PostgreSQL 17 and Valkey 8. Owns sessions, authentication/MFA, scoped authorization, catalog, pricing/cart, order transitions, integrations, finance, privacy, loyalty, audit, Socket.IO and BullMQ processors.

![Live API health response](../../../docs/images/screenshots/api-health.png)

From `single/`: `pnpm --filter @hotelqr/api build`, migrate with `pnpm --filter @hotelqr/api exec prisma migrate deploy`, then `pnpm --filter @hotelqr/api start` (port 3001). Seed/bootstrap instructions are in setup. Workers share the API process by default, not a separate graphical service.

Live contracts: `/openapi.json`, not Swagger UI. `/health/ready` currently gives fixed readiness, not a dependency probe. Provider adapters require independent acceptance. Review logging redaction before production.

[Setup](../../../docs/getting-started.md) · [Routes](../../../docs/api-route-inventory.md) · [Operations](../../../docs/operations.md) · [All features/progress](../../../README.md)
