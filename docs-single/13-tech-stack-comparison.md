# 13 — Technology Comparison: TypeScript vs Python vs Laravel (Single-Tenant, Nigeria)

> **Doc control** — Status: Draft v1.2 · Owner: Platform lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5. No substantive
> changes in v1.2 — the FIRS adapter (`12` Domain FE) is stack-agnostic and doesn't affect
> the matrix.

Re-scored for the **single-tenant per-hotel Docker** context (one hotel's peak load, one
team, one image, Nigerian talent and hosting market) — not the multi-tenant SaaS scale of
[`../docs-saas/13-tech-stack-comparison.md`](../docs-saas/13-tech-stack-comparison.md).

All three pair with the **same Next.js guest PWA**, because `NFR-PERF-001` (2.5s menu TTI)
needs SSR/ISR plus a service worker, which none of them matches natively. **The comparison
is therefore not "which stack" — it is "do we add a second language alongside the Next.js
we are running regardless?"**

## Recommendation (up front)

| Choice | When |
|--------|------|
| **TypeScript end-to-end (Next.js + NestJS)** | **Default.** One language across every surface, one runtime in the shipped image, and the committed Phase 3 SaaS pivot stays an ops change. Leads the matrix at 165/175. |
| **Laravel 12/13 + Next.js** | Ship-now alternative when the team you can hire this month is PHP-first. Ties Python at 158/175. Conditions in `06` §5. |
| **FastAPI + Next.js** | Python-strong team with ML-led analytics on the near roadmap. 158/175. |

## 1. Load reality at single-hotel scale

Getting this number right matters, because an earlier draft of this document used it to
argue that realtime was a non-issue and therefore free. It is *nearly* free — but the figure
was understated by roughly 5×.

| Socket class | Concurrent at peak | Source |
|---|---|---|
| Kitchen / runner / manager (staff) | ~5–15 | one 5-star property's F&B staff on shift |
| **Guest order trackers** | **~65–70** | `FR-PE-002` gives every in-flight order a WebSocket; ~200 orders/hour × ~20 min lifecycle |
| **Total** | **~80** | |

Plus `NFR-PERF-007`'s ≥200 concurrent *menu* sessions, most of which are HTTP-only reads of
an ISR-cached page. ~80 concurrent sockets is still trivial for all three candidates on a
2-vCPU VPS — Reverb, `python-socketio`, and Socket.io all clear it with room to spare. So
realtime capacity **does not decide this**, and no option is scored on it below.

## 2. What actually differentiates the three

- **Shared contracts.** TS defines the order/cart schema once in `packages/contracts` and
  reuses it in the guest app, the KDS, the API, and the worker. Laravel and FastAPI must
  generate a TS client (Scribe / pydantic → OpenAPI) and gate it in CI — achievable, but it
  is a mechanism to build and maintain rather than a property of the stack.
- **Processes in the shipped image.** This variant ships an image onto customer hardware.
  Node serves HTTP + WS in one supervised process. FastAPI needs uvicorn + an Arq worker.
  Laravel needs php-fpm + Reverb + Horizon — three.
- **Admin scaffolding.** Laravel's Filament/Nova is a genuine multi-week saving against
  `03` §5's sixteen admin features. This is the strongest single argument for the PHP path
  and it is real.
- **The Phase 3 pivot.** `10-roadmap.md` commits to optional multi-tenant consolidation, and
  `../docs-saas/` recommends TypeScript. From TS that is an ops change; from elsewhere it is
  a rewrite.
- **Local hiring.** PHP's absolute pool in Nigeria is the largest. TS's is deep enough and is
  the *same* pool already staffing the guest PWA — the marginal hire is a backend TS
  engineer, not a whole new discipline.

## 3. Side-by-side at a glance (single-tenant context)

