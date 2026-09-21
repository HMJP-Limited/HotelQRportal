# 05 — Architecture (Single-Tenant Per-Hotel)

> **Doc control** — Status: Draft v1.2 · Owner: Platform lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

> **Scope of this doc.** The _internal_ architecture of **one hotel's stack** — what runs
> inside the `docker compose` for a single customer. The _fleet_ of many such stacks —
> provisioning, central image registry, the notify-and-pull update flow, Portainer control,
> fleet-wide observability — is [`11-deployment.md`](11-deployment.md). The general design
> narrative (`01`–`04`) and the SRS (`12`) apply unchanged; this doc adjusts the topology
> from the multi-tenant shape in `../docs-saas/05-architecture.md` to the per-hotel shape.

## 1. One hotel = one stack

Each hotel customer runs a self-contained `docker compose` stack on its own VPS or on its
own on-prem appliance. **State (PostgreSQL, Valkey) is per-hotel** — there is no cross-hotel
shared state. An instance may serve **one or many properties** of the same hotel group;
within it, `propertyId` scopes the data (`07`).

```
   Guest phone ────────HTTPS────────▶ Caddy (TLS) ──▶ guest-web  (Next.js SSR PWA)
   Staff / KDS / Runner (browser) ───▶            ──▶ staff-web  (Vite React SPA)
   Hotel owner / Super Admin (separate host + MFA) ▶ ──▶ superadmin-web (Vite React SPA)
                                                          │
                     ┌────────────────────────────────────┴────────────────────┐
                     │   api — NestJS: REST + Socket.io gateway (one process)   │
                     └──────────┬──────────────────────────────────┬───────────┘
                                │                                  │
                   ┌────────────▼────────────┐        ┌────────────▼────────────┐
                   │  PostgreSQL 17          │        │  Valkey 8               │
                   │  (own DB per hotel)     │        │  sessions, pub/sub,     │
                   │  source of truth        │        │  BullMQ, rate-limit     │
                   └─────────────────────────┘        └─────────────────────────┘
                                │
                                ▼
                   worker (BullMQ — same image as api) ──▶ External integrations
   PMS adapter (Opera/Mews/Cloudbeds/SIHOT/local_ledger/none) · Paystack/Flutterwave/Stripe
   Termii SMS · Web Push (VAPID) · kitchen thermal printer / KDS route

   migrate (one-shot, advisory-locked) runs to completion before api/worker start — `11` §4.5
```

The same image family serves every hotel; per-hotel differentiation is **configuration
only** (`hotel.env` — `11` §3).

## 2. Components

### 2.1 Edge — Caddy

Caddy is preferred: auto-TLS via Let's Encrypt, a trivial per-hotel `Caddyfile` for the
branded subdomains, and reverse-proxy routing to the apps. nginx is a fine alternative. The guest
hostname routes `/` to `guest-web`; the staff hostname routes `/login`, `/kitchen`, and the other
SPA paths directly to `staff-web`; the owner hostname routes directly to `superadmin-web`.
Each hostname proxies `/api` to the API and the guest hostname proxies `/realtime` to the WebSocket
gateway. A failed PSP/PMS upstream returns a maintenance page per service.

### 2.2 Guest web (Next.js PWA)

SSR/ISR of the menu keyed by `{outlet, language, daypart}`; PWA service worker for a network-first
offline menu snapshot, hashed static assets, and Web Push. The worker warms the rendered menu after
the first successful view and clears it when a different QR session starts. Its cache boundary is
strictly read-only: cart, checkout, order, API, and receipt responses are never stored.

**On "edge-cached".** In this variant the HTML is _not_ served from a global edge network —
it is rendered by the hotel's own VPS (or its on-prem box) and fronted by **Cloudflare for
static assets and image delivery only**. `FR-CM-001`'s "SSR/ISR-cached at the edge" means
ISR caching at the origin plus CDN for assets; it does not mean Vercel-style edge rendering,
which this topology deliberately does not use. The 2.5s TTI budget (`NFR-PERF-001`) is met
by keeping the origin close to the guest (`14` §6) and the payload small (§6), not by edge
render. Guest latency is therefore sensitive to the hosting region choice in a way it would
not be on a global edge platform — a reason `14` §6 prefers `af-south-1` or in-country.

### 2.3 Staff / KDS / Runner web

Single static SPA bundle (Vite + React), role-gated routes, served by Caddy. KDS =
full-screen tablet route; runner = mobile route; manager = desktop. No SSR is needed behind
a login, which keeps this image small — worthwhile on an appliance.

### 2.3a Hotel Super Admin web

A separate Vite SPA provides the owner command centre described in
`15-super-admin-portal.md`. It has its own hostname and accepts only the hotel's MFA-protected
`group_admin` identity. It uses the same hotel identity, RBAC and audit model as Staff, with a
hotel-wide overview and control experience. There is no active cross-hotel tenant control plane.

