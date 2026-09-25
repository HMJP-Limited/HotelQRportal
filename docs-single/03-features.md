# 03 — Feature Specification

> **Doc control** — Status: Draft v1.4 · Owner: Product lead · Last reviewed: 2026-09-05 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

Features are grouped by surface (Guest / Staff / Kitchen / Admin) and tagged with a
**phase**: `MVP` (launch-blocking), `v1` (first major release after MVP), `v2` (later).
Phase definitions are in `10-roadmap.md`.

Priority legend: **P0** launch-blocking · **P1** important · **P2** nice-to-have.

---

## 1. Guest surface (mobile web, no app, no login)

### 1.1 Onboarding & session

| ID   | Feature                                                          | Phase | Priority | Notes                                                                                                                                                                        |
| ---- | ---------------------------------------------------------------- | ----- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-01 | Scan QR → menu opens in phone browser                            | MVP   | P0       | Encoded URL carries a signed `roomToken` / `tableToken`                                                                                                                      |
| G-02 | No app install, no account, no phone number to order             | MVP   | P0       | PWA install _prompt optional_                                                                                                                                                |
| G-03 | Auto-detect phone language; manual language switcher as fallback | MVP   | P0       | Honor `Accept-Language`; persist choice in session                                                                                                                           |
| G-04 | Outlet auto-detected from QR (in-room vs pool vs lobby bar)      | MVP   | P0       | Outlet-level codes for standing outlets (pool, lobby bar)                                                                                                                    |
| G-05 | Room/table number auto-detected; guest never types it            | MVP   | P0       | Requires **per-room** codes for in-room dining and **per-table** codes for seated outlets — see `07` §1 for why this departs from the per-property recommendation in `02` §2 |
| G-06 | Optional "remember me on this device" for repeat orders in stay  | v1    | P1       | Local storage only, no PII server-side                                                                                                                                       |

### 1.2 Menu browsing

| ID   | Feature                                                                     | Phase | Priority | Notes                                                                   |
| ---- | --------------------------------------------------------------------------- | ----- | -------- | ----------------------------------------------------------------------- |
| G-10 | Dayparted menu (all-day / breakfast / late-night) surfaced by time of day   | MVP   | P0       | Server decides active daypart                                           |
| G-11 | Item cards with photo, name, description, **tax-inclusive** price           | MVP   | P0       | Menu price = what reaches the folio; VAT disclosed, not added (`14` §1) |
| G-12 | Categories + search + quick-scroll                                          | MVP   | P1       |                                                                         |
| G-13 | Structured per-dish allergen tags rendered on the dish page                 | MVP   | P0       | EU-14 / US-9 + dietary filters                                          |
| G-14 | "Safe for me" dietary filter (vegan, halal, kosher, gluten-free, nut-free…) | MVP   | P0       | Combines allergen + dietary tags                                        |
| G-15 | Items 86'd (sold out) hidden/disabled in real time                          | MVP   | P0       | WebSocket push                                                          |
| G-16 | Menu loads in <2.5s on 4G (SSR + edge cache)                                | MVP   | P0       | Performance budget                                                      |
| G-17 | Upsells/cross-sells ("add a side", "make it a meal")                        | v1    | P1       |                                                                         |
| G-18 | Featured / signature items + daily specials                                 | v1    | P2       |                                                                         |
| G-19 | Wine/cocktail pairing suggestions                                           | v2    | P2       |                                                                         |

### 1.3 Cart & ordering

| ID   | Feature                                                                             | Phase | Priority | Notes                                                                                          |
| ---- | ----------------------------------------------------------------------------------- | ----- | -------- | ---------------------------------------------------------------------------------------------- |
| G-20 | Add to cart with modifiers (size, doneness, extras) and special instructions        | MVP   | P0       | Free-text allergy warnings flagged prominently                                                 |
| G-21 | Quantity, notes, remove, edit per line                                              | MVP   | P0       |                                                                                                |
| G-22 | Allergen "conflict" warning if a selected item clashes with declared dietary filter | MVP   | P0       | Hard-stop on confirmed allergen if guest declared it                                           |
| G-23 | Price breakdown: items subtotal, "of which VAT", service charge, gratuity, total    | MVP   | P0       | VAT is a **disclosure** inside the subtotal; service charge is additive (`FR-CO-003`, `08` §7) |
| G-24 | Scheduled order ("deliver at 8am") for breakfast                                    | v1    | P1       | Subject to daypart availability                                                                |
| G-25 | Repeat last order                                                                   | v1    | P1       |                                                                                                |
| G-26 | Min/max order enforcement (e.g. late-night minimum)                                 | v1    | P1       | Configurable per outlet/daypart                                                                |

