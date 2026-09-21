# HotelQR implementation status

**Assessed:** 2026-09-21

**Roadmap baseline:** `docs-single/10-roadmap.md`, Draft v1.2

## Current position

Phase 0 product/fleet foundations and the Phase 1 M-1 through M-4 application slices are
implemented and proven locally. Phase 2/v1 is in progress: its guest retention/service,
promotion, KDS resilience, runner-guidance, staff scheduling/analytics, brand theming,
display-currency, enterprise-identity, and public-webhook foundations are implemented. Phase 3/v2
now includes all listed single-hotel application slices. This is still a pre-production build:
provider certification, central fleet services, a real canary property, and the release/rollback
evidence that depends on those systems remain external launch gates. Phase 3/v2 remains in
progress until that external evidence is complete.

The dedicated Super Admin Portal is the single hotel's owner command centre. It authenticates the
same `group_admin` hotel identity used by hotel RBAC, requires MFA, exposes no tenant selector, and
provides whole-hotel operations, staff, finance, configuration, integration, and audit views. On an
empty deployment, its `/setup` route uses a protected deployment token and PostgreSQL advisory lock
to create exactly one first Hotel Super Admin and audit record. That role owns every subsequent
staff invitation, scope, recovery, suspension, and offboarding decision. The Staff Portal hands an
unclaimed deployment to this owner setup instead of registering an owner itself.

Experimental vendor tenant/fleet-control source, migration, and database models were removed and
are absent from the active API, OpenAPI contract, single-hotel deployment configuration, and
product claim. Multi-tenant/fleet work remains a future design under `docs-saas/`.

## Verified locally

### Build and acceptance gates

- Frozen pnpm install, formatting, ESLint, TypeScript, all nine production builds, OpenAPI
  generation, production-license policy, and the production-dependency audit pass with no known
  vulnerabilities.
- 83 API unit tests, 17 shared-contract tests, 2 guest unit tests, 4 staff unit tests, 2 owner
  portal unit tests, and 94 PostgreSQL-backed acceptance tests pass.
- All 45 migrations apply in order to an empty PostgreSQL 17 database. The restaurant operations
  acceptance slice also passes independently on a disposable clean database.
- Ten mobile-Chromium journeys pass: QR/menu/filter/language/detail, offline menu recovery, cart/cash checkout/PDF receipt,
  staff login/catalog, persisted staff language and safe SSO callback handling, KDS offline replay,
  manager scheduling/analytics, public WCAG checks, and authenticated WCAG checks across Catalog,
  Kitchen, Runner, Manager, and Privacy.
- Three production-mode Lighthouse runs pass the configured 4G performance, 2.5-second TTI/LCP,
  accessibility, image, document, script, and total-transfer budgets.
- The complete edge image builds from a clean Docker context. Its custom Caddy binary validates
  with pinned Coraza/OWASP CRS and rate-limit modules. A local ZAP passive baseline reports zero
  configured failures; CSP, HSTS, clickjacking, content-type, server-leak, and permissions checks
  pass.

### Phase 0 and fleet foundations

- The Compose topology uses an advisory-locked one-shot migration gate, PostgreSQL 17, Valkey,
  per-hotel environment configuration, Caddy, encrypted backup/WAL tooling, Diun, Portainer Edge,
  and read-only/full synthetic boundaries.
- Release workflows build multi-architecture GHCR images, create SPDX SBOMs and attestations,
  scan with Trivy, run CodeQL/SCA/DAST, and promote an already-built semver manifest through the
  canary/stable tracks.
- The OTel collector scrubs PII on export. API/worker startup now initializes the Node OTel SDK
  before application modules and supports OTLP HTTP traces and metrics with hotel/service labels.
- Provisioning validates real domains, approved immutable image tracks, independently generated
  secrets, FIRS/PSP/SMS configuration, VAPID, encrypted backups, and fleet control credentials.