### 2.4 API + WebSocket

NestJS per `06` — **REST and the Socket.io gateway in a single process**, behind the same
auth. Modular services: `auth`, `catalog`, `menu`, `cart`, `order`, `kitchen`, `runner`,
`payment`, `pms`, `analytics`, `iam`, `audit`. OpenAPI is generated from the shared zod
contracts in `packages/contracts` (`06` §1).

### 2.5 Workers

Async, retried, idempotent BullMQ jobs on the shared Valkey — same image as `api`, different
command: PMS folio posting, PSP capture/refund, kitchen printer dispatch, **Termii SMS**,
Web Push, receipt generation, daily reports, and the `GUEST_PHONE_RETENTION_DAYS` erasure
sweep (`FR-GS-009`). Failures DLQ + reconcile; the manager UI surfaces pending postings.

### 2.6 Datastores

- **PostgreSQL 17** — source of truth (`07`). Nightly `pg_dump` **plus continuous WAL
  archiving** to the central encrypted bucket, which is what delivers the ≤15 min RPO in
  `NFR-REL-005` (`11` §4.7). A hotel may opt into managed Postgres for PITR, but the default
  in both the cloud and appliance topologies is the containerised database.
- **Valkey 8** — sessions, pub/sub for the WS layer, rate-limit counters, job queue.
  Per-hotel and ephemeral to that hotel's stack. BSD-licensed rather than Redis because this
  image is distributed to customer-owned hardware (`06` §3).

## 3. Realtime layer

Socket.io over Valkey pub/sub. A single in-process gateway is sufficient; the multi-instance
fan-out that matters for the SaaS variant is not needed here.

**The socket budget, stated correctly.** Earlier drafts quoted "~5–15 concurrent sockets",
which counted staff only and understated the real figure by roughly 5×:

| Socket class                                                             | Concurrent at peak                         |
| ------------------------------------------------------------------------ | ------------------------------------------ |
| Kitchen / runner / manager                                               | ~5–15                                      |
| **Guest order trackers** (`FR-PE-002` — every in-flight order holds one) | **~65–70**                                 |
| **Total**                                                                | **~80**, budgeted to 120 in `NFR-PERF-007` |

~80 sockets is still trivial for a single Node process on 2 vCPU, so the conclusion — one
in-process gateway, no fan-out tier — is unchanged. But size load tests and alert thresholds
against ~120, not ~15. Rooms per outlet:

| Room                   | Audience                    | Key events                                                                |
| ---------------------- | --------------------------- | ------------------------------------------------------------------------- |
| `guest:{sessionId}`    | one guest                   | `order.status`, `order.eta`, `runner.at_door`, `menu.86`, `outlet.paused` |
| `kitchen:{outletId}`   | kitchen staff of the outlet | `order.new`, `order.updated`, `order.cancelled`                           |
| `runner:{outletId}`    | runners of the outlet       | `ticket.ready`, `ticket.claimed`                                          |
| `manager:{propertyId}` | F&B managers                | `order.new`, `sla.breach`, `void.request`, `payment.event`                |

Postgres is the source of truth; WS is notification only; reconnecting clients re-sync via
the API using the monotonic `revision` protocol (NFR-REL-002).

## 4. Integrations (adapter interfaces, per-hotel config via `hotel.env`)

- **PMS**: `oracle_opera` / `mews` / `cloudbeds` / `sihot` / **`local_ledger`** (default for
  Nigerian properties with no formal PMS — writes a row to `folio_ledger`, exports CSV for
  the front desk) / `none`.
- **PSP**: **Paystack** (default Nigeria) / **Flutterwave** (second adapter), both using their
  native immediate-capture hosted flows. **Stripe Checkout** is available for manual capture:
  Checkout authorises a `PaymentIntent`, the verified ledger state promotes the order to `placed`,
  and delivery captures it under a stable provider idempotency key. A repeated delivery or
  post-delivery tip action retries an outstanding authorisation; kitchen rejection cancels it.
  Card data always goes directly to the selected PSP. USSD + Pay-by-Bank are surfaced per provider
  support. Adyen remains an adapter extension point for non-Nigerian properties.
- **FIRS e-invoicing**: pluggable `FirsProvider` adapter — the **hotel selects which
  FIRS-licensed provider** it uses at provisioning (`FIRS_PROVIDER`); the platform transmits
  invoices to FIRS MBS through that provider's API as a worker job (`12` §3.2.12 Domain FE,
  `14` §1.1). B2C orders are fire-and-report within 24h; B2B/B2G orders **gate folio
  issue on FIRS pre-clearance** (the folio cannot be issued before the FIRS reference is
  returned and stored). Adapter failures retry/DLQ/reconcile like every other integration
  here, and **never block order placement, the kitchen, or delivery**. Properties below the
  ₦5bn threshold or outside Nigeria disable via `FIRS_PROVIDER=none`. Each adapter carries
  a `sandbox/test` mode per `FR-FE-013`.
