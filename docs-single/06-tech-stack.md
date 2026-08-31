# 06 — Recommended Technology Stack (Single-Tenant Per-Hotel, Nigeria)

> **Doc control** — Status: Draft v1.3 · Owner: Platform lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5. **v1.3 locks the
> stack for build** per command decision: NestJS + Next.js + Metronic-React admin + Postgres +
> Valkey; SQLite explicitly rejected for dev (see §10). FIRS adapter (`12` Domain FE) is an
> adapter at the existing backend layer, not a stack-selection factor.

> **Recommended:** **TypeScript end-to-end** — Next.js guest PWA + NestJS API/realtime, one
> language across every surface. The detailed TS vs Python vs Laravel comparison and the
> weighted matrix live in `13`; this doc gives the chosen layers and the rationale.
> **Laravel 12/13 + Next.js remains a documented ship-now alternative** (§4) if the team you
> can hire today is PHP-first. The multi-tenant SaaS variant recommends the same TypeScript
> stack (`../docs-saas/06-tech-stack.md`), which is why the pivot in `10` Phase 3 is an ops
> change rather than a rewrite.

## 1. Recommended layers

| Layer | Choice |
|-------|--------|
| Language | **TypeScript 5.x** end-to-end (guest, staff, API, workers, contracts) |
| Monorepo | **Turborepo + pnpm** workspaces |
| Guest UI | **Next.js (App Router)** PWA — Tailwind, TanStack Query, Zustand, **Serwist** service worker |
| Staff / KDS / Runner / Admin | **Vite + React + TanStack Router** with **Metronic v8.3.3 (React variant)** as the admin shell — SPA behind login, shipped as static assets; KDS and runner are bespoke routes inside the same SPA, not Metronic templates (§10) |
| API + realtime | **NestJS** (Fastify adapter) — REST + WebSocket gateway in one process |
| Realtime transport | **Socket.io** + `@socket.io/redis-adapter` over Valkey pub/sub |
| ORM + DB | **Prisma + PostgreSQL 17** (one DB per hotel) |
| Migrations | **dedicated one-shot `migrate` service** holding a Postgres advisory lock (`11` §4.5) |
| Cache / queue / WS fan-out | **Valkey 8** (BSD-licensed Redis fork — see §3) + **BullMQ** |
| Contracts | **zod** schemas in `packages/contracts` → `zod-to-openapi` → `openapi.json` |
| Payments | **Paystack** (hosted checkout, default) + **Flutterwave** (second); Stripe/Adyen for non-Nigerian properties |
| PMS | **`local_ledger`** default (no formal PMS); Oracle Opera / Mews / Cloudbeds / SIHOT adapter per hotel |
| SMS | **Termii** (Nigeria) via a notification-channel adapter; Twilio fallback |
| QR + PDF | `qrcode` + `@react-pdf/renderer` (no second Chromium in the appliance image) |
| Edge | **Caddy 2** — auto-TLS, split-horizon DNS + internal CA for the on-prem SKU (`11` §2.2) |
| Fleet | Docker; `docker-compose.yml` template; **GHCR** + **Diun** + **Portainer** (`11`) |
| CI/CD | GitHub Actions → GHCR `:canary` / `:stable-1` |
| Observability | **OpenTelemetry (Node SDK)** → central Grafana / Loki / Tempo; **Sentry** for guest/staff errors |

## 2. Why TypeScript end-to-end for this variant

The guest PWA is Next.js under **every** option all three stack candidates consider —
`NFR-PERF-001` (2.5s menu TTI) needs SSR/ISR plus a service worker, and no PHP or Python
framework matches that natively. So the real question is never "which stack", it is
**"do we add a second language, toolchain, CI pipeline, and dependency tree?"** For a small
team shipping one image to N customer machines, the answer is no.

- **One contract, no drift.** A zod schema for `placeOrder` lives once in
  `packages/contracts` and is consumed by the guest app, the KDS, the NestJS controller, and
  the BullMQ handler. This satisfies `NFR-MAINT-001`/`002` with no extra machinery. The
  Laravel path has to buy the same guarantee back by generating a TS client from Scribe and
  gating it in CI — a bespoke mechanism to maintain forever.
- **One runtime in the image.** The appliance ships to customer hardware and updates
  unattended. A single Node process serving HTTP + WebSocket is one CVE surface, one
  supervised process, one restart path. The Laravel equivalent needs **three** long-running
  supervised processes (php-fpm + Reverb + Horizon) on a 2-vCPU box.
- **Realtime is the same process.** Socket.io lives inside the NestJS app; the `ws` service
  in `11` §2.3 is the same image with a different command, and the Valkey adapter means
  splitting it out later is a config change.