- A deterministic fleet runner plans canary, first-five, 25%, and 100% cohorts while always excluding
  pinned hotels. Mutating rollout/rollback requires an exact typed confirmation and environment-held
  token, checks pre-deploy health, waits for the migration-gated API to report the target immutable
  version, stops on failure, and writes mode-0600 evidence for captain review.

### Sprint M-1 — catalog and QR menu

- Property/outlet/room/table/catalog CRUD, versioned reviewed translations, structured allergens
  and dietary tags, property-time-zone dayparts, stable HMAC QR references, server-side
  rotation/revocation, and print-ready QR PDFs are implemented.
- Signed guest sessions bind menu/item access to the resolved outlet. Valkey counters limit both a
  QR reference and source network while preserving the 200-concurrent-session launch target.
- The EN/Pidgin SSR guest menu supports filters, language switching, item details, and performance
  telemetry without guest PII.

### Sprint M-2 — commerce, settlement, PMS, and FIRS

- Modifier/note cart flows, allergen hard stops, integer-minor-unit pricing, tax-inclusive VAT
  disclosure, service charge, scheduled placement data, idempotency, immutable snapshots, and
  append-only revisions are implemented.
- Paystack and Flutterwave hosted adapters implement signed webhooks, server-side verification,
  reconciliation, and refunds. Room charge verifies an active stay and posts an idempotent local
  folio. Serializable order creation now retries PostgreSQL write conflicts under bursts.
- The FIRS provider interface includes a deterministic local adapter and NIBSS NInvoiceX
  OAuth/IRN/UBL adapter, B2C reporting, B2B/B2G clearance gates, retry/DLQ/reconciliation, audited
  override, immutable invoice payloads, and receipt QR/reference rendering.
- SMS consent is append-only; phone data is AES-256-GCM encrypted, immediately removed on
  withdrawal, and deleted by the retention worker.

### Sprint M-3 — realtime kitchen and runner

- Socket.IO uses Valkey fan-out and authenticated property/outlet rooms. A reconnecting client can
  replay persisted revisions; synthetic tickets are suppressed; Nest shutdown releases Socket.IO
  servers and Valkey clients through the adapter lifecycle.
- KDS supports accept/preparing/ready, per-item completion, rejection reasons, payment/folio
  reversal, allergen/note emphasis, audible realtime updates, 86 toggles, and outlet pause.
- Runner supports queue, atomic claim, on-the-way, delivered, guest status/ETA, Web Push, Termii,
  and tip-after-delivery. The live lifecycle reaches revision 7.
- A k6 acceptance run authenticated and held 120/120 staff WebSockets for 60 seconds with 100% of
  checks passing and 472 ms connection p95.

### Sprint M-4 — management, privacy, and hardening

- The manager live board exposes SLA breaches and realtime changes. Refund/void/comp requests are
  idempotent, reasoned, audited, dual-controlled above a configurable threshold, and reconciled if
  a provider side effect fails. Shift reports include gross/refund/net, AOV, void/comp rates,
  delivery p50/p95, top items, and peak hours in the property time zone.
- The privacy workspace provides a property-scoped consent register, staff DSAR export without
  password/MFA/PSP secrets, and confirmed erasure that disables access and pseudonymizes related
  operational/audit records without destroying retained financial records.
- Edge hardening includes OWASP CRS, 2 MiB request limits, capacity-aware general and sensitive
  rate zones, CSP/HSTS/COOP/CORP/permissions/frame/content-type headers, and origin header removal.
- Automated WCAG A/AA scans cover the guest menu, staff login, manager, and privacy screens. The
  audit fixed mobile navigation target overlap and insufficient muted-text contrast.
- Reproducible k6 profiles cover 200 simultaneous QR/menu sessions, 120 authenticated sockets, and
  a sustained 200 orders/hour. The 200-session run completed 400 HTTP requests with zero failures
  and 1.98-second aggregate p95 in the local dev stack; an 18× order-rate smoke passed.

### Phase 2/v1 — completed application slices