- **SMS**: **Termii** (default Nigeria) — sender ID per property; GSM 7-bit; per-guest
  opt-out.
- **Web Push**: VAPID service-worker push (`runner.at_door`, `order.ready`, tip prompt).
- **Kitchen**: Epson/Star thermal printers through a credential-referenced HTTPS gateway.
  The API persists immutable ESC/POS payload bytes and a SHA-256 hash before dispatch; a
  five-second worker retries with one stable idempotency key, moves exhausted jobs to DLQ,
  and excludes synthetic/unreleased orders. KDS operators see job state, can retry, or use
  browser print. Our own KDS route remains available as the primary.

All integration calls are made in workers, idempotent under `Idempotency-Key`, with retry +
backoff + DLQ + reconciliation. A failed external dependency never blocks order creation —
the order is created and reconciled out-of-band; the manager UI flags pending postings
(PMS, PSP, **and FIRS** in a single reconciliation view per `FR-FE-008`).

## 5. Security boundaries (summary; full in `09`)

- **QR payloads**: stable opaque identifier + server-minted HMAC; validity and revocation
  resolved server-side so rotation never invalidates a printed card (`FR-AC-006`).
  Hotel-controlled branded domain; no personal data in the payload.
- **Guest session**: HttpOnly + Secure + SameSite=Lax cookie + signed bearer. No personal
  data server-side **except** a phone number supplied under SMS opt-in, retention-bounded
  and erased by the sweep in §2.5 (`FR-GS-007..009`).
- **Staff auth**: JWT (short access + rotating refresh) with role claims; MFA for any role
  with refund/comp authority; SSO (SAML / OpenID Connect) for group IT.
- **Per-hotel isolation**: own Postgres and Valkey per stack — one hotel's failure or
  compromise cannot affect another hotel. `propertyId` scoping within an instance.
- **Secrets in a vault**; per-hotel connector secrets (PMS/PSP keys, Termii SMS) injected
  via `hotel.env` at provisioning, never baked into the image.

## 6. Performance budget (per hotel — much lighter than SaaS scale)

- Menu TTI < 2.5s p95 on 4G (NFR-PERF-001). HTML ≤ 80 KB gzip/brotli; top-fold photos ≤
  30 KB each, AVIF/WebP, responsive, lazy-loaded.
- Order placement → KDS ticket appearance < 1s p95 — a single in-process WS fan-out, well
  within budget.
- API read < 150ms cached / < 400ms uncached; order-place < 500ms p95.
- Per-hotel capacity: a single 2-vCPU stack comfortably handles ~200 concurrent menu
  sessions, ~120 concurrent WebSockets, and ~200 orders/hour peak (`NFR-PERF-007`).
  Fleet-wide capacity is **N × this** because each hotel runs on its own stack — there is no
  per-cluster ceiling to design around.

## 7. Failure modes & resilience

- **Availability is 99.5%, not 99.9% (`NFR-REL-001`).** Each service runs a **single
  replica** on a single host. There is no redundancy: an update, a host reboot, or a crash
  is a real outage of seconds to minutes. Recreating containers one at a time limits the
  blast radius but does not eliminate downtime, and the earlier claim of a disruption-free
  rolling update was wrong (`11` §4.2). Updates are therefore scheduled into a 04:00 local
  window, and 99.9% must not appear in a customer contract without adding redundancy first.
- **DB**: nightly dump **plus WAL archiving** to the central encrypted bucket (RPO ≤ 15 min);
  quarterly restore drill including a point-in-time replay. Managed Postgres adds PITR where
  a hotel opts in.
- **Valkey**: ephemeral; sessions tolerate loss (guest re-scans QR); job queue durable.
- **External outages** (PSP/PMS): order still creates; reconciliation via workers; manager
  dashboard surfaces pending postings (`local_ledger` carries the folio until the PMS
  returns).
- **On-prem appliance variant**: the kitchen keeps running over the hotel LAN when the WAN or
  grid drops — UPS sized for the kitchen shift; updates queue and apply when WAN returns.
  **Guest access during a WAN outage is not automatic** — it requires the split-horizon DNS
  and long-lived certificate work in `11` §2.2, and card payment, SMS, Web Push, and cloud
  PMS posting stop regardless. Sell "the kitchen keeps running", not "everything keeps
  running".
- **Per-stack isolation**: a bad release on one hotel is contained to that hotel; the
  staged rollout in `11` (`:canary` → `:stable-1`) prevents fleet-wide breakage, and
  rollback of a single hotel is a Portainer webhook away.