### 1.4 Checkout & payment

| ID   | Feature                                                                                        | Phase | Priority | Notes                                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------- | ----- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| G-30 | Pay by **room charge** (post to PMS folio)                                                     | MVP   | P0       | Name + room verification                                                                                               |
| G-31 | Pay by **card** (PSP) — card / Apple Pay / Google Pay; **USSD + Pay-by-Bank** surfaced per PSP | MVP   | P0       | PCI scope minimised via PSP hosted fields; Paystack/Flutterwave for Nigeria                                            |
| G-32 | Tip selection — **after delivery**, not before                                                 | MVP   | P0       | Push notification prompts tip                                                                                          |
| G-33 | Order placed without immediate payment (room-charge default)                                   | MVP   | P0       |                                                                                                                        |
| G-34 | Split payment (multiple folios / multiple cards)                                               | v2    | P2       |                                                                                                                        |
| G-35 | Capture buyer `{tin, name}` at checkout when billing to a company folio / banquet              | MVP   | P0       | Triggers the FIRS **B2B/B2G pre-clearance** path (`FR-FE-002/004`, `14` §1.1); absent → treated as B2C fire-and-report |
| G-36 | FIRS reference / QR rendered on the receipt (printed, emailed, on-screen)                      | MVP   | P0       | Receipt not issuable before `cleared` (B2B/B2G) or `reported` (B2C) — `FR-FE-006`                                      |

### 1.5 Post-order experience

| ID   | Feature                                                                           | Phase | Priority | Notes                                                                                    |
| ---- | --------------------------------------------------------------------------------- | ----- | -------- | ---------------------------------------------------------------------------------------- |
| G-40 | Order confirmed with ETA in guest's language                                      | MVP   | P0       |                                                                                          |
| G-41 | Live order status tracker (accepted → preparing → ready → on the way → delivered) | MVP   | P0       | WebSocket                                                                                |
| G-42 | Push notification when runner is at the door                                      | MVP   | P0       | Web Push (service worker) **+ SMS** (Termii, Nigeria — SMS is primary; see `14`)         |
| G-48 | SMS opt-in at checkout — phone + explicit versioned consent, withdrawable         | MVP   | P0       | Prerequisite for G-42's SMS leg; the platform's main guest-privacy surface (`FR-GS-008`) |
| G-43 | Push notification when order is ready                                             | v1    | P1       |                                                                                          |
| G-44 | Tip-after-delivery prompt + receipt                                               | MVP   | P0       |                                                                                          |
| G-45 | Contact/feedback + rating after delivery                                          | v1    | P1       |                                                                                          |
| G-46 | Reorder / order again                                                             | v1    | P1       |                                                                                          |
| G-47 | Cancel within configurable grace window                                           | v1    | P1       | Before kitchen accept                                                                    |

### 1.6 Service calling & extras

| ID   | Feature                                           | Phase | Priority | Notes                            |
| ---- | ------------------------------------------------- | ----- | -------- | -------------------------------- |
| G-50 | "Call waiter / request service" button            | MVP   | P1       | Notifies assigned section server |
| G-51 | Request bill / checkout                           | v1    | P1       | Pairs with card/payment flow     |
| G-52 | Request housekeeping / towels (reuses same infra) | v2    | P2       |                                  |
| G-53 | Concierge / spa booking via QR                    | v2    | P2       |                                  |

---

## 2. Kitchen surface (KDS — tablet/touch screen)

