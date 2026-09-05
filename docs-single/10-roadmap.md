# 10 — Roadmap & Phased Delivery (Single-Tenant Per-Hotel)

> **Doc control** — Status: Draft v1.2 · Owner: Platform lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

The roadmap respects the MVP cut-line in `03-features.md` and the 5-component bar from the
industry research (`02`). It is sequenced for the **single-tenant per-hotel Docker** model
(`11-deployment.md`) targeting the Nigerian market (`14-nigeria-market-fit.md`). Adding
scope early is the top risk to the launch date and the 2.5-second menu budget — protect the
MVP ruthlessly.

## Team and estimate assumptions (read first)

**The durations below are meaningless without this.** Earlier revisions gave week counts
with no stated team, which made them unverifiable — and, on inspection, optimistic.

Estimates assume a **dedicated team of five**:

| Role | Count | Scope |
|------|------:|-------|
| Full-stack TypeScript engineers | 3 | guest PWA, staff SPA, NestJS API, workers |
| Platform / DevOps engineer | 1 | fleet machinery, CI, observability, appliance |
| Product / F&B domain owner | 1 | menu model, allergen review, PMS and PSP liaison, canary property relationship |

Plus, **not** counted in the durations and each capable of pushing the date if unresolved:
- Design (guest UI and KDS) — assumed available part-time from the start.
- A **security reviewer** for the annual pen test and the `09` §10 checklist.
- **Nigerian legal and tax counsel** for `NFR-COMP-010` (FIRS e-invoicing) and NDPC
  registration guidance. This is a **launch blocker on the critical path** — start it in
  Phase 1, not at go-live.
- A **friendly canary property** contractually willing to run a real service on a v1 system.

**Calibration.** Phase 1 at 8 weeks for a team of five covers roughly 40 person-weeks
against nine MVP deliverables including two external integration families (PMS, PSP), a
realtime kitchen surface, a WCAG audit, and NDPA scaffolding. Treat 8 weeks as the
**aggressive end**; 11–13 is the realistic band if PMS or PSP certification slips, which it
usually does. Re-baseline after Sprint M-2, when the first real Paystack and PMS integrations
have been exercised, rather than defending the original number.

## Phase 0 — Foundations (≈ 3 weeks)

Goal: empty but real system, deployable end to end, plus the fleet machinery to roll it to
the first canary hotel. Both tracks run in parallel.

**Product foundations:**
- Turborepo + pnpm monorepo skeleton per `06-tech-stack.md` §6.
- NestJS API skeleton with healthcheck, config, structured logging, and `openapi.json`
  generated from the zod contracts in `packages/contracts`.
- Prisma schema v1 from `07-data-model.md` against PostgreSQL 17; **the one-shot
  advisory-locked `migrate` service from day one** (`11` §4.5) — retrofitting this after
  hotels are live is far harder than starting with it.
- Guest Next.js app shell with one SSR route; staff Vite SPA shell with login.
- Docker compose dev stack (postgres, valkey, minio); CI on GitHub Actions (lint, typecheck,
  unit tests, licence check per `NFR-SEC-014`); observability pipeline stub.