- **The Phase 3 pivot is already committed.** `10-roadmap.md` Phase 3 lists multi-tenant SaaS
  consolidation, and `../docs-saas/` recommends this exact stack. Starting on TypeScript makes
  that consolidation an ops change; starting elsewhere makes it a rewrite at the moment the
  team is busiest.
- **Nigerian talent is not a blocker.** Lagos's engineering market is JS/TS-dominant for new
  builds — the two PSPs this platform integrates with (Paystack, Flutterwave) are themselves
  Node-heavy shops. PHP's pool is larger in absolute terms; TS's is more than deep enough,
  and it is the *same* pool that staffs the guest PWA either way.

### What TypeScript costs us (stated honestly)
- More boilerplate than Laravel for plain CRUD modules — and `03` §5 is sixteen admin
  features of mostly CRUD. Mitigate with generated Prisma CRUD resolvers and shadcn/ui
  data-table primitives; budget it as real work in `10` Sprint M-1.
- No equivalent to Filament/Nova admin scaffolding. This is the single biggest concession.
- Prisma migrations are not concurrency-safe, hence the dedicated migrate service in §1.

## 3. Valkey, not Redis (matters for the on-prem SKU)

Redis 7.4+ is RSALv2/SSPL and Redis 8 is AGPLv3 — none of them OSI-permissive. This variant
**ships a Docker image onto hardware sold to the customer** (`11` §2.2), which is
distribution. **Valkey 8** is a BSD-3 drop-in maintained under the Linux Foundation, is
protocol-compatible with the Redis clients used by BullMQ and the Socket.io adapter, and
removes the question from procurement entirely. Use it everywhere the docs previously said
"Redis"; the term "Redis" is retained only where it names a client protocol.

## 4. Alternatives (kept open)

| Situation | Recommended |
|-----------|-------------|
| The engineers you can hire **this month** are PHP-first and shipping beats elegance | **Laravel 12 or 13 + Next.js** — see §5 for the conditions that come with it |
| Team is Python-strong and ML-led analytics is on the near roadmap | **FastAPI + Next.js** + SQLAlchemy 2.0 + Alembic + `python-socketio` + Arq. Same fleet model. |

The deployment machinery in `11` is **stack-agnostic** — switching backend language is a
per-image change, not an architecture change. That is what makes this decision reversible.

## 5. If you choose the Laravel path anyway

It is a legitimate choice with eyes open. Four conditions come with it:

1. **Laravel 12 or 13 — never Laravel 11.** Laravel 11 (March 2024) passed its 24-month
   security-fix window in March 2026 and is out of support as of this document's date.
   Verify the current support table at `laravel.com/docs/releases` before pinning.
   PHP floor is **8.4**; PHP 8.3 left active support in December 2025.
2. **Budget the Scribe → TS-client CI gate as real work**, including the failure mode where
   the generated client and the guest app drift between releases.
3. **Run Reverb and Horizon as separate supervised containers**, not as an "optional Octane"
   footnote. Three processes, three healthchecks, three restart policies.
4. **Either drop multi-tenant consolidation from `10` Phase 3, or accept it as a rewrite.**
   Do not carry it in the roadmap as a no-op; it is not one from Laravel.

## 6. Repo layout

```
apps/
  guest/        Next.js PWA — guest ordering, tracker, Web Push
  staff/        Vite + React SPA — admin / KDS / runner / manager
  api/          NestJS — REST + Socket.io gateway
  worker/       BullMQ processors (same image as api, different command)
packages/
  contracts/    zod schemas → generated openapi.json + typed client
  ui/           shared component library (Tailwind-based)
config/
  hotel/        per-hotel env samples + provision.sh
```

One repo; one image per app; `hotel.env` differentiates each hotel at deploy time
(`11` §3).

## 7. Testing strategy (stack-shaped)

| Surface | Tooling |
|---------|---------|
| Unit (pricing, allergen guard, state machine) | **Vitest** |
| API integration | Vitest + **testcontainers** (ephemeral Postgres + Valkey) |
| Realtime | Socket.io test client against a real gateway |
| E2E guest journey | **Playwright** (scan-encode → order → KDS accept → deliver) |
| Load | **k6** against a single hotel stack (see `05` §6 for the real socket budget) |
| Visual / a11y | Playwright + axe |
| PMS / PSP / SMS adapters | HTTP record/replay (VCR-style) fixtures in CI |

## 8. Single-codebase discipline (cross-ref `11` §5)