| Dimension | TypeScript (NestJS) | Python (FastAPI) | Laravel (PHP 8.4) |
|-----------|---------------------|------------------|-------------------|
| Frontend shared language | ✅ TS both ends | ❌ TS frontend + Py backend | ❌ TS frontend + PHP backend |
| Realtime at ~80 sockets | ✅ trivial | ✅ trivial | ✅ trivial (Reverb) |
| Long-running processes in image | ✅ 1 | 2 | 3 (fpm + Reverb + Horizon) |
| Backend dev velocity | High | ✅ Very high (pydantic) | ✅ Very high (batteries) |
| Admin CRUD scaffolding | shadcn data-tables (build it) | build it | ✅ Filament / Nova |
| Local talent pool (Nigeria) | Large (JS/TS-dominant for new builds) | Smaller | ✅ Largest in absolute terms |
| Hosting cost per hotel | ✅ Lowest (1 process) | Low | Low |
| ORM + Postgres | Prisma | SQLAlchemy 2.0 | Eloquent |
| Queues | BullMQ | Arq / Celery | Horizon (mature) |
| Auth + RBAC | NestJS guards + Passport | FastAPI deps + passlib | Sanctum + Gates (mature) |
| SSO (SAML / OIDC) | libs | `authlib` / `python-saml` | Socialite + packages |
| PSP / SMS SDK fit (Nigeria) | ✅ first-party Node SDKs | ✅ first-party Python SDKs | ✅ first-party PHP SDKs |
| Type safety end to end | ✅ strong | ✅ strong (mypy/pydantic) | ⚠ weakest of the three |
| ML / analytics future | moderate (sidecar) | ✅ best | modest |
| Enterprise buyer perception | strong | strong | mixed |
| Path to multi-tenant SaaS pivot | ✅ cleanest | clean | heaviest |

Paystack, Flutterwave, and Termii all publish first-party SDKs for all three languages, so
adapter fit is a wash — an earlier draft scored this as a Laravel advantage in error.

## 4. Pros / cons (short, single-tenant framing)

### TypeScript end-to-end (NestJS + Next.js) — recommended
**Pros:** one language guest + backend; strongest shared-contracts story with no extra CI
machinery; one runtime and one supervised process in the shipped appliance image; Socket.io
+ Valkey adapter scales far past single-hotel with zero change; cleanest path to the
committed Phase 3 SaaS consolidation; group-procurement-friendly.
**Cons:** more boilerplate than Laravel for plain CRUD, and `03` §5 is mostly CRUD; no
Filament/Nova equivalent; Prisma migrations need the dedicated migrate service in `11` §4.5;
PHP's absolute hiring pool in Nigeria is larger.

### Laravel 12/13 + Next.js
**Pros:** fastest backend velocity for CRUD; Filament/Nova collapses the admin surface;
largest absolute local hiring funnel; batteries (queue/broadcast/auth/Sanctum/Horizon)
collapse per-hotel bootstrap to days; Reverb is ample for ~80 sockets; mature print tooling
for QR + receipts.
**Cons:** weakest end-to-end type story — the TS client must be generated from Scribe and
gated in CI; three supervised processes in an appliance that updates unattended; enterprise
perception vs TS for chain procurement; the Phase 3 SaaS pivot becomes a rewrite rather than
an ops change. **Laravel 11 is out of security support as of 2026-03 — use 12 or 13.**

### Python (FastAPI)
**Pros:** high backend velocity (pydantic, auto OpenAPI); best ML/analytics ecosystem;
strong async I/O; mature realtime via `python-socketio`.
**Cons:** two languages; smallest backend hiring pool of the three in Nigeria; the GIL is
irrelevant here (workloads are IO-bound); packaging discipline (`uv`) must be enforced in CI.

## 5. Weighted decision matrix

Weight 1 (low) → 3 (high); score 1 (weak) → 5 (strong). **Weighted total = Σ(weight × score).**
Sum of weights = **35**, so the maximum attainable total is **175**.

