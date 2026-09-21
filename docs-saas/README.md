# Future HotelQR multi-property design record

> **Not an active product or supported deployment mode.** HotelQR currently ships as one
> hotel-owned installation. This directory preserves earlier multi-property research for a future
> architecture cycle; none of it creates a second administration plane in the current product.

This directory records a possible future consolidation path for many HotelQR properties in one
centrally operated cluster while retaining `propertyId` as an application tenant boundary.

## Supported trust boundary

One SaaS cluster serves **one hotel group or legal/operator trust domain**. Every property in its
database must have the configured `SAAS_GROUP_ID`; startup preflight rejects ungrouped properties
and properties from another group.

That restriction is deliberate. Payment, FIRS, PMS, identity, object-storage, and message-provider
settings are currently cluster-level configuration. Hosting unrelated legal operators in the same
cluster would risk sharing connector credentials or policy. Cross-group SaaS requires those
connectors and secrets to become group/property-scoped first; this variant does not claim it.

Within a group:

- staff role assignments reference a real property through a database foreign key;
- direct roles remain property/outlet scoped;
- a `group_admin` reaches only properties with the same non-null group ID as an assigned anchor;
- property listing and property creation apply the same group restriction;
- provisioning creates the first property and group administrator atomically.

## Historical prototype components

[`single/docker-compose.saas.yml`](../single/docker-compose.saas.yml) runs immutable API, guest, and
edge images. It intentionally does not run PostgreSQL, Valkey, or S3-compatible storage: production
operators must supply remotely managed or dedicated services with TLS, monitoring, backups, and
tested recovery.

Startup is ordered as follows:

```text
database migration -> tenant-boundary preflight -> replicated API -> replicated guest -> edge
```

The migration and preflight are one-shot gates. Application containers do not start if either
fails. The optional provisioning job depends on migrations but is operator-triggered.

## Historical prototype procedure (do not use for the current product)

1. Copy `single/saas.env.sample` to an operator-controlled `single/saas.env` and replace every
   placeholder from a vault or secret manager. Do not commit the resulting file.
2. Set the three image variables to release images pinned by digest.
3. Create the managed database, TLS Valkey endpoint, object bucket, DNS, and observability sink.
4. Apply migrations and provision the first property. Set `TENANT_ADMIN_ROLE=group_admin` only for
   the initial trusted group operator:

   ```sh
   cd single
   docker compose --env-file saas.env -f docker-compose.saas.yml run --rm migrate
   docker compose --env-file saas.env -f docker-compose.saas.yml --profile provision run --rm tenant-provision
   ```

5. Run the boundary gate, then start the service:

   ```sh
   docker compose --env-file saas.env -f docker-compose.saas.yml run --rm tenant-preflight
   docker compose --env-file saas.env -f docker-compose.saas.yml up -d
   ```

For another property in the same group, restore the safer default
`TENANT_ADMIN_ROLE=property_admin`, provide a new mobile code and administrator email, and run the
provisioning job again. A duplicate code/email fails without a partial property or user. Grant the
group-wide role only to staff who genuinely administer every property in the trust domain.

## Release and rollback

- Take a recoverable database snapshot and verify continuous WAL/archive health before migrations.
- Deploy to a staging group first; run migrations, preflight, health, guest order, staff workflow,
  settlement, receipt, and realtime checks.
- Promote exact tested image digests. Never replace a digest in place.
- Use start-first application updates only when schema compatibility permits mixed versions.
- Application rollback means restoring the prior digests. A migration-crossing database rollback
  requires the release-specific restore/replay plan and must be rehearsed; do not improvise a down
  migration against live data.
- Keep cluster-level provider credentials limited to the configured group and rotate them through
  the vault, not the compose file.

## Production evidence still required

The repository proves buildability, local PostgreSQL isolation behavior, migration applicability,
and compose configuration. It does **not** prove managed-service HA, backup/PITR recovery, Nigerian
provider certification, live identity interoperability, signed image provenance, load capacity, or
a production burn-in. Those remain release gates in
[`IMPLEMENTATION-STATUS.md`](../IMPLEMENTATION-STATUS.md) and the existing fleet runbooks.

The single-hotel deployment is the only current product. Reconsider this design only through a new
approved architecture, security, migration, and product-scope decision.

An eventual vendor-facing tenant/fleet console is a separate design concern; its security and
ownership boundary is documented in
[`15-future-fleet-control-plane.md`](15-future-fleet-control-plane.md). It is not enabled by the
current single-hotel application.