No per-hotel forks. Customisation is config + feature flags + adapters — never source edits.
A CI lint rule fails the build if a `hotel_id` literal appears in `apps/` source. The
`propertyId` field in the schema is kept from day one so a future move to multi-tenant SaaS
is a no-op for application code.

## 9. Decision summary

For the single-tenant per-hotel Nigerian context, **TypeScript end-to-end (Next.js +
NestJS)** leads the corrected weighted matrix in `13` at **165/175**, against **158** for
both Laravel and FastAPI. That is a ~4% margin — a lead, not a landslide — and it comes
mostly from shared contracts, the single-runtime image, and the committed Phase 3 pivot.
If your hiring reality points at PHP, take the Laravel path in §5 deliberately and change
the roadmap to match.

## 10. Stack lock (v1.3 — for build)

The stack is now locked for build, by command decision. Three calls worth recording here so
they stop being re-litigated:

### 10.1 Metronic v8.3.3 — the React variant, for admin only

**The decision: use Metronic-React as the admin/manager SPA shell; do not use Metronic-NodeJS.**

- **React variant over NodeJS variant.** The NodeJS variant is server-side templates
  (Express + Handlebars/EJS) — a *second* server on the 2-vCPU appliance alongside NestJS,
  with duplicate auth, duplicate socket handling, and no clean consumption of the zod TS
  contracts. Metronic-React is a static SPA served by Caddy, shares the React runtime with
  the Next.js guest PWA, and imports the zod-generated client from `packages/contracts`
  directly. The shared-contracts guarantee in §2 only holds if the admin is React+TS. The
  Metronic-Django variant is irrelevant — Metronic is frontend, agnostic to the backend, and
  we are not on Django.
- **Admin only — not KDS, not runner, not guest.** Metronic is admin chrome with a heavy
  bundle (`NFR-PERF-008`'s ≤80 KB budget is for the guest menu; admin is behind login and
  larger, but still tree-shake to what you use). KDS is full-screen tablet, touch-first,
  with allergen flags and audible alerts — admin-table chrome gets in its way; build it
  bespoke inside the same SPA. Runner is mobile-first one-tap; build bespoke. Guest PWA is
  Next.js + Tailwind, untouched.
- **This neutralises the §2 concession.** "No equivalent to Filament/Nova admin scaffolding"
  was the single biggest cost of the TypeScript path (`13` §4). Metronic-React removes it.
- **Licence caveat to verify before hotel #2.** KeenThemes' standard licence historically
  covers one end product. The per-hotel fleet ships the *same image* — that reads as one end
  product (fine). If customer-specific branding/theming starts to constitute a separate end
  product per hotel, an Enterprise licence will be the right call. Same class of
  "distribution" question that pushed Valkey over Redis in §3. Resolve with KeenThemes
  before the fleet passes one or two hotels.

### 10.2 SQLite for dev — rejected; Postgres in dev too

**The decision: use PostgreSQL 17 in development, not SQLite. Do not "switch to Postgres on production".**

Three bugs live dormant in a SQLite dev loop that only surface on the first hotel's live
service:

1. **Postgres JSONB**. The schema (`07`) leans on JSONB for `selected_modifiers`,
   OrderItem.`menu_item_snapshot`, FIRS `provider_raw_response`, and the daypart
   `availability_windows`. SQLite has *no* JSONB — JSON functions exist but operators,
   indexing, and the GIN patterns Prisma generates diverge. A dev that runs on SQLite hides
   every JSONB-shape bug until production.
2. **The advisory lock**. `NFR-DESIGN-007` and `11` §4.5 specify a one-shot `migrate`
   service holding a Postgres advisory lock — that's what makes concurrent migrations safe on
   a rolling restart. SQLite has no advisory-lock equivalent; the bug `NFR-DESIGN-007` was
   written to prevent stays hidden in dev.
3. **Concurrency model**. ~200 orders/hour with ~120 concurrent WebSockets writing to the
   same DB (`NFR-PERF-007`) exercises Postgres MVCC, not SQLite's file lock. The first time
   you'd see a write-contention symptom is on the canary property's peak service.

The cost of "switch on production" is finding all three at 11pm on the canary's first real
service — exactly the failure `11` §4.5 was written to prevent. Use the **same Postgres 17
image in dev** (one line in `docker compose`; `10` Phase 0 already lists it). If a lighter
loop is wanted for unit tests, use **embedded-postgres**, not SQLite — it speaks the real
Postgres dialect out of the box.

### 10.3 Both decisions feed the changelog

These are stack decisions, not requirement changes; they don't amend the SRS requirements
themselves. They are recorded here so future contributors don't re-litigate them, and so the
Phase 0 scaffold matches what the docs say. `12` §5 records the corresponding SRS revision
line where applicable.
