# 01 — Overview

> **Doc control** — Status: Draft v1.2 · Owner: Product lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5. No substantive
> changes in v1.2; reviewed and confirmed consistent with the FIRS adapter addition.

> **Variant.** This is the **single-tenant per-hotel** variant of the platform: one Docker
> stack per hotel customer, deployed from a single shared image with centrally curated
> updates (`11-deployment.md`). The launch market is Nigeria (`14-nigeria-market-fit.md`).
> The multi-tenant SaaS variant lives in [`../docs-saas/`](../docs-saas/).

## 1. Vision

Replace the laminated bedside room-service card — and the phone call it forces — with a
**contactless, multilingual, real-time ordering experience** that is fast enough to feel
effortless for guests and structured enough to take work off the staff.

A guest scans a QR code in their room, by the pool, or at a restaurant table. The menu
loads in their phone's language in under 2.5 seconds. They browse photographed items,
tap to order, see an estimated time of arrival, get a push notification when the runner is
at the door, and tip after the order is delivered. The kitchen receives the ticket the
same way it would from a phone order, a runner is auto-notified, and the charge posts to
the room folio or is settled by card — without front-desk rekeying.

The product is a **platform**, not a single hotel website: one instance (one hotel
customer's Docker stack) supports one or many properties of the same hotel group, each
with many outlets (in-room dining, pool bar, lobby bar, restaurant, spa snack bar), each
with its own menu, pricing, currency, and language set.

## 2. Goals

### Guest-facing goals
- **Zero friction start.** No app to install, no account to create. Camera → scan → menu.
- **Sub-2.5s first paint.** Menu pages must be SSR/ISR-cached at the origin, CDN-fronted for
  assets, and aggressively optimised (`05` §2.2 — this variant does not use edge rendering).
  The 2.5s figure currently rests on vendor-sourced research; see the evidence warning in
  `02` before treating it as established.
- **Speak the guest's language.** Auto-detect the phone's language; offer a manual
  fallback. Allergen and dietary data must render correctly in every language.
- **No silence after order.** Confirm with an ETA, push when the runner is at the door,
  surface tip after delivery (not before — pre-tipping suppresses generosity).
- **Price honesty.** The price the guest sees when ordering is the price on the folio,
  including tax, gratuity, and service charge shown as separate line items.

### Staff-facing goals
- **Orders land without rekeying.** Kitchen Display System (KDS) or kitchen printer
  receives the ticket directly; front desk is not a relay.
- **Real-time awareness.** Kitchen, runners, and managers see live order state
  (accepted → preparing → ready → out → served) without manual refresh.
- **Low training cost.** Staff dashboards are role-scoped (kitchen, runner, manager,
  admin) and obvious enough to learn in one shift.
- **Quiet recovery.** Items can be "86'd" (sold out) instantly; modifiers and special
  requests are surfaced clearly; refunds/voids are auditable.

### Business goals
- **Multi-property, multi-outlet.** Shared dish database across outlets of a property;
  per-outlet pricing and availability.
- **Integrate, don't rebuild.** Post charges to the PMS folio (Oracle Opera, Cloudbeds,
  Mews, SIHOT), print to existing kitchen printers / KDS, accept card payments via PSP.
- **Insight.** Analytics on popular items, peak hours, delivery times, upsell success,
  and abandoned carts — per property; optionally aggregated across the customer's hotels
  via an opt-in export job (not a shared cross-hotel database).
- **Defensible margins.** Cut printing costs (the laminated card is $4–8/room to replace
  vs ~$0.50 for a QR card) and shift the majority of orders off the front-desk phone line.

## 3. Personas

| Persona | What they need from the platform |
|---------|---------------------------------|
| **Guest (international traveller)** | A menu in their language, fast load, photos, allergen/dietary filters, transparent pricing, ETA, push when at the door, easy tipping. No app, no login. |
| **Guest (older / prefers phone)** | The phone-order path stays open during and after transition; QR is the default, not the only option. |
| **Kitchen / chef** | A KDS that queues orders with allergen flags, modifications, and table/room destination; one-tap status advance; instant 86 of sold-out items for the menu. |
| **Runner / server** | A mobile list of "ready to deliver" tickets with room/table location, special instructions, and one-tap "delivered". |
| **F&B / outlet manager** | Dayparted menu control, happy-hour/availability windows, sold-out toggles, modifier management, live monitoring, end-of-shift reports. |
| **Front desk / night audit** | Folio posting confirmed for room charges; the ability to voice-handle exceptions; a clear view of in-flight room orders. |
| **Hotel admin / group owner** | Multi-property management, role/user admin, PMS/POS and payment integrations, pricing, currency, taxes/service charge policy, analytics, audit logs. |

## 4. Scope

### In scope (v1)
- Guest ordering via QR for in-room dining, restaurant tables, pool/lobby bar.
- Multilingual menus with auto-detection and structured per-dish allergen/dietary tags.
- Real-time KDS + runner dashboards with full order lifecycle.
- Room-charge (PMS folio) and card payment (PSP) settlement.
- Admin/menu management for one or many properties and outlets.
- Analytics + reporting.

### Out of scope (v1, revisit in v2)
- A native guest mobile app (the PWA covers the no-install requirement; a native app can
  layer in later for loyalty integration).
- Full housekeeping / concierge / maintenance request modules (these can reuse the same
  real-time + QR-session infrastructure in v2).
- Hotel-loyalty/points redemption beyond simple room-charge.
- Reservations and check-in/check-out (handled by the PMS).

## 5. Success metrics

| Area | Metric | Target |
|------|--------|--------|
| Adoption | % of in-room orders via QR vs phone | ≥ 60–80% within first quarter (industry benchmark) |
| Performance | Menu time-to-interactive on 4G | < 2.5s p95 |
| Performance | Order-to-kitchen latency | < 1s p95 |
| Reliability | Ordering API uptime | ≥ 99.5% monthly (`NFR-REL-001` — single-replica stack; see `05` §7) |
| Guest | Cart→order conversion after scan | ≥ 35% |
| Guest | Order accuracy (no re-fire/comp) | ≥ 98% |
| Staff | Kitchen ticket acknowledgement time | median < 15s |
| Delivery | Order "ready" → "served" time | < 10 min median for in-room |
| Revenue | Average order value vs phone ordering | uplift (photos lift photographed items ~25–30%) |
| Cost | Printing spend per room per year | reduced vs laminated card baseline |

## 6. Guiding principles

1. **No app.** No install, no account. The URL inside the QR is the product.
2. **Shared contracts where it counts.** The guest and staff surfaces exchange one
   structured order/cart schema so they cannot drift. On the recommended TypeScript stack
   that schema is imported directly by both sides rather than generated; see
   `06-tech-stack.md`.
3. **Real-time by default.** Orders, status, and 86s propagate over WebSockets; polling
   is a fallback only.
4. **Integrate, don't rebuild.** The hotel's PMS, kitchen printers, and payment provider
   are sources of truth for their domains; we orchestrate them.
5. **Design for the in-room moment.** Late night, tired, foreign-language guest — the
   flow is tuned for that person, not for a lunch-rush restaurant.
6. **Keep the exception paths open.** Voice ordering, manual entry, refunds, and allergy
   escalations remain first-class capabilities, not afterthoughts.