- Scheduled orders persist release times and stay out of KDS until release. Guests can repeat an
  immutable prior order through current catalog/allergen checks, request service or a bill with
  section routing and atomic staff claim, receive ready push notifications, and submit a
  post-delivery rating.
- Property-time-zone promotions support recurring and absolute windows, including overnight
  windows and deterministic overlap resolution. Effective pricing is shared by menu, cart, and
  order placement; same-outlet upsell/cross-sell recommendations are managed from the catalog.
- KDS tickets auto-route to general/hot/cold/bar/pastry stations. Bounded daypart overrides expire
  automatically, while browser-local offline actions replay deterministically and idempotently
  after reconnect/resync.
- Runner tickets include room floor/wing, section, written directions, and optional map links.
  Missing/substituted delivery resolutions are durable and replay-safe; substitutes require an
  explicit allergen acknowledgement and immutable snapshot, while missing items revise the order
  financials and trigger idempotent card refunds or folio reversal/reposting.
- Staff scheduling enforces active role/outlet scope, 15-minute to 24-hour bounds, and serializable
  non-overlap under concurrent writes. Cancellation retains audit evidence. The manager analytics
  dashboard reports property/outlet revenue, AOV, item and peak-hour performance, payment mix,
  ratings, cart conversion/abandonment, and recommendation attachment while excluding synthetic
  traffic.
- Property admins can configure accessible guest brand colours, HTTP(S) logo/hero assets, and
  audited display rates. Guest sessions infer or persist an enabled display currency, render it
  consistently from menu through receipt, and disclose that settlement remains in the immutable
  base currency. Existing orders also prevent a base-currency change.
- Group IT can configure a fail-closed OIDC authorization-code flow with PKCE, server-held state,
  verified-email/domain policy, one-time HotelQR token exchange, account linking, and optional
  least-privilege JIT provisioning. Bearer-protected, property-scoped SCIM user create/list/get/
  replace/patch/deactivate operations retain IdP external IDs and audit lifecycle changes. The
  staff shell, login, and operational route headings, controls, guidance, states, and accessibility
  attributes now persistently switch between English, Nigerian Pidgin, and French. Typed shell keys
  remain the pattern for new screens; the compatibility boundary covers existing dynamic routes.
- Property admins can create, disable, rotate, inspect, replay, and delete versioned public webhook
  subscriptions without re-exposing stored secrets. Order, payment, and PMS changes enter a durable
  outbox in the same database transaction, then deliver asynchronously with HMAC-SHA256 signatures,
  exponential retry, and a queryable dead-letter state. HTTPS-only targets are DNS-checked and pinned
  to the validated public address during connection to prevent private-network access and DNS rebinding.
- The guest app installs as a PWA and warms the currently rendered menu plus hashed static assets for
  read-only offline use. A new QR scan clears the prior menu snapshot, while carts, checkout, orders,
  APIs, and receipts are never placed in Cache Storage. Eligible receipts can be downloaded as
  self-contained PDFs through the same payment and FIRS clearance gates as the HTML receipt.

### Phase 3/v2 — completed application slices

- Card orders can be settled sequentially across up to ten hosted payment parts. Every part is
  independently idempotent and provider-verified; the kitchen sees the order only after captured
  net tender covers the total. Guests see captured and outstanding amounts and can resume the next
  payment from the order screen.
- Property-scoped loyalty accounts use scrypt-protected PINs, an immutable points ledger, atomic
  balance reservation, configurable integer point valuation and earn rate, idempotent reasoned
  admin adjustments, and one-time delivery awards. Redemption is represented as captured tender,
  so points can fund all or part of checkout without mutating prices, tax, or receipt totals.
- The Expo/React Native rewards app uses stable SDK 57 and produces a real Android Hermes bundle.
  Guests sign in with a public hotel code and membership credentials; the PIN is exchanged once for
  a random, revocable, expiring session whose token is hashed in PostgreSQL and stored only in the
  device secure store. The native surface shows current value and recent ledger activity, refreshes
  safely, revokes on sign-out, and hands ordering to the property's guest experience. Expo Doctor
  passes all checks; signed store binaries remain an external credential gate.
