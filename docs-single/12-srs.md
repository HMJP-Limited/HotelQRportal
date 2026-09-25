# 12 — Software Requirements Specification (SRS)

**Document status:** Draft v1.5
**Standards basis:** ISO/IEC/IEEE 29148:2018 (superset of IEEE 830)
**System:** Hotel QR Code Ordering Platform
**Variant:** Single-tenant per-hotel (Nigeria launch market)
**Owner:** Product lead · **Last reviewed:** 2026-09-06
**Scope:** Multi-property, multi-outlet QR ordering + kitchen/runner workflow + billing + hotel-owner administration

This SRS is the contract between stakeholders and engineering. It references — and is
consistent with — `01-overview.md` through `14-nigeria-market-fit.md`. Where this document
and the narrative docs differ, **this SRS is authoritative** for acceptance. Revision
history is in §5.

**Requirement style.** Functional requirements use `shall` and are singular, verifiable, and
uniquely identified. Targets that depend on **human** performance rather than system
behaviour are **not** requirements; they are operational KPIs and live in Annex A. Do not
gate a release on Annex A.

---

## 1. Introduction

### 1.1 Purpose

Define the complete, verifiable requirements for the Hotel QR Code Ordering Platform so
that engineering, QA, F&B operations, hotel group IT, and product owners share one
unambiguous reference. Each requirement is uniquely identified and testable.

### 1.2 Scope

The platform enables hotel guests to scan a QR code and order food, drinks, and hotel
retail items from a mobile web app (no install); enables kitchen and runners to receive,
prepare, and deliver those orders in real time; enables managers and group admins to
configure menus, integrations, and policies; and integrates with the hotel's PMS (folio),
payment provider, kitchen printer/KDS, and Web Push services.

In-scope and out-of-scope items are listed in `01-overview.md` §4 and are restated in
§2.2 below.

### 1.3 Definitions, acronyms, abbreviations

| Term                          | Meaning                                                                                                                                                                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PWA                           | Progressive Web App                                                                                                                                                                                                                                                    |
| SSR / ISR                     | Server-Side Rendering / Incremental Static Regeneration                                                                                                                                                                                                                |
| TTI                           | Time to Interactive                                                                                                                                                                                                                                                    |
| KDS                           | Kitchen Display System                                                                                                                                                                                                                                                 |
| PMS                           | Property Management System (e.g. Oracle Opera, Mews, Cloudbeds, SIHOT)                                                                                                                                                                                                 |
| PSP                           | Payment Service Provider (e.g. Paystack, Flutterwave for Nigeria; Stripe, Adyen elsewhere)                                                                                                                                                                             |
| Folio                         | The guest's bill at the PMS to which room charges are posted                                                                                                                                                                                                           |
| 86 / 86'd                     | Industry term for an item that is sold out / unavailable                                                                                                                                                                                                               |
| Daypart                       | Time-of-day menu window (e.g. breakfast, late-night)                                                                                                                                                                                                                   |
| WCAG                          | Web Content Accessibility Guidelines                                                                                                                                                                                                                                   |
| PII                           | Personally Identifiable Information                                                                                                                                                                                                                                    |
| GDPR                          | General Data Protection Regulation                                                                                                                                                                                                                                     |
| PCI-DSS                       | Payment Card Industry Data Security Standard                                                                                                                                                                                                                           |
| SAQ                           | Self-Assessment Questionnaire (PCI)                                                                                                                                                                                                                                    |
| RBAC                          | Role-Based Access Control                                                                                                                                                                                                                                              |
| SSO                           | Single Sign-On (SAML / OpenID Connect)                                                                                                                                                                                                                                 |
| RTO / RPO                     | Recovery Time / Point Objective                                                                                                                                                                                                                                        |
| SLA / SLO / SLI               | Service Level Agreement / Objective / Indicator                                                                                                                                                                                                                        |
| Idempotency-Key               | Header guaranteeing at-most-once execution of a write                                                                                                                                                                                                                  |
| NDPC                          | Nigeria Data Protection Commission — the NDPA 2023 supervisory authority                                                                                                                                                                                               |
| DSAR                          | Data Subject Access Request                                                                                                                                                                                                                                            |
| Valkey                        | BSD-licensed Redis-protocol server used for cache, queue, and pub/sub (`06` §3)                                                                                                                                                                                        |
| Synthetic order               | A monitoring-generated order flagged `is_synthetic`, excluded from KDS, folio, and analytics                                                                                                                                                                           |
| FIRS                          | Federal Inland Revenue Service (Nigeria) — the federal tax authority that operates the e-invoicing mandate                                                                                                                                                             |
| MBS                           | Merchant Buyer Solution — FIRS' e-invoicing platform model; the hotel is the Merchant (supplier), the billing party is the Buyer                                                                                                                                       |
| FIRS Provider                 | A FIRS-licensed integration service the hotel selects to transmit invoices to FIRS MBS on its behalf (the platform calls its API as a worker job). The hotel holds its own FIRS registration and the provider contract; the platform is the conduit, not the taxpayer. |
| e-Invoice clearance (B2B/B2G) | FIRS must validate and return a reference **before** a Business-to-Business or Business-to-Government invoice is issued to the customer                                                                                                                                |
| e-Invoice reporting (B2C)     | A Business-to-Consumer invoice must be transmitted to FIRS **within 24 hours** of issuance; no pre-clearance required                                                                                                                                                  |

### 1.4 References

- `01-overview.md` … `14-nigeria-market-fit.md` (companion design docs)
- ISO/IEC/IEEE 29148:2018 — Systems and software engineering — Life cycle processes — Requirements engineering
- EU Regulation 1169/2011 — food information to consumers (allergen labelling, EU)
- FDA — Food Allergen Labeling and Consumer Protection Act (US-9 major allergens)
- PCI-DSS v4.0
- GDPR (Regulation (EU) 2016/679)
- NDPA 2023 — Nigeria Data Protection Act
- WCAG 2.1 AA
- NITDA — _National Regulatory Guideline for Electronic Invoicing in Nigeria 2025_ (commencement 1 Sep 2025)
- FIRS public notice on mandatory e-invoicing for large taxpayers (₦5bn+ turnover; eff. 1 Nov 2025, extended from 1 Aug 2025) and the FIRS MBS technical specification (current version at the time of integration — re-confirm per release)

### 1.5 Overview

§2 describes the product in narrative. §3 lists specific functional and non-functional
requirements. §4 covers traceability, verification, and acceptance.

---

## 2. Overall Description

### 2.1 Product perspective

The platform is deployed as a **single-tenant per-hotel instance**: each hotel customer
runs its own Docker stack (own PostgreSQL, own Valkey) provisioned from a single shared
image and centrally updated (`11-deployment.md`). An instance may serve **one or many
properties** of the same hotel group, each with many outlets (in-room dining, lobby bar,
pool bar, restaurant, spa snack bar). The guest surface is a **no-app PWA** reached by
scanning a signed QR code. The platform **integrates, not replaces** — it orchestrates the
hotel's existing PMS, kitchen printer/KDS, and payment provider rather than reimplementing
them. The launch market is Nigeria (`14-nigeria-market-fit.md`); the multi-tenant SaaS
variant lives in `../docs-saas/`.

Adjacent systems and the boundary:

```
Guest phone ──HTTPS──▶ Platform ◀── PMS (folio posting: Opera/Mews/Cloudbeds/SIHOT/local_ledger)
                  │      │
                  │      ├── Kitchen printer / KDS (ticket output)
                  │      ├── PSP (card auth/capture/refund: Paystack/Flutterwave/Stripe/Adyen)
                  │      ├── FIRS e-invoicing provider (adapter; hotel's choice) ──▶ FIRS MBS
                  │      ├── Web Push service (VAPID)
                  │      └── SMS gateway (Termii — Nigeria primary notification channel)
                  ▼
              Existing Wi-Fi / hotel network
```

