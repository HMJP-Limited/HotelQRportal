# Implementation status — reviewed 25 September 2026

**Assessed:** 2026-09-25

Evidence-qualified handoff, **not a production-readiness certificate**. The [README](README.md) lists all 114 defined product features and all 176 SRS requirements. Earlier status prose remains available in Git history and must not override this review.

## Established implementation

Eight applications exist: API, guest, staff, Hotel Super Admin, native rewards, waiter, kitchen, and bar, plus shared contracts. Development Compose runs the browser/API applications behind unique internal service names; realtime and workers run within API. Production Compose splits API, guest, and edge, and the edge serves the compiled staff and owner SPAs. CI/release workflows target GitHub-hosted runners and the canonical remote is `HMJP-Limited/HotelQRportal`.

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

TOTP enrollment/challenge, encrypted authenticator secrets, fresh finance step-up and the audit viewer already exist. This pass corrects a nondeterministic encryption-tamper test, adds a real-MFA local fixture helper and makes staff API/Socket.IO proxies environment-aware. Production authentication/role guards are not weakened.

The [capture manifest](docs-evidence/screenshot-manifest.json) records exact revision, workflow, route and image checksums. Rewards images are labelled React Native web previews, not Android/iOS acceptance. API images are real JSON responses; headless components have configuration/test evidence instead of invented dashboards.

## Customer ordering presentation

Ten configurable guest designs are implemented in source with hotel defaults, optional outlet overrides, catalog photo controls and an audited admin endpoint. The shared editor is available in Hotel Super Admin configuration and the Staff Portal catalog. Photos and notes continue through cart, checkout and immutable order snapshots. Allergen rules, API pricing, real payment verification, scoped authorization and order transitions remain authoritative. See the [configuration and test guide](docs/guest-ordering-designs.md). Local verification is recorded in the [3 November validation report](docs-evidence/guest-designs-20261103.md). The guest application was patched to Next.js 15.5.28. The follow-up security patch clears both full and production dependency audits without exclusions and updates the Caddy/Coraza runtime dependencies. See the [security and live-release report](docs-evidence/guest-designs-security-20261103.md) for current validation and deployment evidence. Provider certification remains a separate external gate.

## Verified local baseline

- Frozen pnpm install, formatting, ESLint, TypeScript, all nine production builds, OpenAPI
  generation, production-license policy, and the production-dependency audit pass with no known
  vulnerabilities.
- 86 API unit tests, 17 shared-contract tests, 2 guest unit tests, 4 staff unit tests, 2 owner
  portal unit tests, and 94 PostgreSQL-backed acceptance tests pass.
- All 46 migrations apply in order to an empty PostgreSQL 17 database. The restaurant operations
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

Baseline assessed **25 September 2026**: **161 `verified_local`, 0 `implementation_gap`, 12 `pending_external`, 3 `not_applicable`; total 176**. These records are not silently relabelled as production-verified. The 114 broader catalogue features are a separate source review, not a percentage to combine with these totals.

Read exact acceptance wording in the [SRS](docs-single/12-srs.md) and [register](docs-evidence/srs-evidence.json).

## Product qualifications

Catalogue gaps include optional remember-me, complete category/search/quick-scroll navigation, full park/recall, multi-folio split parity, invitation/SAML/provider administration and printer hardware. Curated cross-sell is not a pairing engine; ranked delivery stops are not traffic-aware optimisation; concierge/spa requests are not a booking engine.

All active development services use distinct internal DNS names (`hotelqrportal-api`, `hotelqrportal-guest`, `hotelqrportal-staff`, and `hotelqrportal-superadmin`); CI fixtures use their own `hotelqr-ci-*` and `hotelqr-docs-*` namespaces. Structured logging redacts authorization, cookie, step-up, guest-session, and response-cookie fields. `/health/ready` remains a process-level readiness response rather than an exhaustive dependency probe, so deployment health checks must also cover PostgreSQL, Valkey, object storage, and the edge.

Native device installation, signing/distribution, platform SecureStore and push acceptance remain unproven by export/web preview.

## CI and external acceptance

The unreliable MFA ciphertext-tamper test and password-only browser fixture were corrected; browser fixtures now complete real TOTP verification. GitHub code security, Dependabot security updates, secret scanning, and push protection are enabled on the organization repository. Workflows pin the supported Ubuntu 24.04 GitHub-hosted image and current action majors so the October 2026 `ubuntu-latest` migration cannot silently change the build platform. A successful local baseline does not replace the required green pull-request checks or SAST upload.

The organization pull-request review hardening is implemented: Fastify-native request hooks,
single-flight browser/mobile refresh rotation, strict Prisma model boundaries, outlet-aware group
administration, bar-station KDS isolation, provider-specific Stripe/Flutterwave preflight checks,
one correlation ID per request, keyed authentication-metadata digests, Stripe database constraints,
and the post-delivery tip payment flow. Regression coverage now asserts correlation fallback and
bar/kitchen station separation.

Vitest, its coverage provider, Vite, and patched transitive build dependencies are updated to remove
all critical, moderate, and low advisories and every high advisory for which an upstream fixed
version exists. The full development graph retains two duplicate advisories for `extract-zip`
through Puppeteer/Lighthouse; the advisory publishes no patched version. This dependency is used
only by the documentation/performance toolchain and is excluded from production installs. It must
remain tracked until Puppeteer removes or replaces it; it is not represented as remediated.

The documentation capture workflow builds all application workspaces, validates the generated inventories and evidence hashes, and uses only named internal fixture domains. Screenshot evidence is a visual record, not native-device or production acceptance. Mobile packages without unit test files are not counted as native coverage.

Provider certification/live payments, SMS/push, PMS/FIRS, identity and storage need separate acceptance. Infrastructure availability/residency, restore/PITR, recovery objectives, load/4G, human translations, assistive technology and independent security assessment also remain external. No live provider transaction or production deployment was performed.

## Next delivery order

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

- The canonical Git remote is the private organization repository
  `HMJP-Limited/HotelQRportal`. Pull-request and post-merge checks must still be green for the exact
  release revision; branch protection, the production environment, GHCR publication/attestation,
  and a read-only canary pull token require organization-side acceptance evidence.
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

1. Complete external authenticator interoperability testing for MFA and passkeys using the intended
   production identity and device estate.
2. Certify the payment, FIRS, PMS, SMS, object-storage, and email integrations with provider-owned
   current schemas, credentials, and failure scenarios.
3. Provision the non-production single-hotel environment, then capture backup/PITR, telemetry,
   staged rollout, rollback, load, and security evidence before the first hotel canary.
4. Run `pnpm srs:release`, attach all 12 outstanding external evidence items, and obtain SRS sign-off
   before declaring the roadmap complete.

Keep every required CI/security gate green, complete the explicitly qualified broader catalogue
features, obtain provider/infrastructure/device/security acceptance, then evaluate the actual
release gate and a controlled hotel pilot. Documentation does not silently complete unfinished
functionality.
