# HotelQR implementation status

**Assessed:** 2026-08-30
**Roadmap baseline:** `docs-single/10-roadmap.md`, Draft v1.2

## Current position

The repository is in **Phase 0 — Foundations**. The local product foundation and the
version-controlled fleet templates are now present and locally validated; real central
services, a canary deployment, and Phase 0 exit evidence are still incomplete. Some Phase 1
API routes are scaffolded ahead of schedule and are not evidence that the corresponding MVP
feature is production-ready.

### Verified locally

- pnpm/Turborepo workspace installs from the frozen lockfile and all four packages build.
- Formatting, ESLint, TypeScript, production-license policy, and the current 10 unit and
  contract tests pass.
- The Prisma v1 schema validates and the advisory-locked one-shot migration applies to
  PostgreSQL 17 before application startup.
- The API, guest shell, and staff shell start under Docker Compose. Health, readiness,
  generated OpenAPI, QR-token exchange, menu lookup, and cookie-backed cart creation were
  exercised against the live stack.
- Unauthenticated admin and guest-cart access is rejected. Staff JWT, role/scope guards,
  guest-session ownership checks, password hashing, QR token hashing, webhook signature
  rejection, and authenticated Socket.IO room joins are implemented.
- A production Compose/Caddy template, generated-secret provisioning script, local WAL
  archive volume, and migration startup gate are present.
- A release workflow builds five multi-architecture GHCR images, generates SPDX SBOMs,
  blocks fixable High/Critical vulnerabilities, uploads SARIF when supported, and creates
  registry attestations. A separate, approval-ready workflow promotes existing semver
  manifests to `stable-1` without rebuilding them.
- The fleet overlay adds fail-fast configuration validation, checksum-verified WAL-G 3.0.9,
  continuous encrypted WAL shipping, nightly physical and logical backups, tagged retention
  copies, pinned Diun/Portainer/OTel images, and an Edge Agent bootstrap.
- The OTel collector configuration validates with edge PII redaction. The five-minute
  readiness → QR exchange → menu probe completed against the live local API in 142 ms and
  its temporary database records were removed.
- Base/backup and synthetic images build locally; valid and invalid backup configurations,
  the merged Compose model, shell/JSON syntax, workflow syntax, and OTel configuration were
  exercised locally.

### Not complete

- There is no Git metadata in this checkout. The GitHub Actions workflows therefore have
  not run remotely, no GHCR image has been published/scanned/attested, and Renovate has not
  been installed on a repository.
- The generated OpenAPI document covers only the five contract-registered paths, not the
  whole implemented controller surface.
- Guest and staff applications are shells. Admin catalog CRUD screens, SSR menu UX,
  dietary/allergen filtering UI, print-ready QR PDFs, and the 2.5-second 4G budget are not
  delivered.
- Paystack, Flutterwave, FIRS, Web Push, and some PMS operations remain sandbox or local
  adapters. They must not be presented as live integrations. Termii has not been exercised
  with a real account.
- The SMS consent path still writes the phone value directly to `notifyPhoneEnc`; envelope
  encryption, key rotation, redacted logging, and the retention deletion worker must be
  implemented and tested before collecting a real guest phone number.
- PSP webhooks are not yet wired to the provider's raw request bytes, and payment actions do
  not yet meet the complete retry/idempotency contract. Treat the current payment routes as
  scaffolding only.
- The test suite has no browser E2E, database isolation/tenant-boundary suite, WebSocket
  load test, accessibility audit, DAST, or full canary order journey.
- The fleet configuration has not contacted a real Diun webhook, Portainer server, GHCR
  private package, KMS key, backup bucket, or telemetry sink. The logical/base backup paths
  have not uploaded to object storage and no point-in-time restore drill has been recorded.
- The OTel edge collector is ready to receive telemetry, but the API/worker processes do not
  yet initialize OTel SDK exporters and no central dashboards/alerts exist. The collector
  configuration alone is not end-to-end observability.
- The five-minute probe does not place an order, but QR exchange creates a guest-session
  row. The hourly full journey remains deliberately disabled because the public order
  contract cannot safely mark a trusted synthetic order. It must not be enabled until KDS,
  printer, PMS, FIRS, and analytics suppression is proven.
- Portainer Edge enrollment is configured, but the control plane is not deployed. Current
  Portainer documentation confirms that ordinary stack webhooks do not work through Edge
  Agents; the runbook now uses the central Edge Stack GitOps webhook/API instead.
- A canary VPS/property, secrets vault, central backup bucket, telemetry sink, and provider
  credentials/contracts are external prerequisites and are not configured here.

## Ordered next work

1. **Run the supply-chain path for real.** Initialize/push the repository, protect `main`
   and the GitHub `production` environment, run CI, publish a canary and a semver release,
   inspect the SBOM/Trivy/attestation outputs, and issue a read-only GHCR token for the
   canary host.
2. **Provision the central non-production dependencies.** Create the encrypted/versioned
   backup bucket and KMS policy, Portainer 2.39 LTS control plane/Edge environment, Diun
   receiver, and OTLP sink. Provision a dedicated canary QR and replace every rejected
   `hotel.env` placeholder from the vault.
3. **Collect recovery and deployment evidence.** Deploy the canary with the fleet overlay,
   prove continuous WAL arrival and a scheduled dump, perform the documented point-in-time
   restore drill, then rehearse migration gating and rollback to the previous immutable
   image. Record RPO/RTO and rollback evidence.
4. **Close the monitoring gap.** Initialize OTel in API/worker code, build per-hotel
   dashboards/alerts, and prove redaction at the central sink. Add the trusted hourly
   synthetic order path only with end-to-end `isSynthetic` suppression tests.
5. **Deliver Sprint M-1 as one vertical slice.** Property/outlet/menu administration → QR
   generation/PDF → signed guest session → localized SSR menu/item detail, with
   tenant-boundary integration tests and a measured 4G performance budget.
6. **Start launch-critical external work in parallel.** Select the canary hotel and licensed
   FIRS provider, begin FIRS MBS/TIN paperwork, obtain Paystack/Termii sandbox accounts, and
   confirm the hotel's PMS path. These dependencies determine the realistic M-2 date.

Do not start broad M-2/M-3 feature work until steps 1–4 have evidence and the M-1 vertical
slice is usable end to end. The existing later-phase route scaffolding should be hardened
only when its roadmap sprint is active.