### 2.2 Product functions (summary)

Per `01-overview.md` §4 and `03-features.md`:

_In scope (v1):_

- QR-driven guest ordering for in-room dining, restaurant tables, pool/lobby bar.
- Multilingual menus with auto-detection and per-dish structured allergen/dietary tags.
- Real-time KDS + runner dashboards with full order lifecycle.
- Room-charge (PMS folio) + card (PSP) settlement; tip-after-delivery.
- Multi-property + multi-outlet admin and analytics.
- Refund/void/comp + audit; instant 86 propagation; outlet pause.

_Out of scope (v1):_

- Native guest mobile app.
- Full housekeeping/concierge/maintenance modules.
- Loyalty/points redemption beyond simple room charge.
- Reservations, check-in/check-out.

### 2.3 User characteristics

| User                            | Characteristics                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Guest (international traveller) | Tired, late-night, may not read the local language; will not install an app; expects <2.5s response; international allergen expectations vary. |
| Guest (older / prefers phone)   | Less likely to scan; phone-order path must remain available through and after transition.                                                      |
| Kitchen/chef                    | Works under time pressure; needs an obvious, low-training KDS; allergen + special-instructions flags must be impossible to miss.               |
| Runner/server                   | Mobile-first; one-handed; busy; needs one-tap actions and clear room/table location.                                                           |
| F&B/outlet manager              | Live ops oversight; daypart control; one-tap 86; void/comp/refund with audit; end-of-shift reports.                                            |
| Front desk / night audit        | Folio visibility; can voice-handle exceptions; sees in-flight room orders.                                                                     |
| Hotel admin / group owner       | Configures properties/outlets/menus/integrations/roles; consumes analytics; answerable to auditors.                                            |
| Hotel group IT                  | SSO, security review, data residency, audit.                                                                                                   |

### 2.4 Constraints

- **No app install, no account creation** for guests.
- **<2.5s menu TTI** on 4G mid-tier Android (`02` research).
- **<1s order→kitchen latency** p95.
- **WCAG 2.1 AA** accessibility.
- **PCI scope minimisation**: card data must not touch platform servers (SAQ-A target).
- **Allergen accuracy** across all supported languages must be human-reviewed, never
  silently machine-translated.
- **Per-hotel isolation**: each hotel customer runs in its own stack (own Postgres/Valkey);
  cross-hotel data exposure is impossible by construction. Within an instance that holds
  several properties of one hotel group, `propertyId` scoping prevents cross-property access.
- Integrations bounded by external vendor APIs: Oracle Opera, Mews, Cloudbeds, SIHOT, or a
  `local_ledger` fallback for Nigerian properties without a formal PMS; **Paystack /
  Flutterwave** (Nigeria) or Stripe / Adyen (elsewhere) as PSP; **Termii** (Nigeria) for
  SMS; **a FIRS-licensed e-invoicing provider of the hotel's choice** for FIRS MBS
  transmission (B2C reporting within 24h; B2B/B2G pre-clearance — see Domain FE §3.2.12 and
  `14` §1); Epson/Star/Autec/Agile kitchen devices; Web Push (VAPID).