| ID   | Feature                                                                    | Phase | Priority | Notes                                                               |
| ---- | -------------------------------------------------------------------------- | ----- | -------- | ------------------------------------------------------------------- |
| K-01 | Live order tickets queue with room/table, items, modifiers                 | MVP   | P0       |                                                                     |
| K-02 | Allergen flags + special instructions highlighted on ticket                | MVP   | P0       |                                                                     |
| K-03 | One-tap status advance: accept → preparing → ready                         | MVP   | P0       |                                                                     |
| K-04 | Auto-assign to station by item type (hot/cold/bar)                         | v1    | P1       |                                                                     |
| K-05 | Prep time per item → aggregated ETA shown to guest                         | MVP   | P0       |                                                                     |
| K-06 | Bump/park/recall tickets                                                   | MVP   | P1       |                                                                     |
| K-07 | "86 item" toggle that propagates to menu in real time                      | MVP   | P0       | WebSocket broadcast                                                 |
| K-08 | Audible + visual alert for new tickets                                     | MVP   | P0       |                                                                     |
| K-09 | Daypart/availability override per outlet                                   | v1    | P1       |                                                                     |
| K-10 | Kitchen-to-guest chat (clarify allergy, confirm substitute)                | v2    | P2       |                                                                     |
| K-11 | Offline fallback: local queue if WS drops, sync on reconnect               | v1    | P1       |                                                                     |
| K-12 | Print-to-kitchen fallback for sites without KDS                            | MVP   | P0       | Thermal printer integration                                         |
| K-13 | Reject an order the kitchen cannot fulfil, with mandatory reason           | MVP   | P0       | `placed → cancelled`; reverses auth, notifies guest (`FR-KT-009`)   |
| K-14 | Synthetic monitoring orders suppressed from KDS, printer, folio, analytics | MVP   | P0       | Without this, uptime monitoring floods a real kitchen (`FR-KT-010`) |

---

## 3. Runner / server surface (mobile)

| ID   | Feature                                                         | Phase | Priority | Notes                         |
| ---- | --------------------------------------------------------------- | ----- | -------- | ----------------------------- |
| R-01 | "Ready to deliver" queue with room/table, items, allergen notes | MVP   | P0       |                               |
| R-02 | One-tap "claim / on the way / delivered" status                 | MVP   | P0       |                               |
| R-03 | Auto-trigger guest "runner at door" push on "on the way"        | MVP   | P0       |                               |
| R-04 | Room location / floor / directions (map where available)        | v1    | P1       |                               |
| R-05 | section assignment + route optimisation across runners          | v2    | P2       |                               |
| R-06 | Mark item missing / sub upon delivery                           | v1    | P1       | Triggers void/refund workflow |
| R-07 | Photo-of-door / proof of delivery (optional)                    | v2    | P2       |                               |
| R-08 | Tip visibility (post-delivery)                                  | MVP   | P1       |                               |

---

## 4. Staff / F&B manager surface (web)

| ID   | Feature                                                                      | Phase | Priority | Notes                                                                           |
| ---- | ---------------------------------------------------------------------------- | ----- | -------- | ------------------------------------------------------------------------------- |
| M-01 | Live overview of all in-flight orders by outlet                              | MVP   | P0       |                                                                                 |
| M-02 | Daypart + availability windows editor                                        | MVP   | P0       |                                                                                 |
| M-03 | One-tap 86 and re-enable items                                               | MVP   | P0       |                                                                                 |
| M-04 | Modifier / option-set management                                             | MVP   | P0       |                                                                                 |
| M-05 | Happy-hour / promotion pricing                                               | v1    | P1       |                                                                                 |
| M-06 | End-of-shift reports (orders, voids, comps, delivery times)                  | MVP   | P0       |                                                                                 |
| M-07 | Staff shift schedule + section/floor assignment                              | v2    | P2       |                                                                                 |
| M-08 | Refund / void / comp with reason + audit log                                 | MVP   | P0       |                                                                                 |
| M-09 | Pause/stop ordering for an outlet (kitchen down)                             | MVP   | P0       |                                                                                 |
| M-10 | Broadcast pause auto-applies "kitchen temporarily unavailable" to guests     | MVP   | P0       |                                                                                 |
| M-11 | Independent native waiter, kitchen, and bar apps with exact-role sign-in     | v2    | P0       | Distinct bundle IDs; secure rotating session and encrypted offline action queue |
| M-12 | Waiter table/order board, guest-call handling, transfer and delivery handoff | v2    | P0       | Payment state is visible; secrets/provider references are excluded              |
| M-13 | Station-filtered native kitchen/bar rails with item completion and 86        | v2    | P0       | Bar receives only bar-station lines                                             |