| Criterion (NFR) | Weight | TS | Python | Laravel |
|------------------|:----:|:--:|:-----:|:------:|
| 2.5s guest TTI — frontend-driven, same Next.js (NFR-PERF-001) | 3 | 5 | 5 | 5 |
| Order→KDS ≤1s at ~80 sockets (NFR-PERF-002) | 3 | 5 | 5 | 5 |
| 99.5% availability per hotel (NFR-REL-001) | 3 | 5 | 5 | 5 |
| Shared contracts across surfaces (NFR-MAINT-001/002) | 2 | 5 | 3 | 3 |
| Security / per-hotel isolation (NFR-SEC-007) | 3 | 5 | 5 | 5 |
| Allergen accuracy tooling + i18n | 2 | 4 | 4 | 4 |
| PCI scope minimisation via PSP hosted fields | 2 | 5 | 5 | 5 |
| PMS / PSP / SMS SDK fit (Nigeria) | 3 | 5 | 5 | 5 |
| Backend dev velocity incl. admin CRUD | 3 | 4 | 5 | 5 |
| WCAG AA — frontend-driven, same Next.js | 2 | 5 | 5 | 5 |
| ML / analytics future-proofing | 1 | 3 | 5 | 2 |
| Hosting cost per hotel (processes per box) | 2 | 5 | 4 | 4 |
| Local talent pool (Nigeria) | 3 | 4 | 3 | 5 |
| Path to multi-tenant SaaS pivot (`10` Phase 3) | 3 | 5 | 4 | 3 |
| **Weighted total (max 175)** | | **165** | **158** | **158** |

### How to read this
- **TypeScript leads by ~4%.** That is a lead, not a landslide, and it is preference-weighted
  — it comes almost entirely from shared contracts, the single-process image, and the
  Phase 3 pivot weight. Laravel and Python tie exactly behind it.
- **Realtime is not scored**, because §1 shows all three clear ~80 sockets comfortably.
  Any matrix that penalised Laravel on realtime at *this* scale was wrong to.
- **Two weights carry the result.** `Path to multi-tenant SaaS pivot` is weighted 3 because
  `10` Phase 3 commits to it. If your strategy drops that commitment, re-weight it to 1 and
  Laravel ties TypeScript at 159–161. **Make that call explicitly rather than inheriting it.**
- **Sensitivity:** moving `Local talent pool` to TS 3 / Laravel 5 (the earlier draft's
  scores) narrows the gap to 162 vs 158. TypeScript still leads, but the margin is inside
  the noise of any scoring exercise — treat this matrix as a structured argument, not a
  measurement.

## 6. Recommended paths by situation

| Situation | Recommendation |
|-----------|----------------|
| Default — small team, Nigerian hotels, Phase 3 pivot on the roadmap | **TypeScript end-to-end** (`06`) |
| The engineers you can hire this month are PHP-first | **Laravel 12/13 + Next.js**, with the four conditions in `06` §5 |
| Python-strong team / near-term ML roadmap | **FastAPI + Next.js** |

## 7. Migration considerations

- **Laravel or FastAPI → TypeScript later** is a documented pivot: keep the guest app
  unchanged, move backend module by module behind the same OpenAPI contract. The `propertyId`
  discipline makes the subsequent move to multi-tenant a no-op for app logic.
- **TypeScript → Laravel later** is not normally a goal; only if you start with TS for
  future-proofing and decide to de-scope.
- **Every choice is fully compatible with the per-hotel Docker fleet in `11` and the
  Nigerian adaptations in `14`** — the deployment machinery (registry, update agent,
  Portainer, secrets, backups) is stack-agnostic. That is what keeps this decision
  reversible at the image boundary.

## 8. Summary

For the single-tenant per-hotel Nigerian rollout, **TypeScript end-to-end** is the
recommendation: it wins the corrected matrix, it is the only option that gives shared
contracts without extra CI machinery, it puts one supervised process in an appliance that
updates unattended, and it keeps the roadmap's own Phase 3 consolidation honest. **Laravel
12/13 is a defensible ship-now alternative** — take it deliberately, with the conditions in
`06` §5, and amend `10` Phase 3 to match.
