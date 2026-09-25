# 09 — Security & Compliance

> **Doc control** — Status: Draft v1.2 · Owner: Security lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

## 1. Threat model (top concerns at a 5-star hotel)

- **QR spoofing** — a malicious poster placed over a room's QR, redirecting guests to a
  phishing/clone site that captures card data or impersonates the hotel.
- **Allergen incident** — guest orders a dish flagged safe in a mistranslated menu; outcome
  can be hospitalisation and lawsuit. This is the highest-impact guest-safety risk.
- **Payment data exposure** — card data flowing through our servers widens PCI scope and
  breach blast radius.
- **Folio fraud / chargeback abuse** — room charges posted without verification;
  unauthorised persons ordering "to room 405".
- **Cross-hotel data leakage** — each hotel customer runs in its own stack (own Postgres,
  own Valkey); isolation is at the container/DB boundary. Within an instance that holds
  several properties of one hotel group, `propertyId` scoping prevents cross-property access.
- **PII / NDPA (Nigeria) / GDPR** — guest device data, staff personal data, audit logs.
- **Availability / Denial of service** — a saturated kitchen at peak cannot also fight an
  API flood.
- **Insider misuse** — comp/void/refund abuse by privileged staff.

## 2. QR & session security

- **Stable identifier, server-side validity.** The printed URL carries a **stable
  `public_ref`** plus an HMAC minted with a secret that never leaves the server. Anyone can
  read the code; **only the server can mint, rotate, or revoke one**. Resolution is a
  server-side lookup (`07` §4), so a substituted or cloned code cannot impersonate the hotel
  and a rotated secret takes effect instantly.
- **Deliberately no expiry on the printed component.** A time-limited signature in a
  laminated bedside card would invalidate every card in the property on expiry day. Validity
  lives in the database (`revoked_at`), not in the printed string — this is how `FR-AC-006`
  ("printed cards remain valid after rotation") and rotation coexist.
- **Domain the hotel controls.** The QR resolves to `order.<hotelbrand>.com` (CNAME to the
  instance), never a third-party shortener/redirector (spoofable per research).
- **Token rotation.** Admin rotates the signing secret and the `QrToken` row; printed cards
  keep working because `public_ref` is unchanged. A re-print is needed only when the physical
  destination changes (room renumbered, outlet closed).
- **No guest personal data in the QR** — it resolves to `{property, outlet, room/table}` only.
- **Session issuance** on first scan: HttpOnly + Secure + SameSite=Lax cookie plus a signed
  bearer. Rate-limited per QR token. The session carries no guest personal data except an
  SMS phone number under explicit consent (§6).
- **Per-outlet/session rate limits** to slow abuse without affecting normal guests.

## 3. Authentication & authorisation

- **Guest:** never logs in; capabilities are session-scoped (`/menu`, `/cart`, own
  `/orders`, `/service/*`). No ability to enumerate other sessions/rooms.
- **Staff:** JWT access (short-lived, ~10min) + refresh (rotating); role claims:
  `group_admin`, `property_admin`, `manager`, `kitchen`, `runner`, `front_desk`.
- **SSO for groups:** SAML / OpenID Connect; JIT provisioning; SCIM for lifecycle.
- **Least privilege + scope** (`RoleAssignment` includes `outletId?`); e.g. a kitchen user
  for the restaurant cannot see pool-bar tickets.
- **MFA** required for any role with payment/refund/comp authority. TOTP and WebAuthn passkeys are
  implemented; passkey ceremonies require authenticator user verification and one-use,
  server-generated challenges (`16` §2).
- **Shared-terminal badges** are optional, revocable 256-bit QR credentials protected by a
  separately delivered scrypt-hashed PIN. A badge never bypasses TOTP for a privileged role, and
  its QR secret is stored only as a digest (`16` §3).
- **Step-up auth** for large refunds/voids/comps above policy threshold (re-enter
  password + possibly group-admin approval).
- **Per-property scope within an instance** is derived from token claims and enforced in both the
  service layer and Prisma middleware. The middleware intersects every direct or relation-owned
  model query with the authenticated property set and rejects cross-property writes; group-admin
  scope expands only to properties sharing the administrator's group. Cross-hotel isolation is the
  container/DB boundary — one Postgres per hotel stack.

## 4. Payment security (PCI-DSS minimisation)

- **Never touch PAN.** Use PSP **hosted fields / Drop-in** (Paystack, Flutterwave for
  Nigeria; Stripe, Adyen elsewhere) + 3-D Secure where applicable. Card data stays within
  the PSP's PCI-DSS-validated iframe/page.