**Fleet foundations (on the critical path for hotel #1):**
- Private image registry (GHCR) with scoped, read-only pull tokens per hotel.
- Template `docker-compose.yml` parameterised by `hotel.env` — one file used by every hotel,
  including `TZ` (`11` §3).
- Per-hotel config repo template + `provision.sh`; secrets pulled from the team vault.
- **Diun** notifier with read-only `docker.sock`, reporting to the control plane (`11` §4.2).
- Portainer (CE or Business) with Edge Agent enrolment; one dashboard for the fleet;
  per-node licensing checked against projected fleet size.
- Backup service doing nightly dumps **and WAL archiving**; central encrypted bucket.
- OTel/Loki sink with the PII scrubber on the export path; per-hotel dashboards; the
  two-tier synthetic monitor (`11` §4.7) parameterised by hotel domain.

Exit criteria: `make up` runs everything locally; CI green including the licence check; an
image deploys to a canary VPS via the Portainer webhook with `migrate` gating startup; the
5-minute synthetic probe confirms it alive.

## Phase 1 — MVP (≈ 8 weeks)

Everything tagged `MVP` in `03-features.md`, with the Nigerian deltas from `14` (Paystack,
Termii SMS, `local_ledger` PMS adapter, VAT 7.5%, on-prem appliance variant as a premium
SKU).

### Sprint M-1 — Catalog & menu rendering
- Admin: property/outlet/menu-item/translation/outlet-menu CRUD.
- Allergen/dietary tags + structured EU-14/US-9; Nigeria starts EN + Pidgin reviewed.
- Guest: `/session` from signed QR, `/menu` SSR/ISR in guest language, dietary filter,
  daypart selection, item detail.
- QR generation admin tool + print-ready PDF (nightstand/desk/bathroom/table-tent).
- Non-functional beat: <2.5s menu TTI on 4G (instrument + budget).

### Sprint M-2 — Cart, pricing, order placement, Nigerian payments, FIRS adapter
- Cart + modifiers + notes; allergen-conflict guard; transparent price breakdown —
  **tax-inclusive menu price with VAT disclosed non-additively**, additive service charge,
  NGN as integer kobo (`FR-CO-003`, worked example in `08` §7). Unit-test the rounding.
- **FIRS e-invoicing adapter** built alongside the PSP adapter — same adapter shape, same
  retry/DLQ/reconcile pattern. At least one concrete FIRS-licensed provider wired end-to-end;
  the `FirsProvider` interface in place so additional providers in v1 need no app-code change
  (`FR-FE-001`). B2C 24h fire-and-report worker; B2B/B2G pre-clearance gating folio issue
  (`FR-FE-003/004`). `sandbox` mode proven for canary (`FR-FE-013`).
- **Nigerian tax/legal engagement runs in parallel with this build** — confirm the latest
  FIRS MBS schema against the certified provider, confirm the hotel's group threshold
  position, and get the hotel's TIN + provider contract paperwork started. Re-baseline the
  sprint exit if certification slips.
- Owner-acquired (still the hotel's responsibility, surfaced in onboarding): hotel FIRS
  registration, MBS onboarding, hotel TIN, the provider contract itself. Same liability split
  as NDPA (`14` §8).
- Order placement with idempotency; `OrderEvent` lifecycle log; revision protocol.
- Payment: **room-charge** via `local_ledger` (and Opera/Mews where the hotel has one)
  **and** **card** via **Paystack** (Flutterwave as the second adapter) PSP-hosted fields;
  deferred capture option. USSD / Pay-by-Bank surfaced per PSP support.
- Per-property RBAC + audit log on all sensitive actions.

### Sprint M-3 — Realtime kitchen + runner
- Socket.io gateway inside the NestJS process with the Valkey adapter; room namespaces per
  `05` §3. **Load-test against ~120 concurrent sockets, not ~15** (`05` §3).
- KDS route: ticket queue, accept→preparing→ready, per-item status, allergen flags, alerts,
  **reject-with-reason** (`FR-KT-009`), and `is_synthetic` suppression (`FR-KT-010`).
- Runner mobile route: ready queue, claim, on-the-way (guest push), delivered (tip prompt).
- **SMS via Termii** for order confirmed / out-for-delivery / runner-at-door, gated on the
  **explicit opt-in consent flow** and its retention sweep (`FR-GS-008/009`) — build the
  consent path in the same sprint as the sender, not after. Web Push where supported.
- Guest live tracker + ETA; reconnect/resync protocol; one-tap 86 + outlet-pause.

### Sprint M-4 — Management, payout, hardening, canary live
- Manager live board; refund/void/comp with reason + approval + audit.
- End-of-shift report; basic analytics (orders, AOV, void%, delivery p50/p95).
- Folio posting worker (idempotent, retry, DLQ, reconcile) for the PMS adapter in use.
- Rate limit + WAF at edge; CSP + headers; secrets vaulted; SAST/DAST + dependency scan in CI.
- WCAG 2.1 AA audit; NDPA scaffolding — consent register, retention sweep **verified to
  actually delete**, DSAR export/erasure for staff (`FR-AC-015`).
- Per-hotel load test (k6): ~200 concurrent menu sessions, **~120 concurrent WebSockets**,
  ~200 orders/hour, plus a fleet-scale synthetic confirming central observability handles N.
- **Rehearse the release runbook end to end in canary, including a rollback that crosses a
  migration** (`11` §4.6 step 8). Do this before a paying customer, not after.
- **FIRS adapter smoke-test** in canary: a real B2C order produces a `reported` FIRS record
  + receipt with FIRS QR; a sandbox B2B/B2G order demonstrates pre-clearance folio gating.
- **Canary property goes live** with the phone-order path still staffed through the quarter.

Exit criteria: a 5-star property can run a full room-service shift on its own Docker stack
with QR ordering, real-time KDS, runner delivery, room-charge + card, tip-after-delivery,
and manager ops — all P0 features demonstrably working; central fleet tooling (Portainer,
Diun, backups, observability) holding the canary cleanly.

## Phase 2 — v1 (≈ 6 weeks)

Items tagged `v1` in `03-features.md` plus the operational maturity to onboard multiple
hotels in parallel:
- Upsells/cross-sells, featured/specials, scheduled orders, repeat-last-order, min-order.
- Push for "order ready"; rating + feedback; cancel-within-grace; order-again.
- Service/bill request from guest; auto-route of waiter calls to assigned section.
- KDS: auto-assign to station, daypart override, offline queue + re-sync.
- Runner: room directions/map; mark item missing/sub on delivery.
- Manager: happy-hour/promo pricing; staff shift schedule.
- Admin: SSO (SAML/OIDC) for group IT; full analytics dashboard; multi-currency display;
  brand theming; staff-dashboard multi-language UI.
- **FIRS: additional licensed providers** ship as adapter modules (`FR-FE-001`) — each
  property selects its provider; schema re-certification against the current FIRS MBS spec
  repeated per provider. Coverage extension if FIRS lowers the threshold below ₦5bn.
- Platform: public webhooks; offline-first PWA menu; PDF receipts.
- Fleet: self-serve provisioning script; batch onboarding (5 → 25% → 100% staged rollout);
  on-prem appliance SKU hardened — UPS, restore drill **with point-in-time WAL replay**, and
  the **split-horizon DNS + long-lived certificate** work validated on a real property
  network before the offline guarantee is sold (`11` §2.2).

Exit criteria: ready to onboard **many hotels in parallel** with a repeatable provisioning
+ staged rollout process; canary burn-in discipline (≥6 clean releases) internalised.

## Phase 3 — v2 (≈ open-ended)

- Split payments; loyalty/points redemption at checkout.
- Housekeeping / towels / concierge / spa booking via QR (reuse of real-time + QR-session).
- Route optimisation across runners; proof-of-delivery photo.
- Kitchen-to-guest chat for allergy clarifications.
- **Multi-tenant SaaS consolidation variant** (optional): collapse the per-hotel fleet into
  a single multi-tenant cluster once N hotels justify the consolidation — see
  [`../docs-saas/`](../docs-saas/). The shared `propertyId` discipline means this is an
  ops change, not an app rewrite. The implemented cluster boundary is one hotel group because
  payment, tax, PMS, and identity connectors remain cluster-configured; unrelated operators require
  property/group-scoped connector credentials before sharing a cluster.
- BI/data-warehouse export; native guest mobile app (loyalty-led).
- SSO-driven staff scheduling; reservations handoff to PMS.

## Workstream callouts (cross-cutting)

| Workstream | Runs throughout | Owner |
|-------------|-----------------|-------|
| Performance budget (2.5s menu, <1s order→kitchen) | M-1 onward | Guest + Platform leads |
| Accessibility (WCAG AA) | M-1 onward | Design + Engineering |
| Security & compliance (PCI, NDPA, allergen) | M-2 onward | Security lead |
| Fleet operations (Portainer/Diun/backups/migrations) | Phase 0 onward | Platform lead |
| Observability per hotel + fleet-wide | Phase 0 onward | Platform lead |
| Translation quality + allergen accuracy (EN + Pidgin first) | M-1 onward; v1 review board | F&B product lead |
| PMS/PSP vendor onboarding per property | M-2 onward | Integrations lead |
| FIRS provider onboarding + re-certification per schema release | M-2 onward; v1 onwards for additional providers | Integrations lead + Nigerian tax counsel |

## Risks & mitigations

| Risk | Mitigation |
|------|------------|
| 2.5s budget missed due to photo weight | Strict responsive AVIF/WebP, top-fold-only photos, edge cache; enforce in CI Lighthouse budget |
| Cross-hotel data leakage | One Postgres per hotel stack; `hotel_id`/`property_id` enforcement in code; integration tests per release |
| Bad image rollout breaks every hotel at once | Staged rollout: `:canary` burn-in ≥48h before `:stable-1`; rollback via Portainer webhook; rehearsed runbook |
| **Concurrent migrations corrupt a live hotel's schema** | One-shot advisory-locked `migrate` service gating startup; never migrate from an app entrypoint (`11` §4.5) |
| **Monitoring floods a real kitchen with phantom tickets** | `is_synthetic` suppression proven end to end before canary; 5-min probe is read-only, full journey hourly (`FR-KT-010`) |
| **FIRS e-invoicing turns out to be mandatory late** | Legal engagement starts in M-2, not at go-live; receipt/folio shape kept adapter-shaped so a transmission step can be added |
| **Appliance offline guarantee fails in front of a customer** | Split-horizon DNS + long-lived cert validated per property; degradation ceiling written into the sales material (`11` §2.2) |
| **FIRS provider certification slips** | Adapter pattern means the first provider can be swapped; the hotel picks an alternate provider. Build the first provider early in M-2 so its certification runs in parallel with the rest of the sprint; re-baseline if it slips |
| **FIRS MBS unreachable blocks B2B/B2G folios at end-of-shift** | Folio gating has an audit-logged manual override (`FR-FE-007`); manager dashboard surfaces `awaiting_firs_clearance`; transmission retries with DLQ + reconcile like the PMS path |
| **AWS `af-south-1` cost erodes margin at the bottom of the pricing band** | Per-hotel cost modelled per region (`11` §6); pricing floor set against the AWS column, not the Hetzner one |
| PMS folio posting delays (vendor limits) | Idempotent worker + DLQ + reconcile; `local_ledger` fallback where no formal PMS |
| Allergen mistranslation incident | Human-reviewed, versioned translations; 86+allergen change gates re-serve; red flagged KDS notes |
| Realtime drop causing stale KDS | Browser-local queue + re-sync on reconnect; SLA alerting |
| SMS cost overrun (Termii per-message) | Per-guest opt-out; bundle allowance into pricing; GSM 7-bit + concatenated to keep message count low |
| WAN/grid outage at premium properties | On-prem appliance variant keeps kitchen on LAN; UPS sized for kitchen shift |
| Scope creep into v1/v2 features mid-MVP | Ruthless cut-line enforcement (MVP tag = launch blocker, nothing else) |
| Adoption with older guests | Keep phone-order path open at least one quarter; track QR/phone split monthly |

## Definition of Done (per feature)

- Schema migration additive + backward/forward safe; checked into the per-image migration
  set; **rollback-safety stated explicitly** — if the previous image cannot run against the
  new schema, the release is flagged not-rollback-safe before it leaves canary.
- Unit + integration tests; e2e Playwright for guest-facing flows.
- Requirement IDs linked to test cases; CI fails on a P0 requirement with no evidence
  (`12` §4.2).
- Per-property RBAC verified; audit log on sensitive actions; `hotel_id` context preserved.
- Localisation strings in all supported languages for the property (allergen accuracy verified).
- WCAG AA verified; performance budget regression-check green.
- Documentation updated; observability metrics + alerting added per hotel.
- Security review for anything touching money, allergens, auth, or PII.
- Released through staged rollout (`:canary` → `:stable-1`); rollback runbook current.
