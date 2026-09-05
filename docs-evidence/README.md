# SRS evidence audit

The machine-readable evidence register is [`srs-evidence.json`](./srs-evidence.json). It covers all
166 requirement rows in `docs-single/12-srs.md`, including the four `NFR-L10N` rows and the three
human-bounded rows moved to Annex A.

Run the completeness audit with:

```sh
cd single
pnpm srs:audit
```

The normal CI command fails for missing/duplicate IDs, unknown statuses, or missing evidence paths.
`pnpm srs:release` additionally fails while any P0 or NFR is marked `implementation_gap` or
`pending_external`. The release command is intentionally red in this pre-production workspace.

Status meanings:

- `verified_local`: implementation plus local automated/configuration evidence exists; this is not
  a live-provider or production claim.
- `implementation_gap`: code or an operator surface required by the SRS is missing or partial.
- `pending_external`: the repository side exists, but live, provider, human-review, or operational
  evidence cannot be produced in this workspace.
- `not_applicable`: the SRS row itself says the measure moved to Annex A.

## Implementation findings, in delivery order

| Requirement | Concrete finding                                                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `FR-PA-003` | Hosted PSP verification records immediate capture. There is no provider authorization ledger state or delivery-triggered capture path. |

Security and tenant-boundary findings precede feature expansion. The audit already found and closed
a cross-group staff-directory leak in commit `9a037ab`; future status changes require changing the
evidence record only after the corresponding implementation and test land.

## Closed findings

- `FR-KT-008`: enabled Epson/Star properties receive one durable print job per eligible order.
  The renderer produces immutable, hashed ESC/POS bytes with destination, modifiers, prominent
  allergens, and instructions; the HTTPS gateway receives a stable idempotency key and only a
  managed credential reference. A five-second worker catches newly paid/scheduled releases,
  retries to DLQ, and excludes synthetic orders. KDS staff can see state, retry, or invoke browser
  print. Unit and PostgreSQL tests prove control-byte safety, idempotency, retry-byte identity,
  outage recovery, and synthetic exclusion.
- `FR-AC-009`, `FR-FE-010`, `FR-FE-011`: property admins have a tenant-scoped Integrations
  surface for PMS, PSP, ESC/POS printer, and FIRS provider/mode/schedule settings. Contracts
  accept only managed-vault references, audit records mask those references, PSP selection is
  resolved per order/provider, and PMS availability is property-specific. FIRS resolves mode and
  TIN per order; Disabled is prominent in the UI and blocks both new and already queued
  transmissions, while a sandbox property continues end to end. PostgreSQL tests prove two
  properties can use different modes without leakage.
- `NFR-COMP-006`: property admins configure bounded retention independently for six record
  classes. Phone and proof expiry consume that policy; hourly workers remove expired contact,
  proof, abandoned-cart, and push-subscription data. An idempotent annual worker exports complete
  non-synthetic financial records as encrypted gzip JSON to an S3 Object Lock bucket, persists
  SHA-256/size/retention metadata, and catches up the previous year on startup. PostgreSQL tests
  verify expiry tightening, operational purges, archive content, retention date, integrity, and
  replay safety.
- `NFR-COMP-002`: each property persists a complete EU-14 or US-9 preset, or a reviewed
  custom allergen set. Shared contracts and PostgreSQL constraints validate the presets;
  catalog mutations reject out-of-policy tags and policy narrowing while excluded tags are
  still in use. The staff editor and guest menu/filter both consume the property policy, with
  contract and PostgreSQL integration coverage.
- `NFR-DESIGN-002`: authenticated staff, guest, mobile, and Socket.IO flows establish an
  async property scope. The tenant-aware Prisma client intersects direct and relation-owned reads,
  updates, and deletes with the authorized property set and rejects cross-property creates or
  property reassignment. PostgreSQL tests exercise all mapped models, unique queries, mutations,
  group-admin expansion, property creation, and JWT-to-ORM activation.
- `NFR-MAINT-003`: a validated correlation ID now drives Fastify request IDs, structured request
  logs, response headers, asynchronous application context, Socket.IO messages, BullMQ job metadata,
  and outbound OIDC, PSP, FIRS, SMS, Web Push, and webhook delivery calls. Unit tests cover context
  isolation and boundary propagation; live bootstrap proves one identifier is shared by the request
  log and response and that unsafe inbound values are replaced.
- `NFR-L10N-004`: shared locale-direction resolution drives server-rendered guest `lang`/`dir`
  attributes and live guest/staff locale changes. Staff exposes Arabic as an RTL locale; guest item
  navigation and both applications' CSS use direction-aware arrows, alignment, edges, and spacing.
  Contract tests cover base and region-qualified RTL language tags.
- `NFR-SEC-005`: privileged password sessions require encrypted TOTP enrollment and every login;
  privileged OIDC sessions require an upstream `amr` MFA assertion. MFA assurance is preserved across
  rotating refresh-token families. Unit and PostgreSQL integration tests cover enrollment, encryption,
  login enforcement, SSO assurance, and refresh.
- `NFR-SEC-006`: refund, void, and comp operations at or above the configured approval threshold require
  a fresh, user-bound TOTP proof that expires after five minutes. The staff client performs the step-up
  and safely retries the original request; manager integration tests prove the server-side denial path.
- `NFR-SEC-013`: PostgreSQL triggers reject every update, delete, and truncate of `audit_logs`.
  Privacy erasure now appends its decision instead of rewriting prior evidence; integration tests prove
  inserts remain possible while all three destructive mutation forms fail at the database boundary.
- `FR-AC-011`: property and group administrators have a role- and property-scoped audit API plus a
  staff viewer with actor, action, target, time-range, and bounded pagination filters. Contract and
  PostgreSQL integration tests cover invalid ranges, tenant filtering, and newest-first results.
- `NFR-SEC-008`: the global application limiter keys valid staff access tokens by verified subject
  and all other traffic by source IP; credential and MFA routes have tighter blocking budgets, while
  QR exchange retains independent token/network counters. Breaches emit pseudonymous structured
  security events backed by deployable Loki alert rules, with unit and live-bootstrap verification.
- `NFR-SEC-009`: Next.js emits SHA-384 integrity attributes for guest scripts, while a deterministic
  staff post-build step hashes emitted JavaScript/CSS, injects matching attributes, and provides a
  tamper-detection check. The normal build and CI exercise this alongside the existing CSP, HSTS,
  secure headers, content-hashed chunks, and TLS-only production edge policy.
- `NFR-SEC-004`: staff refresh credentials are random opaque tokens stored only as hashes,
  single-use rotated in PostgreSQL, family-revoked on reuse or logout, and rejected for inactive
  users. Integration tests prove rotation, replay detection, family revocation, and logout.

## External gates

The 12 `pending_external` rows cover monthly availability observation, backup/PITR and host-loss
recovery drills, a real vault, hosted SAST/DAST/container/SBOM evidence, third-party penetration
testing, human-reviewed allergen translations, provider-controlled 3-D Secure, deployed data
residency, licensed FIRS certification/current-schema confirmation, the trusted hourly synthetic
journey, and a quarterly restore drill. These cannot honestly be marked complete without a Git
remote, central services, provider credentials, and a real canary property.