- Resulting scope: **SAQ-A** (or A-EP depending on PSP) — the smallest attestation.
- **Idempotent authorise/capture/refund** with `Idempotency-Key`; ledger entries in
  `Payment` table; reconcile against PSP webhook events (Paystack/Flutterwave verify Body
  HMAC-SHA512 / SHA512 signatures; Stripe/Adyen per their own schemes).
- **Deferred capture** option: authorise on `placed`, capture on `delivered` (or on
  `tip_after_delivery`). Refunds via the same idempotent API.
- Receipts never print PAN (last 4 only) and never log it.

## 5. Allergen & dietary compliance (guest-safety critical)

- **Structured per-dish tags**: EU-14 (EU Reg 1169/2011) and/or US-9 (FDA) allergen enums,
  plus dietary tags (vegan, vegetarian, halal, kosher, gluten-free).
- **Human-reviewed translations.** `MenuItemTranslation` carries `reviewed_by`, `reviewed_at`,
  `version`, `status`. **Allergen disclosure is never silently machine-translated.**
- Guest-set "safe for me" filter is the union of allergen exclusions + dietary
  requirements; the **client hard-stops an allergen conflict** at add-to-cart if the guest
  declared that allergen (the research's "allergens as a footnote" failure mode).
- Free-text special instructions are flagged **red on the KDS ticket** and surfaced to
  kitchen before accept.
- **"86 + allergen change" propagation** is real-time and versioned — a dish whose
  allergens change requires a translation re-review before it can be served again.
- Incident protocol: allergen incident freezes the order, marks the guest session,
  notifies F&B manager on duty, and writes an auditable incident record. (See `04 §8`.)
- The jurisdictional allergen set is configured per property as a complete **EU-14** or
  **US-9** preset, or a reviewed custom set. Wheat (US) remains distinct from cereals
  containing gluten (EU). PostgreSQL and the shared API contract reject invalid presets;
  the admin workflow refuses to narrow a policy while excluded tags remain in a dish or
  modifier. Guest filters and admin dish controls expose only that property's selected set.
- For Nigeria, the first reviewed translation set is English + Nigerian Pidgin; Yoruba,
  Hausa, and Igbo follow as fluency/quality reviewers permit (see `14`).

## 6. Privacy & NDPA / GDPR / regional regulation

- **Lawful basis**: guest ordering is _contract performance_ (to fulfil the order); staff
  data is _employment_; analytics with optional consent.
- **Data minimisation**: the guest session holds no personal data by default. Two
  exceptions, both purpose-bound and retention-bounded:
  - **SMS phone number** (`GuestSession.notify_phone_enc`) — written only alongside a
    granted `sms` `ConsentRecord`, encrypted at rest, excluded from telemetry export,
    erased at `GUEST_PHONE_RETENTION_DAYS` (default 30) or immediately on withdrawal
    (`FR-GS-007..009`). SMS is the primary Nigerian notification channel (`14` §5), so this
    is a routine path, not an edge case — treat it as the main privacy surface of the guest
    product.
  - **Room-charge verification name** — transiently logged for the folio, purpose-bound,
    short retention.
- **Consent record** for analytics, marketing, and SMS: granular, withdrawable, versioned
  against the notice text presented (`07` §6).
- **Data subject rights**: export + erasure endpoints for staff users
  (`/admin/privacy/dsar/*`, `FR-AC-015`); erasure pseudonymises mutable operational identifiers and
  appends the decision without modifying audit evidence retained under the compliance policy. Guests have no account, so a guest
  DSAR resolves to the consent register and the phone-number erasure path. Card data is at
  the PSP — payment DSARs route there per its process.
- **Retention**: order data retained per property policy + Nigerian tax practice (commonly
  6 years for financial records); cart-abandonment data short retention; audit logs long.
  **Backups must match**: the 7-daily / 4-weekly / 12-monthly cycle in `11` §4.7 is
  operational recovery only and covers one year. Financial records are preserved separately
  by an **annual archival export retained for the full period** (`NFR-COMP-006`). The FIRS
  `FirsInvoiceRecord` and the provider raw response are retained under this same ~6-year
  period (`FR-FE-012`); they are financial records, never telemetry.
- **Controller vs processor**: each hotel is the **data controller** for its guests' data and
  is responsible for its own **NDPC registration** and DPO appointment; we are the processor
  and supply the workflows. Do not represent the platform as discharging the hotel's
  registration obligation during a sales conversation.
- **Data residency**: satisfied by the single-tenant model — each hotel's data lives in
  its own stack, deployed in a chosen region (e.g. AWS `af-south-1`) or on-prem on the
  property's own hardware. No cross-hotel shared infrastructure.
- **NDPA 2023 (Nigeria Data Protection Act) + NDPR**: the per-hotel isolation and on-prem
  option give the strongest posture for procurement — guest data can stay within the
  property's network; only anonymised telemetry dials home, and even that is configurable
  to a local-only / heartbeat-only mode for the on-prem variant.
- **DPIA**: required for the analytics/abandonment/behavioural side; published to staff.

## 7. Application security

- **TLS 1.2+ everywhere; HSTS preload.** HTTP strictly redirects.
- **Strict CSP**, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`; subresource integrity on third-party script (avoid these).
- **Secrets in a vault** (1Password / Bitwarden / HashiCorp Vault for the fleet; AWS
  Secrets Manager / KMS for cloud deployments); rotated; never in images, env vars in CI,
  or client bundles. Per-hotel connector secrets (PMS/PSP keys, Termii SMS) injected at
  provisioning via `hotel.env` from the team vault, never baked into the image.
- **Input validation** at the boundary using the same zod schemas the clients consume
  (`08`); parameterised queries only (ORM); no string-built SQL.
- **Rate limiting** per IP + per token (Valkey token bucket) on guest endpoints; per-user on
  staff; stricter on auth/login.
- **Abuse** signals: a single IP scanning many tokens, unusual order velocity from one
  room — throttled and alerted.
- **Dependency hygiene**: Renovate + automated SCA; Snyk/Trivy in CI; SBOM per image release.
- **Licence hygiene for the appliance** (`NFR-SEC-014`): the image is _distributed_ to
  customer-owned hardware, so component licences are a legal question, not a preference. CI
  fails on a copyleft or source-available licence appearing in the shipped image without a
  documented clearance. This is why the stack uses **Valkey** (BSD-3) rather than Redis
  (RSALv2/SSPL from 7.4, AGPLv3 from 8) — see `06` §3.
- **FIRS adapter credentials** (`FirsProviderConfig.credentials_ref`) follow the same vault
  pattern as PSP/PMS keys — vaulted per-hotel, injected at provisioning via `hotel.env`,
  never baked into the image, and (per `FR-FE-010`) never returned in any admin response
  body. The FIRS adapter's transmission payloads are reviewed as part of the security review
  for changes touching money or PII (`12` §4.3 criterion 4), because they include the
  merchant TIN and, for B2B/B2G, the buyer TIN.
- **Runtime currency**: pin base images to versions inside their support window and review
  quarterly. Shipping an out-of-support runtime to customer hardware is a finding waiting to
  surface in a procurement security review.
- **SAST/DAST**: language-appropriate security rules, Semgrep, and scheduled OWASP ZAP scans.
- **CSRF**: cookie-based session + SameSite + double-submit token on mutating endpoints.
- **Staff refresh credentials**: random, rotating, single-use refresh tokens are stored server-side
  only as hashes and delivered to the browser only in a `Secure`, `HttpOnly`, `SameSite=Strict`,
  staff-origin cookie. Staff JavaScript retains only the ten-minute access JWT in tab-scoped
  session storage; refresh reuse revokes the entire token family.
- **Authentication-log redaction**: authorization, refresh-cookie, step-up, and guest-session
  headers are censored before request logs are emitted. Production emits structured JSON directly;
  pretty-print transport is development-only. Invitation/reset secrets stay in URL fragments and
  therefore never reach Cloudflare or origin request logs.
- **File uploads** (menu photos, branding) validated by content sniffing, image-sanity
  checked, stored in private bucket, served via signed CDN URLs.

## 8. Operations security

- **RBAC + approval workflows** for refunds/voids/comps above policy thresholds.
- **Audit log** (`AuditLog`) immutable, append-only, for every sensitive action
  (config changes, role changes, refunds, voids, PMS/PSP config, rotations, token rotations).
- **Separation of duties**: those who configure integrations cannot self-approve their own
  large refunds.
- **Access reviews** quarterly: dormant accounts disabled; least-privilege drift corrected.
- **Penetration test — annual, plus after any major release touching auth, payments, or the
  QR/session model** (`NFR-SEC-012`). An earlier revision required a pen test **per hotel
  onboarding**; at four to five figures per engagement against the ~US$10–57/month per-hotel
  cost in `11` §6, that was never fundable. New customers are gated by the §10 checklist
  instead, which is the control that actually scales with the fleet.
- **Security disclosure policy + contact** published; triage SLA documented.
- **Fleet-level guardrails**: registry pull tokens are minimal-scope, read-only, and
  rotated; the on-host update agent (Diun) has **read-only** `docker.sock` and can only
  notify — it cannot mutate the stack, so a compromised agent cannot deploy an image
  (`11` §4.2); Portainer access is role-gated and its webhooks are the only mutation path;
  per-hotel stacks are isolated so one hotel's compromise cannot pivot to another's.

## 9. Availability & resilience

- **Backups**: nightly `pg_dump` **plus continuous WAL archiving**, both encrypted, to a
  central bucket under `s3://hotelqr-backups/<hotel_id>/`. WAL archiving is what delivers
  the ≤15 min RPO in `NFR-REL-005`; nightly dumps alone would mean a 24-hour loss window.
  7 daily + 4 weekly + 12 monthly operational retention, plus the annual financial archival
  export in §6. **Restore drill quarterly**, including a point-in-time WAL replay, on
  randomly selected hotel backups.
- **Per-hotel independence**: a failed hotel stack does not affect any other hotel; the
  fleet control plane (Portainer) and central observability stay up independently.
- **Rate-limit + WAF** at the edge to absorb spikes/attacks without affecting kitchen.
- **Graceful degradation**: if PSP/PMS unreachable, order still creates; reconciliation via
  workers; manager dashboard surfaces pending postings. Kitchen keeps running offline-first
  (browser-local queue) if WS drops; the on-prem appliance variant keeps the kitchen
  running even when WAN or grid drops.
- **SLA**: **99.5%** monthly for ordering per hotel (`NFR-REL-001`), excluding the scheduled
  04:00-local update window; documented incident response runbook. A single-replica,
  single-host stack cannot substantiate 99.9% — do not quote it in a contract without
  adding redundancy and repricing (`05` §7, `11` §6).
- **Incident response**: on-call rotation over WAT business/peak-meal hours, paging,
  per-hotel status page, customer comms template, postmortem + corrective-action tracking.
  (See `11-deployment.md`.)

## 10. Compliance scaffolding checklist (per property)

- [ ] Allergen set configured for jurisdiction (EU-14 / US-9 / other).
- [ ] All translations reviewed and versioned before go-live (Nigeria: EN + Pidgin first).
- [ ] PSP chosen (Paystack/Flutterwave for Nigeria) + PCI attestation (SAQ-A) completed;
      deferred capture policy set.
- [ ] PMS connector configured + folio-post test passed in staging (or `local_ledger`
      validated for properties without a formal PMS).
- [ ] Tax/service-charge/gratuity policy configured (Nigeria: VAT 7.5%); price transparency
      verified.
- [ ] **FIRS e-invoicing adapter configured**: hotel-selected provider in the property's
      Integrations panel (deployment environment values are only the legacy/default fallback),
      hotel TIN, mode (`live` first — `sandbox` re-confirmed for canary if rehearsing); receipt
      rendering the FIRS reference/QR + TIN verified end-to-end; **B2C 24h reporting** path
      smoke-tested; **B2B/B2G pre-clearance folio gating** demonstrated on a sample corporate
      folio (`FR-FE-004`). For sub-threshold / non-Nigerian properties select **Disabled**;
      the state is visible in the admin UI and blocks both new and queued transmissions. See
      `14` §1.1.
- [ ] **FIRS schema version confirmed against the current FIRS MBS technical specification**
      at the time of integration; the adapter is tagged with the certified schema version.
- [ ] Consent + privacy notice published (NDPA); DPIA for analytics complete; the hotel's
      own **NDPC registration and DPO** confirmed as the controller's responsibility.
- [ ] SMS consent + opt-out wired (Termii); per-guest opt-out respected; phone-number
      retention sweep verified to actually delete (`FR-GS-009`).
- [ ] Audit logging verified for refunds/voids/comps/config/role changes; DSAR export and
      erasure exercised once against a test staff user.
- [ ] Current annual pen-test report on file (not a per-customer test); security disclosure
      contact published.
- [ ] Data-retention schedule applied; **restore drill completed for this hotel's backups,
      including a point-in-time WAL replay.**
- [ ] Backup retention reconciled against the property's financial-record obligation
      (annual archival export enabled).
- [ ] Synthetic-order suppression verified end to end — a monitoring order reaches neither
      the KDS, nor a printer, nor the folio, nor an analytics aggregate.
- [ ] SLA quoted to the customer matches `NFR-REL-001` (99.5%), not a higher figure.
- [ ] **Appliance SKU only:** split-horizon DNS and long-lived certificate validated on the
      property's network; the documented degradation ceiling (`11` §2.2) shared with the buyer.
- [ ] Incident response runbook + on-call set for the property (WAT hours).