- Property admins can configure an HTTPS PMS or booking-engine reservation destination without
  turning HotelQR into a reservation/check-in system. Authenticated QR guests and native members
  receive the destination only when they choose the handoff. Aggregate events retain property,
  source, and time—but no guest, member, session, room, or booking details—and the manager analytics
  range reports total QR/native handoffs.
- The no-app guest menu now opens durable housekeeping, towel, concierge, spa, waiter, and bill
  requests from the same QR session. Structured quantity, details, and preferred spa time flow
  through the existing section-routed, atomically claimed realtime queue and remain visible to
  assigned staff through completion.
- Runner queues now calculate a deterministic floor/section route and balance unclaimed stops
  across the runners whose shifts are active, while keeping claimed work first. Optional proof
  photos upload directly to per-hotel S3-compatible storage through ten-minute signed URLs, are
  confirmed only after server-side content type and exact-size verification, and are deleted by a
  retryable retention worker without storing photo bytes in PostgreSQL.
- Guests and kitchen staff can exchange order-scoped allergy clarifications while the order is in
  the active kitchen workflow. Messages are append-only, ownership/role scoped, capped, returned
  without polymorphic sender IDs, and broadcast only to the order's authenticated guest room and
  outlet kitchen room; history remains readable after the channel closes.
- Property administrators can extract versioned, opaque-cursor pages for order events, payments,
  service requests, and loyalty entries under at-least-once warehouse semantics. The export is
  audited and explicitly omits guest/session/location free text, buyer/member identity, staff IDs,
  credentials, idempotency material, and provider references/raw payloads.
- The released application remains one hotel-owned installation. Historical group-isolation and
  deployment prototypes are not an active or supported product mode; the future design record is
  isolated under `docs-saas/` and must undergo a separate architecture and security review before
  any implementation is revived.
- Staff access tokens remain short-lived, while refresh credentials are random opaque values stored
  only as hashes. Refresh is single-use and atomic; reuse or logout revokes the whole token family,
  inactive users cannot refresh, and the staff client persists each rotated replacement.
- Staff authentication now ships as four independently selectable 2026 design systems: Passkey
  Aura, Shift Scan, Single Prompt, and Workspace Ready. The selected theme is delivered at runtime,
  while review-only query overrides allow all four to be evaluated without separate builds.
- Discoverable passkeys use server-held, hash-only, five-minute, one-use challenges with exact
  origin/RP verification and required user verification. Staff manage their own credentials from a
  dedicated Security workspace. Optional shared-terminal badges combine a one-time-disclosed
  256-bit QR secret with a separately scrypt-hashed PIN, immediate revocation, expiry, scoped admin
  issuance, and additional TOTP for privileged roles.
- Staff lifecycle management now provides scoped invitations, activation, employment profiles,
  role/status maintenance, administrator recovery, last-admin continuity, immediate session
  revocation, and an admin-only Team workspace. Refresh credentials are host-only Secure HttpOnly
  cookies; access tokens are tab scoped; sensitive headers are redacted from structured logs.
- Authenticator enrollment discloses ten one-time, hash-only recovery codes once. Per-account and
  per-badge failure state enforces a durable five-attempt/15-minute lockout without storing staff
  email or credential material. The Security workspace supports password change, active-session
  review, and immediate sign-out across all devices.
- A database-backed authentication version is embedded in staff access JWTs and compared with the
  current user on every protected request. Password/reset, MFA reset, suspension, and session
  revocation now invalidate access JWTs immediately as well as revoking opaque refresh families.
- Restaurant operations now include three independent Expo apps for waiter, kitchen, and bar with
  exact-role mobile authentication, rotating SecureStore sessions, foreground/poll refresh, and an
  encrypted offline mutation queue. Waiters receive active tables, payment state, guest requests,
  table transfer, and delivery handoff; kitchen and bar receive station-appropriate KDS actions.
