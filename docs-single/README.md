# Hotel QR Code Ordering Platform — Single-Tenant Per-Hotel Variant (Nigeria)

This documentation set describes the **single-tenant per-hotel** deployment model: each
hotel customer runs its own Docker stack, provisioned from a single shared image, with
**centrally curated updates that each hotel's restart picks up automatically** — see
`11-deployment.md`. The launch market is **Nigeria** (`14-nigeria-market-fit.md`).

The parallel **multi-tenant SaaS** variant (a future consolidation option once the fleet
grows large enough to justify a single shared cluster) lives at
[`../docs-saas/`](../docs-saas/).

---

## Reading order

| #   | Document                                                     | What it answers                                                                                                         |
| --- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 01  | [`01-overview.md`](01-overview.md)                           | What are we building, for whom, and what does success look like?                                                        |
| 02  | [`02-industry-research.md`](02-industry-research.md)         | How do 5-star hotels actually do this today? Benchmarks, stats, vendor teardown.                                        |
| 03  | [`03-features.md`](03-features.md)                           | Full feature list for guests, staff, kitchen, and admin — with MVP phasing.                                             |
| 04  | [`04-user-flows.md`](04-user-flows.md)                       | Guest journey, staff workflows, and the order lifecycle state machine.                                                  |
| 05  | [`05-architecture.md`](05-architecture.md)                   | Internal architecture of one hotel's stack — components, realtime, integrations.                                        |
| 06  | [`06-tech-stack.md`](06-tech-stack.md)                       | Recommended stack for this variant, re-evaluated for single-hotel scale + Nigeria.                                      |
| 07  | [`07-data-model.md`](07-data-model.md)                       | Core entities and relationships (per-hotel DB; `propertyId` scoping).                                                   |
| 08  | [`08-api-contracts.md`](08-api-contracts.md)                 | REST endpoints and WebSocket events.                                                                                    |
| 09  | [`09-security-compliance.md`](09-security-compliance.md)     | Security, allergen / payment / NDPA compliance.                                                                         |
| 10  | [`10-roadmap.md`](10-roadmap.md)                             | Phased delivery — MVP → v1 → v2 — for the per-hotel fleet.                                                              |
| 11  | [`11-deployment.md`](11-deployment.md)                       | Per-hotel Docker fleet + central update flow (Diun notify → Portainer webhook) + migrations, backup, observability.     |
| 12  | [`12-srs.md`](12-srs.md)                                     | Software Requirements Specification (ISO/IEC/IEEE 29148) — authoritative, testable.                                     |
| 13  | [`13-tech-stack-comparison.md`](13-tech-stack-comparison.md) | TypeScript vs Python vs Laravel — pros/cons re-scored for this variant.                                                 |
| 14  | [`14-nigeria-market-fit.md`](14-nigeria-market-fit.md)       | Nigeria-specific: Paystack/Flutterwave/USSD, VAT 7.5%, Termii SMS, languages, hosting, NDPA, PMS reality, pricing, GTM. |
| 15  | [`15-super-admin-portal.md`](15-super-admin-portal.md)       | Hotel-owner command centre, one-time ownership setup, whole-hotel control, Staff Portal relationship, and audit.        |
| 16  | [`16-staff-authentication.md`](16-staff-authentication.md)   | Four staff-auth themes, passkeys, shared-terminal badges, configuration, security invariants, and operations.           |
| 17  | [`17-staff-management.md`](17-staff-management.md)           | Staff invitations, profiles, scoped roles, credential recovery, sessions, suspension, and offboarding.                  |
| 18  | [`18-restaurant-operations.md`](18-restaurant-operations.md) | Independent waiter/kitchen/bar apps, menu categories, table operations, expenses, budgets, and cash closeout.           |
| 19  | [`19-reporting-system.md`](19-reporting-system.md)           | Proposed scheduled reports, period definitions, report library, formats, delivery channels and release criteria.        |

> **Drift maintenance.** The requirements, features, user flows, data model, API contracts,
> and security baseline are substantially the same across both deployment variants; this
> set holds its own copies so each directory is self-contained. If you change a
> cross-cutting requirement in one set, mirror it in the other where it still applies.
>
> **Status.** The controlled specification is at **Draft v1.5** (2026-09-06) following the hotel-owner and
> restaurant-operations implementation passes; each carries a doc-control line and the full changelog is
> in [`12-srs.md`](12-srs.md) §5. Two items must close before the set leaves Draft: the
> vendor-sourced figures flagged in [`02`](02-industry-research.md), and re-confirming the
> FIRS MBS schema version with each new FIRS-licensed provider as they onboard.

---

## At a glance

- **Deployment model:** One `docker compose` stack per hotel. A single shared image. Central
  updates are **notify-and-pull** — **Diun** (read-only) tells the control plane a new image
  exists, and **Portainer** webhooks apply it on a staged `:canary` → `:stable-1` rollout, so
  no on-host agent can mutate a customer's stack. An **on-prem appliance variant** (fanless
  mini-PC + UPS) keeps the **kitchen** running over the hotel LAN when the WAN or grid drops
  — a flagship differentiator, with the guest-side caveats in `11` §2.2.
- **Recommended stack:** **TypeScript end-to-end** — Next.js guest PWA + NestJS API/realtime
  - PostgreSQL + Valkey, in a Turborepo monorepo (`06`). It leads the weighted matrix in
    `13` at 165/175, gives shared contracts with no extra CI machinery, puts one supervised
    process in the appliance image, and keeps the Phase 3 SaaS consolidation an ops change.
    **Laravel 12/13 + Next.js** is a documented ship-now alternative (158/175) if the team you
    can hire is PHP-first — conditions in `06` §5. The fleet machinery in `11` works
    identically for either.
- **Nigerian payment reality:** Paystack / Flutterwave + **USSD** + Pay-by-Bank + room-charge
  (`local_ledger` adapter where the hotel has no formal PMS) + cash-on-delivery.
- **Compliance posture:** NDPA 2023 (hotel is controller; NDPC registration is theirs) +
  PCI-DSS **SAQ-A** (PSP hosts card fields — no PAN on our servers) + **human-reviewed,
  versioned** allergen translations (English + Nigerian Pidgin first; Yoruba / Hausa / Igbo
  next). **FIRS e-invoicing is implemented** as a pluggable adapter — each hotel selects its
  FIRS-licensed provider; B2C reporting within 24h, B2B/B2G pre-clearance gates folio issue;
  hotell is the FIRS taxpayer/controller, the platform is the processor (`14` §1.1, `12`
  §3.2.12).
- **Availability:** **99.5%** monthly per hotel. A single-replica stack on one host cannot
  substantiate 99.9%; do not quote it (`05` §7, `NFR-REL-001`).
- **Per-hotel cost:** ~US$10–18/month on budget VPS, **~US$42–57/month on AWS `af-south-1`**
  (the default in `14` §6), or ~US$300–600 one-time for the on-prem appliance. Central CI /
  registry / backups / observability absorbed into the subscription and roughly flat as the
  fleet grows — except per-node Portainer licensing (`11` §6).
