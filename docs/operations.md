# Operations and deployment acceptance

[Overview](../README.md) · [Current blockers](../IMPLEMENTATION-STATUS.md) · [Setup](getting-started.md)

## Configuration and startup

Use `single/hotel.env.sample` and the current Compose/Caddy configuration as the starting point. Supply independent signing secrets, a stable 32-byte base64 MFA encryption key, an appropriately protected administrator bootstrap secret and private database/cache endpoints. Never deploy documentation fixture values. Bootstrap is idempotent, not a password reset mechanism.

PostgreSQL readiness precedes migrations and first-admin bootstrap; API also needs Valkey. Guest and edge follow the application dependencies. Render and review Compose for the target environment before provisioning. The legacy development composition is not a verified alternative while it references a retired service.

Apply TLS, restrict management endpoints and keep PostgreSQL/Valkey private. Preserve guest session, resource-scope, MFA, callback signature and audit controls. Back up encrypted MFA data and keys through separate controlled procedures. Do not resolve a setup problem by disabling authentication or bypassing tenant checks.

### API container packaging

The API image also runs the one-shot migration job, so `prisma` is a runtime dependency.
After `pnpm deploy --prod`, generate Prisma's client again inside the deployed package;
the workspace's generated client is not reliably preserved by the deployment copy.
The Docker build constructs and disconnects a client without opening a database connection
to catch missing generated artifacts before startup. Verify the migration and bootstrap
containers exit successfully, then check API/database/cache health and portal routes.

## Release gates

Application builds and fixture screenshots do not certify Paystack/Flutterwave settlement, SMS/Web Push, PMS, FIRS, S3 storage or an identity provider. Record each provider's sandbox and live acceptance, callback/retry/reconciliation evidence, onboarding scope and rollback procedure. No public tax/security compliance claim follows merely from a schema or setting.

Complete per-property integration administration/vaults, deferred capture, printer hardware, allergen/retention configuration and the other required gaps before advertising their completion. Hosted payment reduces direct card handling but is not an independent PCI assessment.

## Monitoring, logging and recovery

`/health` reports the API process. `/health/ready` currently returns fixed readiness rather than dependency checks; add database/cache-aware acceptance before relying on it for failover. OTel/fleet configuration exists, but end-to-end correlation and live alert evidence remain incomplete.

**Logging finding:** the reviewed fixture API logs included request authorization headers under the current logger configuration. Redaction of credentials, cookies, signed URLs and other sensitive fields requires a dedicated implementation/test pass before production. Never commit raw request logs, database dumps or browser authentication traces. Treat diagnostic artifacts as sensitive even when private; the screenshot workflow uses disposable keys/data only.

Backup/WAL/PITR configuration is not a successful restore. Demonstrate restore into an isolated environment, key recovery, integrity, audited access, retention and measured RPO/RTO. Validate timeouts, provider outages, queue retries/dead letters and controlled service recovery.

## CI and repository settings

Historical run `35576985951` failed the flaky MFA tamper assertion and password-only staff journeys. CodeQL reached upload but reported code scanning disabled for this private repository. Enable the appropriate repository capability; do not skip SAST or label an upload failure a clean scan. Downstream Trivy/ZAP/performance gates need their own actual results. A dependency audit threshold passing does not mean zero lower-severity advisories.

## Troubleshooting

For staff/owner edge changes, run `node single/scripts/portal-route-smoke.mjs` inside the
application network, or pass public portal origins as arguments. The Caddy `handle @api`
blocks must remain separate from the frontend `handle` fallback. Otherwise directive ordering
can rewrite `/api/*` to `/index.html`, returning HTML 200 instead of JSON/authentication errors.
The smoke check also verifies that anonymous owner API access is still rejected, and that bad
login payloads reach validation. It uses no account credentials and creates no accounts.

| Symptom | Check |
|---|---|
| Menu rejects direct visit | Open the signed seed/QR URL to create a session |
| Staff preview cannot reach API | Export `API_URL`; use matching hostname/port |
| Password accepted but no dashboard | Complete enrollment/TOTP; preserve MFA key |
| KDS/runner shows no data or 403 | Inspect response and scoped operational role, not only navigation access |
| Changed bootstrap password has no effect | Bootstrap does not replace an existing active admin |
| Fixed ready response during dependency outage | Current readiness limitation; inspect database/cache directly |
| CodeQL upload fails | Repository code-scanning capability/settings, not application compilation |

No production deployment, live provider transaction or infrastructure mutation was performed by this documentation update.