- Regional data-residency satisfied by per-hotel deployment (chosen cloud region or
  on-prem appliance on the property's hardware).
- Real-time path requires WebSocket compatibility through guest Wi-Fi and proxies; the
  on-prem appliance variant keeps the kitchen running over LAN even when WAN drops.

### 2.5 Assumptions and dependencies

- The hotel provides stable guest Wi-Fi with no captive portal blocking the platform
  domain; the platform tolerates flaky networks (offline-first menu cache).
- The hotel provides at least one KDS tablet and one runner mobile device per outlet.
- PMS and PSP sandbox/test environments are available before go-live.
- Kitchen staff and runners can read one of the supported staff languages; the guest
  menu translation set is independent.
- All menu data, prices, allergen tags, and translations are created and reviewed by the
  hotel or its delegated F&B partner — the platform never invents allergen data.
- Group IT provides identity for SSO where required.

---

## 3. Specific Requirements

Requirement IDs follow `FR-<domain>-NNN` (functional) and `NFR-<cat>-NNN`
(non-functional). Priorities: **P0** launch-blocking / **P1** important / **P2** later.

### 3.1 External interfaces

#### 3.1.1 Guest (phone browser)

- `IF-G-001` Scan a QR code → opens a URL carrying a signed token; no app or login.
- `IF-G-002` Operates on iOS 15+ and Android 9+ default browsers; no plugins required.
- `IF-G-003` PWA install permitted but never required.
- `IF-G-004` Accept-Language respected for menu language with manual fallback.
- `IF-G-005` Supports Web Push (service worker) where the browser allows; degrades
  gracefully to in-app status screen where not.

#### 3.1.2 Staff/Kitchen/Runner (tablet/desktop/mobile browser)

- `IF-S-001` KDS optimised for ≥10" touch screen.
- `IF-S-002` Runner app optimised for 5"+ mobile touch, portrait primary.
- `IF-S-003` Admin/manager usable on desktop browsers (Chromium, Firefox, Safari).

#### 3.1.2a Hotel-owner operations (desktop browser)

- `IF-O-001` The Hotel Super Admin command centre shall be served from a dedicated hostname and shall not be mounted below a Staff Portal path.
- `IF-O-002` It shall accept only the hotel's MFA-protected `group_admin` identity and shall expose no cross-hotel tenant selector.

#### 3.1.3 Integrations

- `IF-X-001` REST/SOAP to Oracle Opera; cloud REST API to Mews; REST to Cloudbeds/SIHOT
  for folio posting.
- `IF-X-002` Paystack / Flutterwave (Nigeria) or Stripe / Adyen (elsewhere) hosted
  fields + webhooks for cards; USSD and Pay-by-Bank surfaced per PSP support.
- `IF-X-003` Epson/Star ePOS-ESC/POS, Star WebPRNT, or third-party KDS adapter format.
- `IF-X-004` Web Push (VAPID) for guest notifications where the browser supports it.
- `IF-X-005` SMS via Termii (Nigeria) for guest notifications — primary channel where Web
  Push is unavailable or the guest opts for SMS.
- `IF-X-006` A pluggable **FIRS e-invoicing provider** adapter (per `14` §1). The hotel
  selects which FIRS-licensed provider to use at provisioning; the platform transmits each
  invoice to MBS through that provider's API. Provider credentials are vaulted per-hotel. The
  adapter interface is mandatory; at least one concrete provider must ship in MVP, additional
  providers in v1. See Domain FE (§3.2.12) and `14` §1.

#### 3.1.4 Hardware

- Thermal kitchen printers where used; KDS tablets; runner phones.

### 3.2 Functional requirements

#### 3.2.1 Guest session & onboarding (Domain GS)

| ID        | Requirement                                                                                                                                                                                                            | Priority |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-GS-001 | The system shall exchange a signed QR token for a guest session bound to the resolved `{propertyId, outletId, roomId? , tableId?}`.                                                                                    | P0       |
| FR-GS-002 | The system shall not embed guest PII in the QR token.                                                                                                                                                                  | P0       |
| FR-GS-003 | The system shall auto-detect the guest's preferred language from `Accept-Language` and store it on the session.                                                                                                        | P0       |
| FR-GS-004 | The system shall expose a manual language switcher and persist the choice for the session.                                                                                                                             | P0       |
| FR-GS-005 | The system shall allow at most one active cart per guest session.                                                                                                                                                      | P0       |
| FR-GS-006 | The system shall rate-limit session issuance per QR token and per source IP.                                                                                                                                           | P0       |
| FR-GS-007 | The system shall store no guest personal data on the session **except** a phone number supplied by the guest for SMS notification (FR-GS-008). Language and dietary preference are not personal data for this purpose. | P0       |
| FR-GS-008 | The system shall capture an explicit, granular, withdrawable SMS opt-in at order placement, persist it as a versioned `ConsentRecord` with the phone number, and send no SMS without a live opt-in.                    | P0       |
| FR-GS-009 | The system shall erase the stored phone number and close the consent record at a configurable retention horizon after order completion (default 30 days).                                                              | P0       |

#### 3.2.2 Catalog & menu (Domain CM)

| ID        | Requirement                                                                                                                                                                      | Priority |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-CM-001 | The system shall serve an outlet's menu resolved to the guest's language and active daypart, SSR/ISR-cached at the edge.                                                         | P0       |
| FR-CM-002 | The system shall render item cards showing a **tax-inclusive menu price** — the amount the guest sees is the amount that reaches the folio for that line, before service charge. | P0       |
| FR-CM-003 | The system shall hide or disable items currently marked 86 within ≤ 5 seconds of the toggle.                                                                                     | P0       |
| FR-CM-004 | The system shall display per-dish structured allergen tags (EU-14 or US-9 per property config) and dietary tags (vegan, vegetarian, halal, kosher, gluten-free).                 | P0       |
| FR-CM-005 | The system shall let guests filter the menu to exclude declared allergens and to match dietary preferences.                                                                      | P0       |
| FR-CM-006 | The system shall store translations as versioned, human-reviewed records; the system shall never automatically machine-translate allergen disclosure fields.                     | P0       |
| FR-CM-007 | The system shall surface the active daypart automatically based on outlet time and the property's time zone.                                                                     | P0       |
| FR-CM-008 | The system shall render menu time-to-interactive within 2.5 seconds on 4G mid-tier devices (target in NFR-PERF-001).                                                             | P0       |
| FR-CM-009 | The system shall support modifiers (size/extra/etc.) with per-option price deltas and allergen tags.                                                                             | P0       |
| FR-CM-010 | The system shall surface dayparted availability windows (e.g. late-night menu 22:00–06:00) per outlet.                                                                           | P0       |
| FR-CM-011 | The system shall support featured/special items and daily specials (v1).                                                                                                         | P1       |
| FR-CM-012 | The system shall support upsell/cross-sell prompts (v1).                                                                                                                         | P1       |

#### 3.2.3 Cart & ordering (Domain CO)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                               | Priority |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-CO-001 | The system shall allow adding items with modifiers, quantities, and free-text notes.                                                                                                                                                                                                                                                                                                                      | P0       |
| FR-CO-002 | The system shall hard-stop an add-to-cart if the selected item conflicts with the guest's declared allergen filter and require explicit acknowledgement.                                                                                                                                                                                                                                                  | P0       |
| FR-CO-003 | The system shall compute a transparent price breakdown in the property's currency showing: **items subtotal (tax-inclusive)**, **"of which VAT"** as a disclosed non-additive line, **service charge** (additive, computed on the tax-exclusive base), **gratuity placeholder**, and **total**. The total shall equal items subtotal + service charge + gratuity; VAT shall never be added a second time. | P0       |
| FR-CO-004 | The system shall enforce per-outlet and per-daypart minimum/maximum order amounts where configured (v1).                                                                                                                                                                                                                                                                                                  | P1       |
| FR-CO-005 | The system shall validate the cart against current menu state (86s, daypart, min/max) before order placement.                                                                                                                                                                                                                                                                                             | P0       |
| FR-CO-006 | The system shall support scheduled orders subject to daypart availability (v1).                                                                                                                                                                                                                                                                                                                           | P1       |
| FR-CO-007 | The system shall support repeating the last order (v1).                                                                                                                                                                                                                                                                                                                                                   | P1       |

#### 3.2.4 Payment (Domain PA)

| ID        | Requirement                                                                                                                                                                                                                                    | Priority |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-PA-001 | The system shall offer room-charge settlement by posting to the PMS folio after guest-name/room verification.                                                                                                                                  | P0       |
| FR-PA-002 | The system shall offer card settlement via a PSP-hosted field/drop-in (Paystack or Flutterwave for Nigeria; Stripe or Adyen elsewhere); card data shall not traverse platform servers. USSD and Pay-by-Bank shall be surfaced per PSP support. | P0       |
| FR-PA-003 | The system shall support deferred capture (authorise on `placed`, capture on `delivered` or on `tip_after_delivery`).                                                                                                                          | P0       |
| FR-PA-004 | The system shall make every payment action idempotent under an `Idempotency-Key`.                                                                                                                                                              | P0       |
| FR-PA-005 | The system shall reconcile PSP webhook events against its `Payment` ledger.                                                                                                                                                                    | P0       |
| FR-PA-006 | The system shall prompt for the tip **after** delivery, not before.                                                                                                                                                                            | P0       |
| FR-PA-007 | The system shall support split payments across multiple folios/cards (v2).                                                                                                                                                                     | P2       |

#### 3.2.5 Order lifecycle (Domain OL)

| ID        | Requirement                                                                                                                                                                                                                                                | Priority |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-OL-001 | The system shall persist every order with a monotonic `revision` integer.                                                                                                                                                                                  | P0       |
| FR-OL-002 | The system shall implement the state machine: `cart_pending → placed → accepted → preparing → ready → out_for_delivery → delivered → completed`, with documented exception transitions to `cancelled` / `voided` / `partial_void` / `completed_with_comp`. | P0       |
| FR-OL-003 | The system shall append an `OrderEvent` record (status, actor, reason, revision) on every transition.                                                                                                                                                      | P0       |
| FR-OL-004 | The system shall allow guest-initiated cancellation within a configurable grace window; after grace, require manager approval.                                                                                                                             | P1       |
| FR-OL-005 | The system shall maintain an audit log for refunds, voids, comps, role changes, integration config, and token rotations.                                                                                                                                   | P0       |
| FR-OL-006 | The system shall carry an immutable `menu_item_snapshot` per order line to insulate historical orders from later menu edits.                                                                                                                               | P0       |

#### 3.2.6 Real-time kitchen (Domain KT)

| ID        | Requirement                                                                                                                                                                                                                | Priority |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-KT-001 | The system shall display incoming tickets on the outlet's KDS within 1 second of placement (target NFR-PERF-002).                                                                                                          | P0       |
| FR-KT-002 | The system shall highlight allergen flags and free-text allergy warnings on the KDS ticket.                                                                                                                                | P0       |
| FR-KT-003 | The system shall provide one-tap state advances: accept → preparing → ready, including per-item done.                                                                                                                      | P0       |
| FR-KT-004 | The system shall compute an ETA from per-item prep times and push it to the guest on accept.                                                                                                                               | P0       |
| FR-KT-005 | The system shall emit audible + visual alerts for new tickets.                                                                                                                                                             | P0       |
| FR-KT-006 | The system shall allow a kitchen operator to 86 any item, broadcasting the change to all guest menus within 5 seconds.                                                                                                     | P0       |
| FR-KT-007 | The system shall queue tickets locally in the KDS browser when the WebSocket drops and re-sync on reconnect without losing updates.                                                                                        | P1       |
| FR-KT-008 | The system shall support a thermal-printer fallback for sites without a KDS.                                                                                                                                               | P0       |
| FR-KT-009 | The system shall allow a kitchen operator to reject an order that cannot be fulfilled, transitioning `placed → cancelled` with a mandatory reason, reversing any authorisation, and notifying the guest in their language. | P0       |
| FR-KT-010 | The system shall exclude orders flagged `is_synthetic` from the KDS queue, audible alerts, folio posting, and all analytics aggregates.                                                                                    | P0       |

#### 3.2.7 Runner (Domain RN)

| ID        | Requirement                                                                                                          | Priority |
| --------- | -------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-RN-001 | The system shall display a "ready to deliver" queue with room/table, items, allergen notes, and ticket age.          | P0       |
| FR-RN-002 | The system shall allow one-tap claim, on-the-way, and delivered actions.                                             | P0       |
| FR-RN-003 | The system shall fire a guest "runner at the door" push on transition to "on the way" (or "arrived", configurable).  | P0       |
| FR-RN-004 | The system shall fire the tip-after-delivery prompt on transition to "delivered".                                    | P0       |
| FR-RN-005 | The system shall allow marking an item missing/substituted on delivery, triggering the partial-void/refund workflow. | P1       |
| FR-RN-006 | The system shall display room location/floor/directions where available (v1).                                        | P1       |
| FR-RN-007 | The system shall display tip visibility to the runner after delivery.                                                | P1       |

#### 3.2.8 Manager operations (Domain MO)

| ID        | Requirement                                                                                                                                | Priority |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| FR-MO-001 | The system shall show a live overview of in-flight tickets across an outlet, colour-coded by age versus promised ETA.                      | P0       |
| FR-MO-002 | The system shall allow one-tap pause/resume of ordering for an outlet, with a guest-facing message.                                        | P0       |
| FR-MO-003 | The system shall allow one-tap 86 and re-enable of items with reason capture.                                                              | P0       |
| FR-MO-004 | The system shall allow refunds/voids/comps with a mandatory reason and approval gating above a configurable threshold.                     | P0       |
| FR-MO-005 | The system shall generate end-of-shift reports covering orders, AOV, void %, comp %, p50/p95 delivery time, top items, and peak-hour heat. | P0       |
| FR-MO-006 | The system shall support happy-hour/promotion pricing (v1).                                                                                | P1       |
| FR-MO-007 | The system shall support staff shift scheduling and section assignment (v2).                                                               | P2       |

#### 3.2.9 Admin configuration (Domain AC)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Priority |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-AC-001 | The system shall support multi-property, multi-outlet management within one account.                                                                                                                                                                                                                                                                                                                                                                                                                    | P0       |
| FR-AC-002 | The system shall maintain a shared dish database per property with per-outlet pricing/availability.                                                                                                                                                                                                                                                                                                                                                                                                     | P0       |
| FR-AC-003 | The system shall provide a menu builder with photos, versioned translations, and allergen/dietary tags.                                                                                                                                                                                                                                                                                                                                                                                                 | P0       |
| FR-AC-004 | The system shall permit per-property configuration of currency, tax, service charge, and gratuity policy.                                                                                                                                                                                                                                                                                                                                                                                               | P0       |
| FR-AC-005 | The system shall generate dynamic QR codes and emit print-ready PDF for placement variants (nightstand, desk, bathroom, table-tent). QR granularity shall be **per room** for in-room dining and **per table** for seated outlets, so that FR-GS-001 can resolve the destination without guest input; generic outlet-level codes shall be supported for standing outlets (pool bar, lobby bar) where no room or table applies.                                                                          | P0       |
| FR-AC-006 | The system shall rotate the signing key or resolution record behind a QR without invalidating printed cards. The printed URL shall carry a **stable opaque identifier**, not a time-limited signature; validity, rotation lineage, and revocation shall be resolved server-side from `QrToken` by `token_hash`.                                                                                                                                                                                         | P0       |
| FR-AC-007 | The system shall implement role-based access: `group_admin, property_admin, manager, waiter, kitchen, bar, runner, front_desk`. The dedicated Super Admin Portal shall present `group_admin` as the Hotel Super Admin, create its first assignment through a setup-code-gated atomic one-time flow, require MFA, and grant it every hotel capability inside its hotel-group scope, including staff lifecycle administration. A property administrator shall not grant, remove, or administer this role. | P0       |
| FR-AC-008 | The system shall support SSO (SAML / OpenID Connect) for group IT and SCIM user lifecycle.                                                                                                                                                                                                                                                                                                                                                                                                              | P1       |
| FR-AC-009 | The system shall provide PMS, PSP, and KDS/printer integration configuration per property.                                                                                                                                                                                                                                                                                                                                                                                                              | P0       |
| FR-AC-010 | The system shall expose analytics dashboards per property and per outlet (items, AOV, peak hours, delivery time, upsell, abandonment).                                                                                                                                                                                                                                                                                                                                                                  | P1       |
| FR-AC-011 | The system shall provide a queryable audit log.                                                                                                                                                                                                                                                                                                                                                                                                                                                         | P0       |
| FR-AC-015 | The system shall provide data-subject endpoints for staff users — export and erasure — and a consent register showing every `ConsentRecord` with its version, grant, and withdrawal state (NFR-COMP-005).                                                                                                                                                                                                                                                                                               | P0       |
| FR-AC-012 | The system shall support brand theming per property (v1).                                                                                                                                                                                                                                                                                                                                                                                                                                               | P2       |
| FR-AC-013 | The system shall support an optional consolidation into the multi-tenant SaaS variant (one cluster, many hotels) once fleet scale justifies it (v2). See `../docs-saas/`.                                                                                                                                                                                                                                                                                                                               | P2       |
| FR-AC-014 | The system shall expose public versioned webhooks for group integrations (v1).                                                                                                                                                                                                                                                                                                                                                                                                                          | P1       |

#### 3.2.10 Post-order guest experience (Domain PE)

| ID        | Requirement                                                                                                                                                                    | Priority |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| FR-PE-001 | The system shall display order confirmation with ETA in the guest's language.                                                                                                  | P0       |
| FR-PE-002 | The system shall drive a live status tracker via WebSocket without polling.                                                                                                    | P0       |
| FR-PE-003 | The system shall send guest notifications on "runner at the door" and "order ready" via Web Push **and/or SMS** (SMS via Termii is the primary channel in Nigeria — see `14`). | P0       |
| FR-PE-004 | The system shall prompt for tip after delivery.                                                                                                                                | P0       |
| FR-PE-005 | The system shall prompt for rating/feedback after delivery (v1).                                                                                                               | P1       |
| FR-PE-006 | The system shall let the guest reorder or order again (v1).                                                                                                                    | P1       |

#### 3.2.11 Service calling & extras (Domain SC)

| ID        | Requirement                                                                                                             | Priority |
| --------- | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-SC-001 | The system shall let guests request waiter/service at room/table.                                                       | P1       |
| FR-SC-002 | The system shall let guests request the bill at table (v1).                                                             | P1       |
| FR-SC-003 | The system shall support housekeeping / towels / concierge / spa via QR reusing the same real-time infrastructure (v2). | P2       |

#### 3.2.12 FIRS e-invoicing (Domain FE) — Nigeria

FIRS e-invoicing is **mandatory for large taxpayers** (turnover ≥ ₦5bn/year) since 1 Nov
2025 and is phasing to other taxpayers; chain 5-star properties clear the threshold at
group level. The platform implements it as a **pluggable adapter** so each hotel chooses
its FIRS-licensed provider, exactly as it chooses its PSP and PMS vendor. The hotel holds
its own FIRS registration/MBS onboarding and the provider contract; the platform is the
conduit and the processor under NDPA, not the taxpayer.

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Priority |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-FE-001 | The system shall provide a `FirsProvider` adapter interface and at least one concrete provider implementation in MVP, with the selected provider configured per-hotel via `FIRS_PROVIDER` env. Adding a new provider shall not require changes outside its adapter module + the integration config UI.                                                                                                                                                                                                                                  | P0       |
| FR-FE-002 | The system shall classify each taxable order as **B2C**, **B2B**, or **B2G** from the payment/folio target at checkout (room-charge to a corporate folio or a billed-to-company = B2B/B2G; guest card/cash = B2C) and route the transmission accordingly. The classification shall be reviewable by the manager before settlement.                                                                                                                                                                                                      | P0       |
| FR-FE-003 | For **B2C** orders, the system shall transmit the invoice to FIRS MBS via the configured provider **within 24 hours** of issuance, as a fire-and-report worker job. Failures retry with exponential backoff and a DLQ; the manager UI exposes pending transmissions (`NFR-REL-003` style).                                                                                                                                                                                                                                              | P0       |
| FR-FE-004 | For **B2B/B2G** orders, the system shall **gate the issue of the folio/receipt** on FIRS pre-clearance — the folio cannot be issued to the customer before the FIRS reference is returned and stored. If FIRS rejects, the folio is blocked and the manager is alerted to amend or void. This is the order-blocking flow the B2C path does not have.                                                                                                                                                                                    | P0       |
| FR-FE-005 | Every transmission shall be **idempotent** under an `Idempotency-Key` derived from `{order_id, invoice_revision}`; the FIRS reference, FIRS QR, returned status, transmission/clearance timestamps, and provider raw response shall be persisted as an append-only `FirsInvoiceRecord` linked to the order (`07` §3).                                                                                                                                                                                                                   | P0       |
| FR-FE-006 | The receipt (printed, emailed, and on-screen) shall render the **hotel's TIN**, the **FIRS invoice number**, and the **FIRS reference/QR** returned by MBS; for B2B/B2G it shall additionally render the **buyer TIN and name**. The receipt shall not be issuable before the FIRS record is `cleared` (B2B/B2G) or `reported` (B2C).                                                                                                                                                                                                   | P0       |
| FR-FE-007 | A FIRS provider outage shall **not block order placement, food preparation, or delivery**. B2C transmissions queue and reconcile when the link returns. B2B/B2G folio issue is held with a clear manager-facing "awaiting FIRS clearance" state; a documented manual override exists for end-of-shift emergencies and is audit-logged.                                                                                                                                                                                                  | P0       |
| FR-FE-008 | The FIRS adapter shall be isolated behind the same retry/DLQ/reconcile pattern as the PSP and PMS adapters (`05` §4); adapter failures surface on the manager dashboard alongside pending PMS/PSP postings.                                                                                                                                                                                                                                                                                                                             | P0       |
| FR-FE-009 | The FIRS-compliant invoice payload shall include, at minimum: merchant (hotel) TIN, merchant name, merchant address, invoice number, invoice type (B2B/B2C/B2G), buyer TIN and name (B2B/B2G only), line items with description, qty, tax-exclusive unit price, VAT rate and VAT amount, line totals, currency (NGN), issuance timestamp, and the totals matching `FR-CO-003`. The adapter maps this to the provider's required schema; the schema shall be confirmable against the current FIRS MBS specification at integration time. | P0       |
| FR-FE-010 | The admin UI shall provide per-property FIRS configuration: provider selection, credentials (vaulted, never logged), hotel TIN, and a transmission schedule/sandbox toggle. Each property may be configured for `live` or `sandbox/test` mode against the provider so the hotel can rehearse without producing real invoices.                                                                                                                                                                                                           | P0       |
| FR-FE-011 | Properties below the FIRS threshold, or properties outside Nigeria, may **disable** the FIRS adapter (`FIRS_PROVIDER=none`); when disabled, the system emits receipts without FIRS fields and skips all transmissions. The disabled state shall be visible in the admin UI so it is not mistaken for an outage.                                                                                                                                                                                                                         | P0       |
| FR-FE-012 | `FirsInvoiceRecord` and the provider raw response shall be retained per the ~6-year Nigerian financial-record period (`NFR-COMP-006`) and included in the annual archival export (`11` §4.7); they are **never** exported to the central telemetry sink and never expose guest PII beyond what the guest receipt itself carries.                                                                                                                                                                                                        | P0       |
| FR-FE-013 | The adapter shall support the provider's sandbox/test mode end-to-end (transmit, receive reference, store) so smoke tests run during canary without issuing real invoices to FIRS.                                                                                                                                                                                                                                                                                                                                                      | P1       |

#### 3.2.13 Restaurant operations and finance (Domain RO)

| ID        | Requirement                                                                                                                                                                                 | Priority |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-RO-001 | The system shall provide independently installable waiter, kitchen, and bar applications and issue a mobile session only when the user has the exact requested operational role.            | P0       |
| FR-RO-002 | The waiter app shall expose active table/room orders, payment state, guest calls, claim/complete, table transfer, and delivery handoff without exposing provider secrets.                   | P0       |
| FR-RO-003 | The kitchen and bar apps shall expose station-appropriate ticket lines, item completion, status transitions, and reasoned 86 actions; the bar app shall exclude non-bar lines.              | P0       |
| FR-RO-004 | The system shall maintain an ordered, translated, acyclic property menu-category hierarchy and expose populated categories as guest menu navigation.                                        | P0       |
| FR-RO-005 | The system shall atomically merge two or more same-outlet tables, prevent concurrent active double-membership, and retain merge/split actors, times, members, label, and reason.            | P0       |
| FR-RO-006 | The system shall transfer only active orders between tables in the same outlet using optimistic concurrency and an append-only location event.                                              | P0       |
| FR-RO-007 | The system shall manage scoped expense categories, suppliers, drafts, submission, independent approval/rejection, cash linkage, reasoned voids, recurring schedules, and budgets.           | P0       |
| FR-RO-008 | The finance report shall calculate revenue, historical-snapshot COGS, gross profit, approved operating expense, operating contribution, category/day totals, missing costs, and budget use. | P0       |
| FR-RO-009 | The system shall open one business day per outlet with a float, append signed cash movements, calculate expected cash, and close with independently counted cash and retained variance.     | P0       |
| FR-RO-010 | Order-location and cash-movement history shall reject update and delete at the database boundary; a closed business day shall reject further cash movements.                                | P0       |

### 3.3 Performance requirements

| ID           | Requirement                                                                                                                                                                                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-PERF-001 | Menu TTI ≤ 2.5s p95 on 4G mid-tier Android (Lighthouse/field-measured).                                                                                                                                                                                                                                              |
| NFR-PERF-002 | Order placement to KDS ticket appearance ≤ 1s p95.                                                                                                                                                                                                                                                                   |
| NFR-PERF-003 | API read latency: ≤ 150ms p95 cached / ≤ 400ms p95 uncached.                                                                                                                                                                                                                                                         |
| NFR-PERF-004 | Order placement endpoint: ≤ 500ms p95 server time.                                                                                                                                                                                                                                                                   |
| NFR-PERF-005 | _(moved to Annex A — human-bounded)_                                                                                                                                                                                                                                                                                 |
| NFR-PERF-006 | _(moved to Annex A — human-bounded)_                                                                                                                                                                                                                                                                                 |
| NFR-PERF-007 | Each hotel stack shall sustain ≥ 200 concurrent menu sessions, **≥ 120 concurrent WebSocket connections** (≈15 staff + ≈70 guest order trackers, with headroom), and ≥ 200 orders/hour peak, verified by k6 against a single 2-vCPU stack. Fleet-wide capacity is N × this because each hotel runs on its own stack. |
| NFR-PERF-008 | Menu HTML (gzip/brotli) transfer ≤ 80 KB.                                                                                                                                                                                                                                                                            |
| NFR-PERF-009 | Top-fold menu photos ≤ 30 KB each, AVIF/WebP, responsive sizes, lazy-loaded.                                                                                                                                                                                                                                         |

### 3.4 Reliability, availability, scalability

| ID          | Requirement                                                                                                                                                                                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-REL-001 | Ordering API availability **≥ 99.5% monthly** per hotel (≈3.6h/month), measured by the external synthetic monitor, excluding the scheduled update window. This is what a single-VPS, single-replica stack delivers; 99.9% is not claimable without redundancy and must not appear in customer contracts. See `05` §7.                     |
| NFR-REL-002 | Kitchen tickets buffered in browser on WS drop; no loss on reconnect.                                                                                                                                                                                                                                                                     |
| NFR-REL-003 | Failed PMS folio posts retried with exponential backoff and DLQ; reconciliation UI exposes failures.                                                                                                                                                                                                                                      |
| NFR-REL-004 | Refunds/voids idempotent; safe to retry.                                                                                                                                                                                                                                                                                                  |
| NFR-REL-005 | PostgreSQL backup RPO **≤ 15 minutes**, achieved by continuous WAL archiving to the central encrypted bucket alongside the nightly `pg_dump`, on **both** the containerised-Postgres cloud default and the on-prem appliance. Where a hotel opts into managed Postgres, PITR supersedes this and RPO is ≤ 5 min. Restore drill quarterly. |
| NFR-REL-006 | RTO ≤ 4 hours for a single hotel stack from total host loss, by rebuilding from the image + `hotel.env` + latest dump and WAL replay. Rehearsed in the DR runbook (`11` §4.7); the 4h figure reflects unattended VPS re-provisioning, not a hot standby.                                                                                  |
| NFR-REL-007 | Per-hotel isolation: a failure in one hotel's stack cannot affect any other hotel. Within an instance, per-property/outlet isolation: an integration failure pauses only that outlet.                                                                                                                                                     |
| NFR-REL-008 | A hotel stack shall handle peak load on a single 2-vCPU instance; the stateless API design + the Valkey Socket.io adapter permit horizontal scaling if ever needed, but it is not required at single-hotel scale.                                                                                                                         |

### 3.5 Security requirements

| ID          | Requirement                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-SEC-001 | QR payloads carry a stable opaque identifier plus an HMAC the server alone can mint; validity and revocation are resolved server-side per FR-AC-006, so rotation never invalidates a printed card.                                                                                                                                              |
| NFR-SEC-002 | The QR resolves to a host on a domain the hotel controls; no third-party shortener/redirector.                                                                                                                                                                                                                                                  |
| NFR-SEC-003 | Guest session cookie: HttpOnly, Secure, SameSite=Lax; signed bearer companion.                                                                                                                                                                                                                                                                  |
| NFR-SEC-004 | Staff auth: short-lived JWT access + rotating refresh; role claims enforced.                                                                                                                                                                                                                                                                    |
| NFR-SEC-005 | Mandatory MFA for any role with refund/comp authority.                                                                                                                                                                                                                                                                                          |
| NFR-SEC-006 | Step-up auth for refunds/voids/comps above policy threshold.                                                                                                                                                                                                                                                                                    |
| NFR-SEC-007 | Per-hotel isolation: each hotel runs in its own Docker stack with its own Postgres/Valkey; cross-hotel data access impossible by construction. Within an instance, `propertyId` scoping enforced in the service layer prevents cross-property access.                                                                                           |
| NFR-SEC-008 | Rate-limiting per QR token, per IP (guest) and per user (staff); abuse signals alert.                                                                                                                                                                                                                                                           |
| NFR-SEC-009 | Strict CSP, HSTS, secure headers; subresource integrity; TLS 1.2+ everywhere.                                                                                                                                                                                                                                                                   |
| NFR-SEC-010 | Secrets in a vault; rotation automated where supported; no secrets in images or client bundles.                                                                                                                                                                                                                                                 |
| NFR-SEC-011 | Dependency scanning (SCA), SAST, DAST, container scanning in CI; SBOM per release.                                                                                                                                                                                                                                                              |
| NFR-SEC-012 | **Annual** third-party penetration test of the platform image, plus a re-test after any major release that changes auth, payments, or the QR/session model. Per-customer onboarding is gated by the **security checklist** in `09` §10, not by a bespoke pen test — a per-customer test is not fundable at the per-hotel cost model in `11` §6. |
| NFR-SEC-014 | Third-party components shipped inside the customer-installed appliance image shall carry OSI-approved permissive licences, or their obligations shall be documented and cleared before release. Valkey is used in place of Redis for this reason (`06` §3).                                                                                     |
| NFR-SEC-013 | Immutable, append-only audit log of all sensitive actions.                                                                                                                                                                                                                                                                                      |

### 3.6 Compliance requirements

| ID           | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-COMP-001 | Allergen disclosure field translations human-reviewed and versioned; never silently machine-translated.                                                                                                                                                                                                                                                                                                                                               |
| NFR-COMP-002 | Per-property configurable allergen set (EU-14 / US-9 / other).                                                                                                                                                                                                                                                                                                                                                                                        |
| NFR-COMP-003 | Card data never traverses platform servers (PSP hosted fields); PCI scope SAQ-A target.                                                                                                                                                                                                                                                                                                                                                               |
| NFR-COMP-004 | 3-D Secure applied to card flows per PSP/region rules.                                                                                                                                                                                                                                                                                                                                                                                                |
| NFR-COMP-005 | GDPR + NDPA: lawful basis recorded, consent for analytics and SMS granular and withdrawable, DSAR support for staff users (FR-AC-015). Each deploying hotel is the data controller and is responsible for its own NDPC registration and DPO appointment; the platform surfaces the workflows that support those obligations.                                                                                                                          |
| NFR-COMP-006 | Data retention configurable per property and per record class per local tax/regulatory law. **Backup retention shall satisfy the longest applicable record class** — the 7-daily / 4-weekly / 12-monthly cycle in `11` §4.7 covers operational recovery only; financial records subject to the ~6-year Nigerian retention expectation shall additionally be preserved by an annual archival export retained for that full period.                     |
| NFR-COMP-010 | The platform shall implement FIRS e-invoicing (Domain FE, §3.2.12) as a pluggable adapter with at least one FIRS-licensed provider shipping in MVP and the hotel selecting its provider at provisioning. The hotel is the FIRS taxpayer/controller; the platform is the processor. B2C reporting ≤ 24h; B2B/B2G pre-clearance gates folio issue. Schema confirmed against the current FIRS MBS technical specification at integration time (`14` §1). |
| NFR-COMP-007 | Data-residency satisfied by per-hotel deployment (chosen cloud region, e.g. AWS `af-south-1`, or on-prem appliance on the property's own hardware).                                                                                                                                                                                                                                                                                                   |
| NFR-COMP-008 | WCAG 2.1 AA conformance verified per release.                                                                                                                                                                                                                                                                                                                                                                                                         |
| NFR-COMP-009 | Allergen incident protocol: freeze, escalate to F&B manager, audit-log entry.                                                                                                                                                                                                                                                                                                                                                                         |

### 3.7 Usability & accessibility

| ID          | Requirement                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------- |
| NFR-USE-001 | The guest flow from scan to order placement is completable in ≤ 7 taps for a single-item order.                 |
| NFR-USE-002 | _(moved to Annex A — human-bounded)_                                                                            |
| NFR-USE-003 | All surfaces operable via keyboard, screen-reader compatible, contrast WCAG AA, no information by colour alone. |
| NFR-USE-004 | Multilingual UI for staff dashboards (v1).                                                                      |
| NFR-USE-005 | Helpful, locale-appropriate error messages on every guest flow.                                                 |

### 3.8 Localisation & internationalisation

| ID           | Requirement                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| NFR-L10N-001 | Menu, allergen disclosure, ETAs, push/SMS notifications, and receipts localised to each supported guest language. |
| NFR-L10N-002 | Currency, tax, and number formatting per property + guest locale.                                                 |
| NFR-L10N-003 | Multi-currency display per guest locale (v1).                                                                     |
| NFR-L10N-004 | RTL support where applicable.                                                                                     |

### 3.9 Maintainability & operability

| ID            | Requirement                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-MAINT-001 | Codebase organised as a monorepo sharing typed contracts across surfaces — **Turborepo + pnpm** for the recommended TypeScript stack (`06`), where the contract is a zod schema consumed directly. On an alternative stack the equivalent typed client shall be generated and its drift gated in CI.                                                                                   |
| NFR-MAINT-002 | OpenAPI generated from the contract definitions and kept versioned; typed client generated for every non-TypeScript consumer.                                                                                                                                                                                                                                                          |
| NFR-MAINT-003 | Structured logs with correlation IDs propagated across API ↔ WS ↔ worker ↔ integrations.                                                                                                                                                                                                                                                                                               |
| NFR-MAINT-004 | Distributed tracing (OpenTelemetry) spanning guest → API → DB → worker → PMS/PSP.                                                                                                                                                                                                                                                                                                      |
| NFR-MAINT-005 | Synthetic monitoring against each hotel's branded domain at **5-minute** intervals. The full scan→order→KDS journey shall run **hourly** and shall place only orders flagged `is_synthetic` (FR-KT-010); the 5-minute check is a read-only scan→menu probe that places no order. A synthetic order shall never reach a kitchen display, a printer, a folio, or an analytics aggregate. |
| NFR-MAINT-006 | Runbooks for deploy/rollback, PMS failure, allergen incident, token rotation, and property onboarding/offboarding must exist before prod.                                                                                                                                                                                                                                              |
| NFR-MAINT-007 | Backups verified by restore drill at least quarterly.                                                                                                                                                                                                                                                                                                                                  |

### 3.10 Design constraints

| ID             | Requirement                                                                                                                                                                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-DESIGN-001 | No native guest app for v1 (PWA only).                                                                                                                                                                                                                                                 |
| NFR-DESIGN-002 | Single-tenant per hotel (own Postgres and own Valkey per stack). Within an instance, data scoped by `propertyId` and enforced in the service layer + ORM middleware. The `propertyId` field also makes a future pivot to the multi-tenant SaaS variant a no-op.                        |
| NFR-DESIGN-007 | Schema migrations shall run in a **dedicated one-shot service holding a Postgres advisory lock**, never in the entrypoint of a replicated application container — `api`, `ws`, and `worker` share one image and would otherwise migrate concurrently on a rolling restart (`11` §4.5). |
| NFR-DESIGN-003 | Money stored as integer cents with explicit currency; never float.                                                                                                                                                                                                                     |
| NFR-DESIGN-004 | Translations stored as rows, not JSON-blob fields.                                                                                                                                                                                                                                     |
| NFR-DESIGN-005 | Real-time is notification only; PostgreSQL is the source of truth.                                                                                                                                                                                                                     |
| NFR-DESIGN-006 | External integration failures degrade gracefully; ordering continues while reconciliation occurs out-of-band.                                                                                                                                                                          |

---

## 4. Verification, traceability, acceptance

### 4.1 Verification methods

| Method                             | Used for                                                                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests                         | FR/NFR logic, state machine, pricing, allergen-conflict guard, idempotency                                                                                                         |
| Integration tests (testcontainers) | API endpoints, ORM, Valkey, queue jobs                                                                                                                                             |
| E2E tests (Playwright)             | Guest journey scan → cart → order → KDS accept → runner deliver → tip                                                                                                              |
| Contract tests                     | PMS, PSP, SMS, and **FIRS** adapters via record/replay (VCR fixtures), including the B2B pre-clearance blocking path and the B2C 24h-reporting path                                |
| Performance tests (k6)             | NFR-PERF-001..004, 008, 009 — the FIRS B2C reporting path is fire-and-report and shall not gate `POST /orders`; B2B pre-clearance is gated but excluded from this budget by design |
| Load tests                         | NFR-PERF-007 capacity, including the WebSocket concurrency floor                                                                                                                   |
| Operational observation (Annex A)  | KPIs — reported monthly, never a release gate                                                                                                                                      |
| Accessibility audit (axe)          | NFR-COMP-008 / NFR-USE-001..005                                                                                                                                                    |
| Security review + pentest          | NFR-SEC-001..014 — includes the FIRS adapter's handling of provider credentials and transmission payloads                                                                          |
| Backup restore drill               | NFR-REL-005 / NFR-MAINT-007 — for B2B/B2G includes a FIRS-cleared order in the replay                                                                                              |
| Backup restore drill               | NFR-REL-005 / NFR-MAINT-007                                                                                                                                                        |
| Field measurement (RUM)            | NFR-PERF-001 in real guest conditions                                                                                                                                              |

### 4.2 Traceability (requirement → feature doc)

| Domain                        | SRS §                     | Feature doc                                                                                                              |
| ----------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Guest onboarding              | §3.2.1                    | `03-features.md` §1.1                                                                                                    |
| Catalog & menu                | §3.2.2                    | `03-features.md` §1.2                                                                                                    |
| Cart & ordering               | §3.2.3                    | `03-features.md` §1.3                                                                                                    |
| Payment                       | §3.2.4                    | `03-features.md` §1.4                                                                                                    |
| Order lifecycle               | §3.2.5                    | `04-user-flows.md` §3                                                                                                    |
| Real-time kitchen             | §3.2.6                    | `03-features.md` §2                                                                                                      |
| Runner                        | §3.2.7                    | `03-features.md` §3                                                                                                      |
| Manager ops                   | §3.2.8                    | `03-features.md` §4                                                                                                      |
| Admin config                  | §3.2.9                    | `03-features.md` §5                                                                                                      |
| Post-order guest              | §3.2.10                   | `03-features.md` §1.5                                                                                                    |
| Service calling               | §3.2.11                   | `03-features.md` §1.6                                                                                                    |
| FIRS e-invoicing              | §3.2.12                   | `14-nigeria-market-fit.md` §1, `05-architecture.md` §4, `07-data-model.md` §3.1, `08-api-contracts.md` §3 (admin config) |
| Restaurant operations/finance | §3.2.13                   | `03-features.md` §4-5, `07-data-model.md` §2-3, `08-api-contracts.md` §2-3, `18-restaurant-operations.md`                |
| Performance                   | §3.3                      | `05-architecture.md` §6                                                                                                  |
| Reliability                   | §3.4                      | `05-architecture.md` §7 + `11-deployment.md` §4.7                                                                        |
| Security                      | §3.5                      | `09-security-compliance.md` §2-8                                                                                         |
| Compliance                    | §3.6                      | `09-security-compliance.md` §5-6, §10                                                                                    |
| Usability & accessibility     | §3.7                      | `03-features.md` §6 (N-06) + `04-user-flows.md` §1                                                                       |
| Localisation                  | §3.8                      | `14-nigeria-market-fit.md` §4                                                                                            |
| Maintainability & operability | §3.9                      | `11-deployment.md` §4.7, §5 + `06-tech-stack.md` §7                                                                      |
| Design constraints            | §3.10                     | `05-architecture.md` §1-2 + `07-data-model.md` §9                                                                        |
| Nigeria-specific overrides    | §3.4, §3.6, §3.8, §3.2.12 | `14-nigeria-market-fit.md` (authoritative for the Nigerian operating context)                                            |

**Bidirectional traceability.** Each requirement ID above shall appear in at least one
automated test name or manual-evidence record; CI publishes a coverage report of
requirement-ID → test-case and fails the build on any P0 requirement with no linked
evidence. Requirements with no downstream test and no feature-doc anchor are treated as
defects in this document, not as optional work.

### 4.3 Acceptance criteria (per release gate)

A release passes acceptance when:

1. Every P0 functional and non-functional requirement has a passing automated test or
   documented manual evidence in CI.
2. No open P0 defect; P1 defects triaged with owners.
3. Machine-measurable performance budgets (NFR-PERF-001..004, 007..009) green at p95 on
   staging. Annex A KPIs are **not** part of this gate — they are human-bounded and cannot
   be observed on staging.
4. Security review complete for changes touching auth, payments, allergens, PII, or
   **FIRS adapter credentials/payloads**.
5. Accessibility audit passes WCAG 2.1 AA.
6. Runbooks updated; observability dashboards + alerts in place — including a FIRS
   transmission dashboard (pending/cleared/reported/failed by provider).
7. Compliance checklist (`09-security-compliance.md` §10) complete for any newly onboarded
   property — including the FIRS items (provider selected, hotel TIN configured, sandbox
   smoke-test passed, B2B/B2G folio gating demonstrated).
8. **For any Nigerian property at or above the ₦5bn FIRS threshold at group level**,
   receipts issued in the property's first real service shall carry the FIRS reference/QR
   and the hotel TIN, and a B2B/B2G folio shall not issue without FIRS clearance.

### 4.4 Change control

Changes to P0/P1 requirements require stakeholder sign-off (product, security, F&B ops,
group IT where applicable) and a new SRS revision with a changelog entry. P2
requirements may be re-prioritised by engineering + product without sign-off escalation.

### 4.5 Open issues / TBD

- Final list of supported guest languages is property-specific. Nigerian baseline: EN,
  Pidgin (pcm) as the first reviewed set; Yoruba (yo), Hausa (ha), Igbo (ig) next;
  international languages (FR, DE, ES, PT-BR, ZH-CN, JA, AR) added at chain properties.
  See `14-nigeria-market-fit.md` §4.
- PMS adapter roster: `local_ledger` and `none` are **MVP** for the Nigerian market;
  Oracle Opera + Mews for chain 5-stars; Cloudbeds and SIHOT best-effort. See `14` §3.
- Exact deferred-capture window per property policy — implementation leaves it configurable.
- **FIRS MBS schema versioning.** The MBS technical specification is current at
  integration; it will amend (post-Nov-2025 the regime extends to non-large taxpayers).
  The adapter is to be versioned against the FIRS schema it was certified against, and each
  certification re-test is gated by the §4.3 acceptance criterion. **No longer treated as a
  legal question** — engagement of Nigerian tax counsel and a FIRS-licensed provider is now
  an onboarding step in `09` §10 and `10` Sprint M-2, not a pre-build blocker. The platform's
  scope is the adapter and the transmission; the hotel's scope is FIRS registration, TIN, and
  the provider contract — same liability split as NDPA (`14` §8).
- **Industry-research citations.** Every headline figure in `02` that drives a requirement —
  notably the 2.5s abandonment threshold behind NFR-PERF-001 — currently traces to vendor
  marketing rather than primary research. Replace with dated primary sources before this
  SRS leaves Draft status.

---

## 5. Revision history

| Rev | Date       | Author       | Summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Sign-off   |
| --- | ---------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1.0 | —          | Product lead | Initial draft of the single-tenant per-hotel SRS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —          |
| 1.1 | 2026-08-08 | Product lead | Consistency and standards pass. Availability 99.9%→99.5% and RTO 1h→4h to match the single-VPS topology; RPO restated as ≤15 min via WAL archiving on both variants; per-customer pen test replaced by an annual test plus the `09` §10 checklist; synthetic monitoring split into a 5-min read-only probe and an hourly flagged-order journey; human-bounded targets moved to Annex A and removed from the §4.3 release gate; tax presentation fixed to tax-inclusive with a non-additive "of which VAT" line; added FR-GS-007..009 (SMS consent and phone retention), FR-KT-009 (kitchen reject), FR-KT-010 (synthetic-order suppression), FR-AC-015 (DSAR/consent register), NFR-SEC-014 (appliance licence hygiene), NFR-DESIGN-007 (migration advisory lock), NFR-COMP-010 (FIRS, open); QR granularity and rotation semantics resolved; traceability extended to all NFR domains with a bidirectional CI gate; scope range corrected to `01`–`14`; unused `RSA` definition removed; malformed §3.8 table header repaired. | Pending    |
| 1.2 | 2026-08-10 | Product lead | FIRS e-invoicing promoted from open question to committed P0 requirement (Domain FE, §3.2.12). Added `IF-X-006` (pluggable FIRS provider adapter); `NFR-COMP-010` rewritten as a committed requirement; added FR-FE-001..013 (pluggable adapter with hotel's choice of provider; B2C reporting ≤24h; B2B/B2G pre-clearance gating folio issue; idempotent transmission with retry/DLQ; FIRS reference rendered on receipt; failure isolated from order/kitchen flow; adapter sandbox/test mode; disable-able for sub-threshold/non-Nigerian properties; FIRS records retained ~6y; record/replay contract tests). Boundary diagram updated. §4.3 acceptance gate adds FIRS dashboard + receipt/ref + B2B gating demonstration. §4.5 removes FIRS from the open list; FIRS schema versioning stays. Verification methods extended to the FIRS adapter including the two transmission paths. Traceability extended to Domain FE. Last reviewed date bumped to 2026-08-10.                                                         | Pending    |
| 1.3 | 2026-09-05 | Product lead | Introduced an experimental platform-operator control-plane proposal. This proposal was removed from the active single-hotel product scope in v1.5 and retained only as future SaaS planning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Superseded |
| 1.4 | 2026-09-05 | Product lead | Added Domain RO (FR-RO-001..010): independent role-bound waiter/kitchen/bar apps, menu-category hierarchy and guest navigation, concurrency-safe table merge/split and order transfer history, controlled expense/recurring/budget/report workflows, and append-only business-day cash closeout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Pending    |
| 1.5 | 2026-09-06 | Product lead | Corrected the owner boundary: the dedicated Super Admin Portal is the single hotel's full-control `group_admin` command centre, uses the hotel identity and audit model, owns first-account setup and staff access, and has no active tenant/fleet control plane. Future multi-tenant operations remain in `../docs-saas/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Pending    |

Sign-off required from product, security, and F&B ops before this revision leaves Draft
(§4.4). Rev 1.1 changes NFR-REL-001, which appears in customer-facing SLA language — legal
review is required before it is quoted in a contract.

---

## Annex A — Operational KPIs (not requirements)

These targets depend on **human** performance and on how a property staffs its shift. They
are not verifiable properties of the system, so under ISO/IEC/IEEE 29148 they are not
requirements. They are reported monthly per property from `OrderEvent` timestamps and are
used for service reviews and for the `01` §5 success metrics — **never as a release gate**.

| ID      | KPI                                                                         | Target                         | Was          |
| ------- | --------------------------------------------------------------------------- | ------------------------------ | ------------ |
| KPI-001 | KDS ticket acknowledgement, median                                          | ≤ 15s                          | NFR-PERF-005 |
| KPI-002 | Ready → delivered, median, in-room dining under normal load                 | ≤ 10 min                       | NFR-PERF-006 |
| KPI-003 | New kitchen operator can acknowledge and advance a ticket after instruction | ≤ 5 min                        | NFR-USE-002  |
| KPI-004 | Share of in-room orders placed via QR rather than phone                     | 60–80% by end of first quarter | `01` §5      |
| KPI-005 | Cart → order conversion after scan                                          | ≥ 35%                          | `01` §5      |

Where a KPI is missed persistently, the corrective action is operational (staffing, training,
placement) or a design change raised as a new requirement — not a defect against the current
release.