---

## 5. Admin / group surface (web)

| ID   | Feature                                                                                                                                                           | Phase | Priority | Notes                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-01 | Multi-property + multi-outlet management                                                                                                                          | MVP   | P0       |                                                                                                                                                         |
| A-02 | Shared dish database across outlets; per-outlet pricing/availability                                                                                              | MVP   | P0       |                                                                                                                                                         |
| A-03 | Menu builder with photos, translations, allergen tags                                                                                                             | MVP   | P0       |                                                                                                                                                         |
| A-04 | Translation management (dish names + descriptions + allergens)                                                                                                    | MVP   | P0       | Versioned, reviewable                                                                                                                                   |
| A-05 | Currency + tax + service-charge + gratuity policy per property                                                                                                    | MVP   | P0       |                                                                                                                                                         |
| A-06 | QR code generation + print-ready PDF (dynamic, per outlet)                                                                                                        | MVP   | P0       |                                                                                                                                                         |
| A-07 | Role-based access (admin, manager, kitchen, runner, front desk)                                                                                                   | MVP   | P0       |                                                                                                                                                         |
| A-08 | User/staff management + invite + SSO                                                                                                                              | MVP   | P1       | Scoped staff directory, one-use activation/recovery, profile and role management, suspension/offboarding, session and MFA reset; OIDC/SCIM for group IT |
| A-09 | PMS integration config (Opera / Mews / Cloudbeds / SIHOT / `local_ledger` / `none`)                                                                               | MVP   | P0       | Folio posting; `local_ledger` default for Nigeria (see `14`)                                                                                            |
| A-10 | Payment provider config (Paystack / Flutterwave for Nigeria; Stripe / Adyen elsewhere)                                                                            | MVP   | P0       |                                                                                                                                                         |
| A-18 | **FIRS e-invoicing provider** config — hotels **choose their provider**; provider credentials vaulted; TIN; mode `live\|sandbox\|disabled`; transmission schedule | MVP   | P0       | Adapter pattern, hotel's choice (`FR-FE-001/010`); disable-able for sub-threshold/non-Nigerian properties (`FR-FE-011`); `14` §1.1                      |
| A-19 | FIRS dashboard — pending/transmitted/cleared/reported/rejected transmissions by provider; DLQ manual-retry; B2B/B2G folio-clearance override                      | MVP   | P0       | Reconciliation view alongside PMS/PSP (`FR-FE-008`)                                                                                                     |
| A-11 | Kitchen printer / KDS hardware config                                                                                                                             | MVP   | P0       |                                                                                                                                                         |
| A-12 | Analytics dashboard (items, AOV, peak hours, delivery time, upsell, abandonment)                                                                                  | v1    | P1       |                                                                                                                                                         |
| A-13 | Audit log of all sensitive actions                                                                                                                                | MVP   | P0       |                                                                                                                                                         |
| A-17 | Consent register + DSAR export/erasure for staff users                                                                                                            | MVP   | P0       | NDPA obligation (`FR-AC-015`, `08` §3)                                                                                                                  |
| A-14 | Brand theming (logos, colours) per property                                                                                                                       | v1    | P2       |                                                                                                                                                         |
| A-15 | Multi-currency display per guest locale                                                                                                                           | v1    | P2       |                                                                                                                                                         |
| A-16 | Webhook/API for group BI / data warehouse export                                                                                                                  | v2    | P2       |                                                                                                                                                         |
| A-20 | Hierarchical translated menu categories and guest quick navigation                                                                                                | v2    | P0       | One optional category per dish; cycle/activation protection                                                                                             |
| A-21 | Table directory editing, atomic merge/split history, and active-order transfer                                                                                    | v2    | P0       | Same-outlet only; concurrency-safe active membership and append-only transfer evidence                                                                  |
| A-22 | Expense categories, suppliers, daily entries, remarks, approval and void lifecycle                                                                                | v2    | P0       | Creator cannot self-approve; cash expenses bind to an open business day                                                                                 |
| A-23 | Recurring expenses, scoped budgets, revenue/COGS/margin/expense reports                                                                                           | v2    | P0       | Idempotent occurrence generation; reports missing historical costs                                                                                      |
| A-24 | Business-day opening float, immutable cash movements, tender count, expected cash and close variance                                                              | v2    | P0       | One open day per outlet; closed history cannot be edited                                                                                                |