- Property administrators now manage translated category hierarchy and assign dishes to guest menu
  navigation. Table metadata is editable; concurrent table merging is protected by a database
  uniqueness rule, splitting preserves membership history, and active order transfers append
  database-protected location evidence.
- The Finance workspace now implements expense categories, suppliers, draft/submission/independent
  approval and void workflows, recurring generation, scoped budgets, revenue/COGS/margin/expense
  reporting, and business-day cash opening, movements, tender count, expected cash, variance, and
  close. Staff controls include draft edits, approved-expense voiding, category/supplier lifecycle,
  budget edits, and recurring pause/resume. Cash and location histories reject update/delete at the
  PostgreSQL boundary.

### Hotel Super Admin operations

- A dedicated responsive owner SPA is served on its own hostname and opens direct routes such as
  `/login`, `/operations`, `/team`, `/finance`, `/configuration`, and `/audit`; it is not mounted
  below the Staff Portal.
- An empty installation exposes a one-time, setup-code-protected first-owner form only in this
  portal. A PostgreSQL advisory lock makes concurrent claims atomic; the first successful claim
  writes the hotel identity, `group_admin` assignment, and audit event in one transaction.
- The owner uses the normal hotel identity and rotating session system, with mandatory authenticator
  enrollment. Ordinary staff roles are rejected by the portal and its overview API.
- The command overview aggregates current and at-risk orders, 24-hour revenue, guest requests,
  active staff, approvals, cash days, printing/invoice alerts, property/outlet state, and audit.
- Owner controls reuse audited hotel APIs for outlet intervention, staff invitation/status,
  financial reporting, property configuration, integrations, and audit history.
- Property administrators cannot promote users to `group_admin`, remove that role, or administer a
  Hotel Super Admin. Development wiring keeps unique `hotelqrportal-superadmin` and
  `hotelqrportal-staff` internal origins.

## External and remaining gates

- Git has no remote, so no GitHub-hosted CI run, GHCR publication, registry attestation inspection,
  protected `main`/`production` environment, or read-only canary pull token exists yet.
- Paystack, Flutterwave, NIBSS NInvoiceX, Termii, Web Push, and vendor PMS paths have not been
  exercised with hotel-owned sandbox/live credentials. No provider-certified or live claim is
  made. This build intentionally supports only `local_ledger`/`none` PMS until a connector can be
  verified with a real hotel/vendor environment.
- OIDC discovery/callback and SCIM interoperability have deterministic local coverage but have not
  yet been certified against a hotel-owned identity provider tenant.
- A canary VPS/property, Nigerian tax/provider onboarding, vault, backup bucket/KMS, Portainer
  control plane, Diun receiver, and central OTLP/Loki/Tempo sink are not available in this
  workspace. Therefore WAL arrival, point-in-time restore, migration-crossing rollback, fleet-scale
  telemetry, and 48-hour canary burn-in cannot yet produce real external evidence.
- The real FIRS canary smoke remains gated on merchant/provider credentials: B2C must reach
  `reported` with receipt QR, and sandbox B2B/B2G must demonstrate clearance-gated folio issue.
- The public hourly synthetic order remains disabled until a trusted synthetic credential can mark
  the order server-side; the existing read-only probe and application suppression must not be
  weakened by accepting a client-controlled `isSynthetic` flag.
- The provider-dependent Phase 2/v1 gates and external Phase 3/v2 deployment evidence remain to be
  completed and verified.

## Ordered next work

1. Configure the GitHub remote and run the committed CI workflow on the prepared feature branch.
2. Complete external authenticator interoperability testing for MFA and passkeys using the intended
   production identity and device estate.
3. Certify the payment, FIRS, PMS, SMS, object-storage, and email integrations with provider-owned
   current schemas, credentials, and failure scenarios.
4. Provision the non-production single-hotel environment, then capture backup/PITR, telemetry,
   staged rollout, rollback, load, and security evidence before the first hotel canary.
5. Run `pnpm srs:release`, attach all 12 outstanding external evidence items, and obtain SRS sign-off
   before declaring the roadmap complete.
