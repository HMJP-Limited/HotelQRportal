# HotelQR implementation status

**Assessed:** 2026-08-31
**Roadmap baseline:** `docs-single/10-roadmap.md`, Draft v1.2

## Current position

The repository has locally usable **Phase 1 / Sprints M-1 through M-3 vertical slices** on top
of the Phase 0 product and fleet foundations. Real provider sandboxes, central services, a
remote supply-chain run, canary deployment, and Phase 0 exit evidence are still incomplete,
so this is not yet a production release.

### Verified locally

- pnpm/Turborepo workspace installs from the frozen lockfile and all four packages build.
- Formatting, ESLint, TypeScript, production-license policy, 35 API/contract unit tests,
  22 PostgreSQL-backed M-1/M-2 acceptance tests, and three mobile-Chromium browser journeys
  pass locally.
- The Prisma v1 schema validates and the advisory-locked one-shot migration applies to
  PostgreSQL 17 before application startup.
- The API, guest application, and staff application start under Docker Compose. Health,
  readiness, generated OpenAPI, signed QR exchange, server-rendered menu lookup, and the
  cookie-backed cart were exercised against the live stack.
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
- Git is initialized on `main` with a repository-wide ignore policy and a clean bootstrap
  commit; no remote is configured yet.
- Sprint M-1 now includes validated property/outlet/room/table/catalog contracts, versioned
  reviewed translations, structured allergens/dietary tags, property-time-zone dayparts,
  guest-bound menu/item reads, server-rendered EN/Pidgin guest UX, a working staff catalog
  screen, stable HMAC QR references, server-side rotation/revocation, and print-ready PDF
  cards for all four placement variants.
- Guest sessions use signed bearer cookies; QR issuance is rate-limited by both public
  reference and source IP through Valkey with a bounded process-local fallback. Database
  acceptance tests prove cross-property item-detail isolation, filters, localization, PDF
  output, and printed-URL survival after rotation.
- A mobile simulated-4G Lighthouse CI gate enforces the 2.5-second interactive/LCP target,
  the 80 KB HTML budget, accessibility, and transfer budgets. Anonymous Core Web Vitals are
  accepted by a rate-limited PII-free endpoint. The live SSR fixture returned 23 KB of HTML
  locally. Three production-mode Lighthouse runs scored 0.99–1.00 for performance and 1.00
  for accessibility, with LCP at 1.61–2.08 seconds, TTI at 1.78–2.08 seconds, zero CLS, and
  122–123 KB total transfer under the configured mobile profile.
- Playwright mobile-Chromium journeys pass for signed QR scan → menu → vegan filter →
  language switch → exact item detail and staff login → catalog workspace. The run exposed
  and closed a post-navigation hydration race in the language selector.
- Sprint M-2 now provides the complete guest item configuration → allergen hard-stop → cart
  → checkout → order → receipt journey. The PWA supports modifier limits, notes, quantity
  updates, checkout-level allergen re-acknowledgement, card/USSD/bank-transfer handoff,
  room-charge verification, cash on delivery, optional B2B/B2G buyer data, explicit SMS
  consent, payment-return polling, payment retry, order state, and FIRS receipt fields.
- Pricing uses integer minor units with exact half-up VAT/service-charge rules. Placement is
  serializable and idempotent with immutable item snapshots and append-only revision events;
  card tickets stay `cart_pending` and cannot reach KDS until a verified PSP capture promotes
  them to `placed`. Late failure webhooks cannot downgrade a captured payment.
- Paystack and Flutterwave hosted adapters implement provider initialization, exact amount
  conversion, raw-body webhook authentication, server-side transaction re-verification,
  reconciliation, and refund reservation. Contract tests exercise both providers without
  persisting the checkout email.
- Room charge uses an active-stay record with a keyed, non-reversible guest-name digest.
  B2B/B2G invoices pre-clear before an idempotent local-ledger folio post; provider failure
  holds the folio; an emergency release requires an audit-logged manager reason; checkout
  invalidates new verification immediately. Financial revisions preserve immutable invoice
  payloads and post only the outstanding folio delta for a later room tip.