---

## 6. Platform / non-functional features

| ID   | Feature                                                                                                  | Phase | Priority | Notes                                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------- | ----- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| N-01 | Real-time via WebSockets (orders, status, 86s)                                                           | MVP   | P0       | Valkey pub/sub for the WS layer (enables multi-instance if ever needed); budget ~120 concurrent sockets, not ~15 (`05` §3) |
| N-02 | REST API + documented OpenAPI spec                                                                       | MVP   | P0       |                                                                                                                            |
| N-03 | Public webhooks for group integrations                                                                   | v1    | P1       |                                                                                                                            |
| N-04 | Offline-first PWA for guest menu (cached catalog)                                                        | v1    | P1       | Order placement still needs network                                                                                        |
| N-05 | Multi-language UI for staff dashboards                                                                   | v1    | P2       |                                                                                                                            |
| N-06 | Accessibility (WCAG 2.1 AA)                                                                              | MVP   | P0       | 5-star expectation + legal risk                                                                                            |
| N-07 | Privacy controls (GDPR / NDPA — consent, data export, erasure)                                           | MVP   | P0       | See `09-security-compliance.md`                                                                                            |
| N-08 | PCI-DSS scope minimisation (PSP-hosted card fields)                                                      | MVP   | P0       |                                                                                                                            |
| N-09 | Observability — metrics, logs, traces, alerts                                                            | MVP   | P0       | See `11-deployment.md`                                                                                                     |
| N-10 | Stateless API design (horizontal scaling available if needed but not required at single-hotel scale)     | MVP   | P0       | One hotel stack handles ~200 orders/hour peak (see `05` §6)                                                                |
| N-11 | Backup + point-in-time recovery: nightly `pg_dump` **plus WAL archiving** on both variants (RPO ≤15 min) | MVP   | P0       | Nightly dumps alone give a 24h RPO — see `11` §4.7, `NFR-REL-005`                                                          |
| N-12 | Multi-tenant SaaS consolidation variant (one cluster, many hotels)                                       | v2    | P2       | Future option; see `../docs-saas/`. Single-tenant per-hotel is the default here.                                           |

---

## 7. MVP cut line (explicit)

The **MVP** is the smallest thing that meets the 5-component bar from the research and is
launch-safe at a 5-star property. It includes all `MVP`-tagged rows above. Concretely, the
MVP must demonstrably deliver:

1. Dynamic QR + signed session, auto room/table/outlet detection, multilingual auto-detect.
2. SSR menu <2.5s, dayparted, with photos, structured allergens, dietary filter.
3. Cart + modifiers + allergen-conflict guard + transparent pricing.
4. Room-charge (PMS) **and** card (PSP) settlement; **FIRS adapter** transmitting B2C within
   24h and gating B2B/B2G folio on clearance (`12` §3.2.12).
5. Real-time KDS, runner queue, status tracker, ETA, runner-at-door push.
6. Tip-after-delivery.
7. Admin/menu builder/QR generation/roles/audit for one property with multiple outlets.
8. Refund/void/comp flow, kitchen reject, outlet pause, instant 86 propagation.
9. Non-functional: WCAG AA, NDPA consent + DSAR, PCI scope minimisation, observability,
   backups with WAL archiving, and synthetic-order suppression.

Everything tagged `v1`/`v2` is deliberately deferred — adding them early compromises the
2.5s load and ship date.