- FIRS now has a deterministic local adapter and a concrete NIBSS NInvoiceX OAuth/IRN/UBL
  adapter, canonical payload hashing, exact VAT allocation, B2C completion reporting,
  B2B/B2G pre-clearance, retry/backoff/DLQ reconciliation, receipt gating, reference/QR
  rendering, manual retry, and audited clearance override. Provider sandbox/live modes fail
  closed on incomplete or non-HTTPS provisioning.
- Guest phone data is AES-256-GCM envelope-encrypted under a production-required independent
  key, never returned, and removed immediately on consent withdrawal. Consent history is
  append-only and the scheduled retention worker closes consent and purges expired ciphertext.
- Sprint M-3 runs Socket.IO in the Nest process with Valkey pub/sub fan-out and authenticated
  property/outlet rooms. Reconnect subscriptions replay persisted `OrderEvent` revisions;
  an atomic `kdsNotifiedAt` claim publishes each placed non-synthetic ticket once across cash,
  verified-card, webhook, and reconciliation paths. A live gate connected all 120/120 target
  guest sockets concurrently.
- The touch-first KDS route has audible-ready realtime hooks, ticket age, allergen/special-note
  emphasis, accept/preparing/ready controls, per-item done state, mandatory rejection reasons,
  captured-payment refund/folio reversal, 86 toggles, and outlet pause/resume. The runner route
  has a ready queue, atomic claim, claim-before-dispatch enforcement, on-the-way, and delivered.
- The guest tracker shows live status/ETA with reconnect fallback, runner-at-door state, and a
  VAPID Web Push opt-in. Termii delivery uses the current account-specific base URL and
  transactional DND route, decrypts a phone only after the latest consent record is checked,
  and fails closed when credentials are absent. A reusable live acceptance journey proves
  order.new → KDS → per-item revision → runner queue/claim → guest events → delivery at revision 7.

### Not complete

- Git has no remote. GitHub Actions therefore have not run remotely, no GHCR image has been
  published/scanned/attested, and Renovate has not been installed on a repository.
- The generated OpenAPI document covers core guest M-1/M-2, payment, room-stay, receipt, and
  FIRS reconciliation paths, but still does not cover the whole implemented controller surface.
- Paystack, Flutterwave, NIBSS NInvoiceX, Web Push, Termii, and external PMS connectors have
  not been exercised with hotel-owned sandbox/live credentials. The code paths must not be
  presented as provider-certified or live. This build intentionally accepts only
  `local_ledger` or `none` for PMS until an Opera/Mews connector can be verified against a
  real hotel/vendor environment.
- Hosted Paystack/Flutterwave public checkout is immediate-capture after server verification;
  it does not claim a true authorization-hold/deferred-capture feature unsupported by those
  hosted APIs. Provider-specific certification may require contract changes.
- The test suite now has PostgreSQL tenant-boundary coverage, three Playwright browser journeys,
  a 120-socket authenticated realtime load gate, an M-3 live lifecycle harness, and a Lighthouse
  accessibility/performance gate, but still has no DAST or full deployed canary order journey.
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

1. **Run the supply-chain path for real.** Add/push the real Git remote, protect `main` and
   the GitHub `production` environment, run CI (including the new M-1 integration and
   Lighthouse gates), publish a canary and a semver release, inspect the
   SBOM/Trivy/attestation outputs, and issue a read-only GHCR token for the canary host.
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
5. **Re-run Sprint M-1 on the remote supply-chain path.** Execute the committed Playwright
   and Lighthouse jobs on GitHub-hosted runners, extend the browser journey to QR PDF
   download, and attach reports to the canary evidence.
6. **Build Sprint M-4 locally while external onboarding proceeds.** Deliver the manager live
   board, approval-gated refund/void/comp, shift reports and analytics, OTel SDK exporters,
   security headers/CSP, DAST, verified DSAR erasure, and a repeatable full load profile.
7. **Continue launch-critical external work in parallel.** Select the canary hotel and licensed
   FIRS provider, begin FIRS MBS/TIN paperwork, obtain Paystack/Termii sandbox accounts, and
   confirm the hotel's PMS path. These dependencies determine the realistic M-2 date.

M-1 through M-3 are usable locally, but all provider-facing claims remain pre-production until
steps 1–4 have external evidence. Existing M-4 route scaffolding must not be represented as
provider-live or canary-ready before those gates pass.
