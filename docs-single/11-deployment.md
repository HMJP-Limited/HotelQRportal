# 11 — Deployment Model: Single-Tenant Per-Hotel Docker Fleet (Nigeria)

> **Doc control** — Status: Draft v1.2 · Owner: Platform lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

> **Variant.** This is the **single-tenant per-hotel** deployment model: one Docker stack
> per hotel customer, deployed from a **single shared image**, with **central updates**
> that each hotel's restart picks up automatically. This is the WordPress / GitLab
> self-hosted model, not the Salesforce / Stripe single-cluster model. The multi-tenant
> SaaS variant lives in [`../docs-saas/`](../docs-saas/) (a future consolidation option).

## 1. Why per-hotel Docker is the right fit for the Nigerian market

| Reason                                   | Why it matters here                                                                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Data sovereignty**                     | Nigeria Data Protection Act 2023 (NDPA) + NDPR push guest data to stay within the property's control. A per-hotel stack that can even run on-prem gives the strongest posture for procurement.                                            |
| **Independent blast radius**             | A bad migration or integration fault affects one hotel, not the whole fleet. Critical when rolling changes to paying customers in batches.                                                                                                |
| **On-prem option = real differentiator** | Nigerian internet and grid power can both drop. A local box in the hotel's IT rack keeps the _kitchen_ running even when WAN or grid goes down — the kitchen only needs the LAN. This is a flagship selling point for premium properties. |
| **Contractual simplicity**               | Each hotel pays a monthly SaaS + setup fee and gets "their own instance". Procurement at 5-star properties understands and likes this model.                                                                                              |
| **Per-hotel customisation**              | Each stack has its own env, its own PMS adapter wiring, its own PSP keys, its own branded QR domain (`order.<hotelbrand>.com`).                                                                                                           |
| **Cheap per-hotel footprint**            | A single 5-star hotel's load is small — ~200 orders/hour at peak and ~80 concurrent WebSockets (≈15 staff plus ≈70 guest order trackers; see `13` §1). A 2-vCPU VPS per hotel is fine; on-prem is even simpler.                           |
| **Future exit ramp**                     | If you ever want to pivot to multi-tenant SaaS, the codebase is one and the same; you just deploy it as a single multi-tenant stack and migrate. No rewrite.                                                                              |

Tradeoffs we explicitly accept:

- More operational overhead (one stack per hotel → need fleet tooling).
- Cross-portfolio analytics require an **opt-in** aggregated export job (not a shared DB).
- Per-customer update scheduling needs **staged rollout** discipline (see §4).

## 2. Topology

### 2.1 Default cloud topology (one VPS per hotel)

```
   ┌──────── per hotel customer ────────┐
   │                                     │
   │  order.<this-hotel>.com  (CNAME)    │
   │             │                       │
   │             ▼                       │
   │   VPS (2 vCPU / 4GB / 40GB NVMe)    │
   │   docker compose up -d              │
   │   ┌───────────────────────────────┐ │
   │   │  caddy      (TLS, reverse px) │ │
   │   │  guest-web  (Next.js SSR PWA) │ │
   │   │  staff-web  (Vite React SPA)  │ │
   │   │  api        (NestJS REST+WS)  │ │
   │   │  worker     (BullMQ)          │ │
   │   │  migrate    (one-shot, locked)│ │
   │   │  postgres   (per-hotel DB)    │ │
   │   │  valkey     (cache/queue/pub) │ │
   │   │  backup     (dump + WAL ship) │ │
   │   │  diun       (update notifier) │ │
   │   └───────────────────────────────┘ │
   └─────────────────────────────────────┘
                       │
                       │ ship metrics/logs to:
                       ▼
   ┌──────── central platform team ──────┐
   │  CI/CD  → image registry           │
   │  Observability aggregator           │
   │  Fleet control plane (Portainer)    │
   │  Encrypted backup bucket            │
   └─────────────────────────────────────┘
```

Each hotel's stack has its **own database and its own Valkey** — no shared state between
hotels. Per-hotel config via `hotel.env`. The update agent watches the registry and the
stack redeploys on a new image (see §4).

### 2.2 On-prem appliance variant (premium SKU or hotels with poor WAN)

Same `docker-compose.yml` deployed onto a small fanless PC in the hotel IT rack:

- **Hardware:** Intel N100 / i3 mini-PC, 16GB RAM, 250GB NVMe, fanless, ~15W — survived
  by a 1–2kVA UPS sized to the kitchen operations window. (Raspberry Pi 5 is viable for the
  very smallest menu-only deployments but is not the default — recovery cost beats savings.)
- **Kitchen devices reach the box over LAN** — if the WAN drops, the kitchen keeps running
  because the API and DB are local.
- **Guest access during a WAN outage requires deliberate design — this is the differentiator
  and it does not work by default.** The branded domain `order.<hotelbrand>.com` is public
  DNS with a public Let's Encrypt certificate, so a WAN outage breaks name resolution for
  guests _even though they are on the same LAN as the box_. The appliance SKU therefore
  ships with:
  - **Split-horizon DNS** — the hotel's internal resolver (or a resolver the appliance runs
    for the guest VLAN) answers `order.<hotelbrand>.com` with the appliance's LAN address.
    Verify this against the property's network before quoting the offline guarantee.
  - **A certificate that survives the outage.** Caddy's ACME renewal needs WAN, so a
    multi-week outage would expire the cert. Ship a long-lived certificate provisioned via
    DNS-01 at install, renewed opportunistically whenever the WAN is up, and alert at 30
    days remaining rather than failing silently at expiry.
  - **A documented degradation ceiling.** With split-horizon DNS the guest menu, ordering,
    KDS, and runner flow all continue on LAN. What stops is anything requiring an external
    party: card payment (PSP), SMS (Termii), Web Push, and PMS posting to a cloud PMS.
    Orders queue as `local_ledger` entries and reconcile when the WAN returns. **Say this
    plainly in the sales material** — "the kitchen keeps running" is true; "everything keeps
    running" is not.
  - The browser PWA's last-viewed menu cache is a separate, read-only fallback. It helps a guest
    reopen a menu when the origin is briefly unreachable, but it does not enable offline ordering
    and must not be presented as a substitute for the LAN appliance path.
- **Updates pulled over WAN** when WAN is up; updates queue and back off if link is poor.
- **Nightly DB dumps ship to the central encrypted bucket** over WAN; verified on a
  schedule. Restore drill quarterly.

### 2.3 Per-hotel stack contents (single image family)

All hotel stacks run from a **single versioned image set** stored in a container
registry. Per-hotel differentiation is **configuration only** (env + DB data).

| Service     | Image                                 | Notes                                                                                                                                               |
| ----------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| edge        | `caddy:2`                             | auto TLS via Let's Encrypt; DNS-01 for the appliance SKU                                                                                            |
| guest-web   | `ghcr.io/<org>/hotelqr-guest-web:vX`  | Next.js SSR PWA                                                                                                                                     |
| staff-web   | `ghcr.io/<org>/hotelqr-staff-web:vX`  | admin / KDS / runner — static SPA bundle                                                                                                            |
| api         | `ghcr.io/<org>/hotelqr-api:vX`        | NestJS REST + Socket.io gateway in one process                                                                                                      |
| worker      | `ghcr.io/<org>/hotelqr-api:vX` (same) | same image, queue-worker command                                                                                                                    |
| **migrate** | `ghcr.io/<org>/hotelqr-api:vX` (same) | **one-shot**, `restart: "no"`, advisory-locked; every other service `depends_on: {migrate: {condition: service_completed_successfully}}` — see §4.5 |
| postgres    | `postgres:17`                         | per-hotel volume; nightly `pg_dump` **and** continuous WAL archiving                                                                                |
| valkey      | `valkey/valkey:8`                     | per-hotel; BSD-licensed, replaces Redis (`06` §3)                                                                                                   |
| backup      | `ghcr.io/<org>/hotelqr-backup:vX`     | `pg_dump` + WAL shipping to the central bucket — **not optional**                                                                                   |
| diun        | `crazymax/diun`                       | notifies the control plane of a new image; does not self-update the stack (§4.2)                                                                    |

There is no separate `ws` service: the NestJS process serves REST and WebSocket together.
Splitting them later is a compose change plus the Valkey Socket.io adapter, which is already
in place.

## 3. Configuration: one image, many hotels

Every hotel is differentiated by a `.env` file (`hotel.env`) committed to a **private per-
hotel config repo** (not the application repo). Secrets stay out of the image.

Env shape (illustrative — vary per backend language):

```
# identity
HOTEL_ID=hil-001
HOTEL_BRAND_NAME=Eko Hotels & Suites
HOTEL_BRAND_DOMAIN=order.ekohotels.com

# database (per-hotel)
POSTGRES_USER=...
POSTGRES_PASSWORD=...     # generated, vaulted
POSTGRES_DB=hotelqr

# PSP keys (Paystack / Flutterwave / Stripe; see 14-nigeria-market-fit.md)
PSP_PROVIDER=paystack
PSP_SECRET_KEY=...        # vaulted
PSP_PUBLIC_KEY=...
PSP_WEBHOOK_SECRET=...  # Flutterwave/Stripe signature secret
# Provider-specific overrides: PAYSTACK_SECRET_KEY, FLUTTERWAVE_SECRET_KEY,
# FLUTTERWAVE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET

# PMS adapter (often disabled for Nigerian properties without a formal PMS)
PMS_ADAPTER=none            # or "local_ledger" if hotel uses manual folios

# Tax / currency
DEFAULT_CURRENCY=NGN
VAT_RATE=0.075               # 7.5% Nigerian VAT
SERVICE_CHARGE_RATE=0.10     # configurable per property
DEFAULT_LANGUAGE=en
GUEST_LANGUAGES=en,yo,ha,ig,pcm   # English, Yoruba, Hausa, Igbo, Pidgin

# SMS provider (Termii)
SMS_PROVIDER=termii
SMS_API_KEY=...
SMS_BASE_URL=<account-specific HTTPS base URL from the Termii dashboard>
SMS_SENDER_ID=<approved 3-11 character sender ID>
SMS_CHANNEL=dnd                    # transactional order alerts

# Web Push (VAPID)
WEB_PUSH_VAPID_SUBJECT=mailto:ops@hotel.example
WEB_PUSH_VAPID_PUBLIC_KEY=...
WEB_PUSH_VAPID_PRIVATE_KEY=...     # vaulted

# FIRS e-invoicing adapter (Nigeria — `14` §1.1, `12` §3.2.12 Domain FE)
FIRS_PROVIDER=nibss_ninvoicex               # or "none" for sub-threshold/non-Nigerian
FIRS_MODE=live                              # live | sandbox | disabled
FIRS_MERCHANT_TIN=<hotel TIN>
FIRS_B2C_REPORT_DEADLINE_HOURS=24
FIRS_BASE_URL=https://api-ninvoicex.nibss-plc.com.ng/e-invoice/v1
FIRS_TOKEN_URL=<hotel/provider-provisioned OAuth token URL>
FIRS_CLIENT_ID=...                           # vaulted
FIRS_CLIENT_SECRET=...                       # vaulted
FIRS_BUSINESS_ID=...
FIRS_SUPPLIER_EMAIL=billing@hotel.example
FIRS_SUPPLIER_PHONE=+234...
FIRS_SUPPLIER_STREET=...
FIRS_SUPPLIER_CITY=Lagos
FIRS_SUPPLIER_POSTAL_ZONE=...
FIRS_SUPPLIER_LGA=...
FIRS_SUPPLIER_STATE=Lagos

# Branded domain
CADDY_ACME_EAB=...
TLS_EMAIL=...

# SMS opt-in retention (FR-GS-009)
GUEST_PHONE_RETENTION_DAYS=30

# Optional proof-of-delivery media (separate from backup storage)
DELIVERY_PROOF_S3_BUCKET=hotelqr-hil-001
DELIVERY_PROOF_S3_PREFIX=delivery-proofs
DELIVERY_PROOF_S3_SSE=AES256
DELIVERY_PROOF_RETENTION_DAYS=30

# Update policy (see §4)
UPDATE_TRACK=stable-1                # canary | stable-1 | pinned
UPDATE_WINDOW_LOCAL=04:00            # guest-quiet hour, hotel-local
TZ=Africa/Lagos                      # REQUIRED — the update window is local, not UTC
DIUN_WATCH_SCHEDULE=0 0 4 * * *      # 6-field cron (leading field = seconds)
```

`TZ` is not cosmetic. Without it every container runs UTC and the "04:00 hotel-local"
update window silently becomes 05:00 WAT.

The proof-media bucket must allow browser `PUT` requests from the exact branded guest/staff
origin with `Content-Type` and `x-amz-server-side-encryption` request headers. Do not make the
bucket public: runners receive ten-minute SigV4 upload URLs, and the API confirms an upload only
after a server-side `HEAD` verifies its exact authorized size and MIME type. Apply an object-store
lifecycle at the same or shorter age as `DELIVERY_PROOF_RETENTION_DAYS`; the hourly application
worker also deletes the object before removing its database pointer. Local MinIO without KMS must
leave `DELIVERY_PROOF_S3_SSE` blank; production S3-compatible storage uses `AES256` (or must be
extended and certified for the provider's KMS mode).

Per-hotel config lifecycle:

1. On sales / onboarding: provisioning script creates per-hotel config repo from a
   template; injects secrets from your team's vault (1Password / Bitwarden / Vault).
2. Provisioning stand up the VPS (Terraform / Pulumi / a "create new hotel" shell script),
   place `docker-compose.yml` + `hotel.env` + Caddy config.
3. `docker compose pull && docker compose up -d` — first run migrates DB and serves.
4. Wire branded subdomain (Cloudflare CNAME) → VPS IP; DNS auto via Caddy's ACME EAB
   or Cloudflare API.

### 3.1 Cloudflare Tunnel origin naming

Cloudflare Tunnel ingress must never target `localhost`, `127.0.0.1`, or an ephemeral container
IP. Run `cloudflared` on the HotelQR Docker network and use one stable, unique internal DNS name
per public service:

| Service                          | Docker-network origin                  |
| -------------------------------- | -------------------------------------- |
| Guest portal                     | `http://hotelqrportal-guest:3000`      |
| API, WebSocket, and PSP webhooks | `http://hotelqrportal-api:3001`        |
| Staff/admin portal               | `http://hotelqrportal-staff:3002`      |
| Hotel Super Admin portal         | `http://hotelqrportal-superadmin:3003` |

The development Compose file assigns these aliases explicitly. A containerized tunnel must join
the `hotelqr-dev_default` network (or the corresponding explicitly named production network) so
Docker DNS can resolve them. Do not publish PostgreSQL, Valkey, or object-storage endpoints through
the tunnel.

The tunnel is an independent project under `cloudflareTunnel/`; it must not reuse or modify any
other connector. Store its token only in the ignored `cloudflareTunnel/token` file. The file is
mounted read-only and the token does not appear in Compose, the container command, or its
environment. Start this project's dedicated connector with:

```bash
cd cloudflareTunnel
chown 65532:65532 token
chmod 400 token
docker compose up -d
```

In Cloudflare Zero Trust, create four public-hostname routes and assign the corresponding origins
from the table above. A connected tunnel with no public-hostname ingress configuration deliberately
returns HTTP `503`.

## 4. Central update flow — "every Docker picks it up on restart"

### 4.1 One image, one tag strategy

- **Build pipeline** (GitHub Actions): on every `main` commit and version tag, build the five
  deployable image roles (`api`, `guest`, `edge`, `backup`, and `synthetic`) for AMD64 and ARM64.
  Every role is tagged with the commit SHA; `main` also updates `:canary`, while a `v*` Git tag
  adds matching semantic-version tags. Stable-track promotion remains an explicit release-captain
  action after canary acceptance; the workflow does not silently publish `:stable`.
- **Minimal runtime contents:** the API image contains a production-only pnpm deployment, the guest
  image contains Next.js standalone output, and edge contains only Caddy plus compiled static staff
  and super-admin assets. Mobile tooling and the source workspace do not ship in those images.
- **Native multi-architecture build:** the edge image compiles Caddy for `TARGETOS`/`TARGETARCH`
  from a native build-platform stage, and builds the static staff and super-admin assets once on
  that native platform. The final AMD64 and ARM64 images remain architecture-specific, but release
  runners do not spend an hour compiling Go and frontend dependencies through QEMU emulation.
- **Supply-chain gate:** each published digest receives an SPDX SBOM and provenance attestation. A
  single Trivy pass writes SARIF and fails the release on fixed HIGH or CRITICAL vulnerabilities;
  unfixed findings remain visible for triage without making an impossible-to-remediate release gate.
  Node, Alpine, Caddy, Go, and WAL-G source revision are pinned in the Dockerfiles. The WAL-G binary
  is rebuilt from that revision with the patched Go toolchain instead of trusting a stale release
  binary. Update those pins deliberately, rebuild every architecture, and rerun both CI and release
  scans before promotion.
- Per-hotel image reference in `docker-compose.yml` is **pinned to a moving track**:
  - `image: ghcr.io/<org>/hotelqr-api:stable-1` (recommended default — receives patch and
    minor updates on the same major automatically).
  - `image: ...:v1.4.2` for hotels intentionally pinned (e.g. a customer mid-migration).
  - Never reference `:latest` in production — surprises are exactly what we avoid.

### 4.2 Update agent: notify-and-pull, not self-update

**Why not Watchtower.** An earlier revision of this document made `containrrr/watchtower`
the primary update agent on every hotel host. Three problems, in ascending order of
seriousness:

1. **The published configuration did not work.** The registry credential was mounted at
   `/credentials.json`, which Watchtower does not read — it expects Docker-format auth via
   `DOCKER_CONFIG`, or `REPO_USER`/`REPO_PASS`. The `com.centurylinklabs.watchtower.enable`
   label was applied to the Watchtower service itself rather than to the containers meant to
   be updated, which in label-enable mode means _nothing_ gets updated. And
   `WATCHTOWER_ROLLING=staged` is not a Watchtower variable at all.
2. **`--rolling-restart` does not mean zero downtime here.** It recreates containers one at
   a time, but each service runs a single replica — so every service still has a real
   restart gap. The claim of a "free of disruption" update was wrong.
3. **Supply-chain risk.** Upstream maintenance has been intermittent and the community has
   forked the project. Betting an unattended fleet on a dormant agent with `docker.sock`
   access is a poor trade. **Confirm the current upstream status before reconsidering.**

**What we do instead — the control plane decides, the host obeys.**

```yaml
diun:
  image: crazymax/diun
  command: serve
  environment:
    TZ: ${TZ}
    DIUN_WATCH_SCHEDULE: ${DIUN_WATCH_SCHEDULE}
    DIUN_PROVIDERS_DOCKER: "true"
    DIUN_NOTIF_WEBHOOK_ENDPOINT: ${FLEET_CONTROL_WEBHOOK}
  volumes:
    - /var/run/docker.sock:/var/run/docker.sock:ro # read-only
  restart: unless-stopped
```

- **Diun only notifies.** It has _read-only_ access to `docker.sock` and cannot mutate the
  stack. A new image on the hotel's track raises an event to the fleet control plane.
- **Portainer applies the update.** For directly connected agents, a stack webhook can
  trigger the redeploy. For Portainer Edge Agent hosts, ordinary stack webhooks are not
  available; use the Edge Stack's central GitOps update webhook (or the authenticated Edge
  Stack API) so Portainer schedules the update for the polling host. Compose brings
  `migrate` up first (§4.5), then recreates the app services.
- **The update window is enforced by the control plane**, not by each host's cron, so the
  release captain can hold the fleet during an incident without touching 40 machines.
- **Registry credentials**: a read-only, minimal-scope PAT written to the host's
  `~/.docker/config.json` at provisioning — never the team's primary token, never baked
  into an image.
- **Opt-out** is a track change: set `UPDATE_TRACK=pinned` and the control plane skips the
  hotel entirely.

**Downtime is real and must be scheduled.** Recreating `api` on a single-replica stack drops
in-flight WebSockets and returns errors for a few seconds. Guest clients reconnect and
re-sync via the `revision` protocol (`08` §6), and the KDS buffers locally
(`NFR-REL-002`) — but this is why `NFR-REL-001` is 99.5%, not 99.9%, and why the update
window sits at 04:00 local.

### 4.3 Portainer — central fleet control plane

Run one **Portainer Business / CE** instance at the platform-team level. Enrol every hotel
host's `docker.sock` (or use Portainer Edge Agent for hotels behind NAT/on-prem). This gives
your team one pane of glass for:

- Per-hotel container state, logs, exec, restarts.
- Manual redeploy of a single hotel for incident recovery.
- Central Edge Stack GitOps update for NAT/on-prem hosts; ordinary stack webhooks only for
  non-Edge environments.
- Bulk actions (redeploy-fleet, snapshot, prune) where safe.

### 4.4 Staged rollout discipline (mandatory)

A single broken image rolling out to all hotels is the worst-case scenario for this model.
Enforce staged rollout by **track + label**:

| Stage                          | What it runs                                                                                     | Trigger                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `canary` track (`:canary`)     | 1–2 internal / friendly hotel (your office, a friendly property). Update first on every release. | automatic on push to `:canary` tag                                              |
| `stable-1` track (`:stable-1`) | all other production hotels.                                                                     | promoted by a release captain after canary burns clean for ≥ 48h with no alerts |
| `pinned` hotels                | opt-out customers / mid-migration.                                                               | manual webhook via Portainer                                                    |

Concretely: the build pipeline pushes `:canary`; the control plane fires the canary hotels'
Portainer webhooks. After the burn-in window the captain promotes `:stable-1` and releases
the wider fleet in batches. This deliberately creates a **24–72h buffer** between a build
being available and reaching a paying customer.

**Until the team has run ≥ 6 clean releases, run every batch by hand** (5 hotels → 25% →
100%) with explicit owner sign-off per batch. Automate the promotion only once the runbook
in §4.6 has been rehearsed end to end, including a rollback.

### 4.5 Migrations on update

Per-hotel databases mean each hotel migrates its own schema. **The migration must run in a
dedicated one-shot service, never in an application container's entrypoint.**

An earlier revision put `migrate deploy && start` in the API entrypoint. Because `api` and
`worker` are the _same image_ (§2.3), a rolling restart would have run migrations
**concurrently from multiple containers**. Neither `prisma migrate deploy` nor
`alembic upgrade head` is safe under concurrent execution; the failure mode is a partially
applied schema on a live hotel, which is the worst outcome this deployment model can
produce.

```yaml
migrate:
  image: ghcr.io/<org>/hotelqr-api:${TAG}
  command: ["node", "dist/migrate.js"] # acquires pg_advisory_lock, migrates, exits
  restart: "no"
  depends_on:
    postgres: { condition: service_healthy }

api:
  depends_on:
    migrate: { condition: service_completed_successfully }
```

- **Belt and braces:** the migrate command takes a Postgres **advisory lock** before doing
  anything, so even a manual double-invocation serialises rather than races. On the Laravel
  path the equivalent is `php artisan migrate --force --isolated`.
- Migrations are **backward-and-forward safe, additive-first** — never a destructive
  migration in a patch release. Enforced in `10-roadmap.md` Definition of Done.
- A migration expected to exceed ~5s must ship behind a maintenance page (Caddy serves it
  while `migrate` holds the lock) and must be flagged in the release notes so the captain
  schedules it in the update window rather than during service.

### 4.6 The whole "release a new version" runbook

1. Commit + PR → CI builds image → push `:v1.4.3` and `:canary`.
2. Diun on canary hotels notifies the control plane; the captain triggers their Edge Stack
   GitOps updates (or non-Edge stack webhooks) immediately or at the next 04:00 local
   window.
3. Compose runs `migrate` to completion, then recreates `api`, `worker`, and the web
   services. **Expect a few seconds of unavailability per service** — clients reconnect and
   re-sync via the `revision` protocol (`08` §6).
4. Captain watches alerts for 48h: error rate, WS reconnect storms, KDS acknowledgement
   times, order-placement failures per canary property.
5. If green: promote `:v1.4.3` to `:stable-1`.
6. Production hotels are released **in batches** (5 → 25% → 100%), each batch inside its own
   04:00 local window, each with owner sign-off until the team has six clean releases behind
   it.
7. Each hotel reports its running tag → fleet dashboard shows rollout %.
8. **Rollback:** Portainer → redeploy the hotel at the previous tag. Note that a rollback
   does **not** undo a migration — an additive-first schema is what makes the previous image
   still able to run against the newer database. A release containing a migration that the
   previous image cannot tolerate is not rollback-safe and must be flagged as such before it
   leaves canary.

The repository's `config/fleet/rollout.mjs` turns steps 6–8 into a deterministic, fail-fast captain
workflow. `plan` is read-only; `execute` and `rollback` require an exact release/stage confirmation,
read per-hotel bearer tokens only from named environment variables, and produce a restricted evidence
file. A batch is successful only after `/health` reports the requested `HOTELQR_RELEASE_VERSION`; due
to the Compose dependency gate, this also proves the one-shot migration completed before API startup.

### 4.7 Per-hotel backup and observability (centralised sink only)

**Backups:**

- Each hotel runs a `backup` service doing two things, not one:
  - **Nightly `pg_dump`**, encrypted, in PostgreSQL's compressed custom format at
    `s3://hotelqr-backups/<hotel_id>/daily/<date>.dump`.
  - **Continuous WAL archiving** to `s3://hotelqr-backups/<hotel_id>/wal/`. This is what
    delivers `NFR-REL-005`'s **RPO ≤ 15 min**. Nightly dumps alone give a 24-hour RPO, which
    is not an acceptable loss window for a day's F&B revenue and folio postings — the
    earlier revision of this document promised 5 minutes while shipping only nightly dumps.
- **Operational retention:** 7 daily + 4 weekly + 12 monthly.
- **Financial-record retention:** an **annual archival export** kept for the full ~6-year
  Nigerian financial-record period (`09` §6, `NFR-COMP-006`). The 12-month operational cycle
  does not satisfy this on its own.
- **Restore drill quarterly** on randomly selected hotel backups, including a **WAL replay to
  a point in time**, not just a dump reload. A backup that has never been restored is a
  hypothesis.

**Logs + metrics:**

- Each hotel's `api` and `worker` ship **structured JSON logs** and **OTel metrics** to the
  platform-team's central Grafana/Loki/Tempo or Datadog.
- Every inbound HTTP or Socket.IO flow receives a validated `x-correlation-id`; that identifier is
  retained in structured request logs and response headers and propagated through realtime payloads,
  BullMQ jobs, and outbound OIDC/PSP/FIRS/SMS/Web Push/webhook calls. Unsafe caller values are replaced
  with a server-generated UUID.
- Data is **telemetry only**. Guest sessions carry no personal data except a phone number
  supplied under SMS opt-in (`FR-GS-007..009`); that field and staff email are **scrubbed at
  the edge before export** and must never reach the central sink.
- Per-hotel dashboards + alerts keyed by `hotel_id` label.
- **Synthetic monitoring** (`NFR-MAINT-005`), two tiers:
  - **Every 5 min** — read-only scan→menu probe against the branded domain. Places no order.
  - **Hourly** — full Playwright scan→order→KDS→deliver journey, placing an order flagged
    `is_synthetic`. Per `FR-KT-010`, a synthetic order never reaches a kitchen display, a
    printer, a folio, or an analytics aggregate. **Do not run the full journey at
    5-minute intervals** — that is 288 phantom tickets a day into a real 5-star kitchen.

**Note on data residency:** telemetry that leaves the hotel may occasionally require guest
notice; configuration ships the appropriate consent/notice per property's legal posture.
For hotels on the on-prem variant, telemetry can be configured to be **local-only** with a
dial-home "alive" heartbeat only.

## 5. Single codebase discipline

The fleet model lives or dies on **one codebase**. Sprawl kills it. Enforce:

- **No per-hotel forks.** Every hotel runs the same image. Customisation is **config +
  feature flags + integration adapters** — never source edits. CI lint rule: a hotel-id
  inside `apps/` source code fails the build.
- **Per-hotel peculiarity becomes a feature flag or config** (e.g. a hotel that doesn't
  use a PMS — handled by `PMS_ADAPTER=none`).
- **Per-hotel linted conventions** go in a `config/<hotel_id>.ts` (or `php`/`py`) module
  in a config repo, never in app source.
- **The 4 release guardrails:** schema-safe migrations; additive feature flags; opt-in
  rollout track; canary burn-in. See §4.

## 6. Cost model (illustrative per hotel)

**Hosting cost depends heavily on the provider, and the earlier revision of this table
blurred a 3–4× spread into one range.** Price the two tiers separately:

| Cloud-VPS variant          | Budget tier                         | AWS `af-south-1` tier                                      |
| -------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| 2 vCPU / 4GB compute       | ~US$6–12/mo (Hetzner, OVH, Contabo) | ~US$35–45/mo (t3.medium on-demand, before RI/Savings Plan) |
| Block storage 40GB         | included                            | ~US$4/mo (gp3)                                             |
| Bandwidth                  | generous / included                 | metered egress — budget US$2–5/mo                          |
| Backups (dump + WAL) to S3 | ~US$1–3/mo                          | ~US$1–3/mo                                                 |
| DNS + TLS                  | Cloudflare free tier                | Cloudflare free tier                                       |
| **Direct cost per hotel**  | **~US$10–18/mo**                    | **~US$42–57/mo**                                           |

`14` §6 makes `af-south-1` the default for latency and residency reasons. **That is the
expensive column**, and the pricing in `14` §10 must be set against it, not against the
Hetzner figure. Reserved instances or a Savings Plan bring AWS down materially once the
fleet is steady — model that only after ~10 hotels, not at launch.

Fleet overhead not attributable to a single hotel:

- Central CI, registry, observability sink, encrypted backup bucket, on-call rotation.
- **Portainer licensing** — CE is free but the Business tier's node allowance is limited
  (free beyond CE only for a small number of nodes) and then charges **per node**, i.e. per
  hotel. Confirm current per-node pricing before the fleet passes the free allowance; on
  the budget tier this line can rival the VPS itself. Staying on CE is a legitimate choice —
  price both.

On-prem appliance variant:

- Mini-PC + 1–2kVA UPS + LAN cabling: ~US$300–600 one-time capital + zero monthly hosting.
- Replace fan-and-disk-wear consumables every 3–4 years.
- One-time install visit, including the split-horizon DNS and certificate work in §2.2,
  bundled into a higher setup fee. **Budget real engineering hours for this** — it is
  per-property network integration, not a scripted deploy.

Fleet overhead is roughly flat as the fleet grows; the per-node Portainer line is the one
exception, and it is the reason to check it now rather than at hotel #30.

### 6.1 Group identity: OIDC and SCIM

HotelQR keeps password login available unless the hotel disables it through its operating
procedure. The staff sign-in page shows company SSO only when the OIDC issuer, client ID, client
secret, callback URI, and at least one allowed email domain are configured. Register this exact
callback with the identity provider:

`https://staff.<hotelbrand>.com/api/v1/auth/sso/callback`

Set `SSO_OIDC_ISSUER`, `SSO_OIDC_CLIENT_ID`, `SSO_OIDC_CLIENT_SECRET`,
`SSO_OIDC_REDIRECT_URI`, and `SSO_ALLOWED_EMAIL_DOMAINS`. Keep `SSO_AUTO_PROVISION=false` until
the hotel's role-mapping policy is approved. If JIT is enabled, set `SSO_DEFAULT_PROPERTY_ID` and
an explicit least-privilege `SSO_DEFAULT_ROLE`; `front_desk` is the shipped default. HotelQR uses
authorization code + PKCE, stores state server-side for ten minutes, requires a verified email,
and returns provider tokens only to the API process. Configure the provider's UserInfo response to
include the standard `amr` claim. Managers and administrators are rejected unless `amr` contains
`mfa`, `otp`, `hwk`, or `swk`; a high-risk operation more than five minutes after that assertion
requires the staff member to sign in with company SSO again.

For lifecycle automation, generate an independent 32-or-more-character `SCIM_BEARER_TOKEN` and
configure the IdP base URL as `https://order.<hotelbrand>.com/api/v1/scim/v2`. SCIM users are
scoped to `SSO_DEFAULT_PROPERTY_ID`; DELETE and `active=false` disable access without deleting the
identity or financial/audit history. Rotate the SCIM token through the normal per-hotel secret
rollout, and validate create, update, deactivate, and re-activate in the IdP sandbox before live
assignment.

### 6.2 Staff authentication theme, passkeys, and badges

Generate a unique 32-or-more-character `SUPERADMIN_SETUP_TOKEN` for each hotel deployment. With
`BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` left blank, the unclaimed Staff Portal
hands `/setup` to `SUPERADMIN_PUBLIC_ORIGIN`, where that token creates the first Hotel Super Admin
exactly once.
Complete authenticator enrollment, store the recovery codes, remove the setup token from the
runtime secret set, and create all other staff through the Team workspace. The unattended
bootstrap variables are an alternative for automated rollout; browser and unattended paths share
the same database lock and permanently close after any Hotel Super Admin exists.

Choose one of the four runtime themes with `STAFF_AUTH_THEME=aura|scan|prompt|workspace`. Enable
staff lifecycle links with the exact HTTPS `STAFF_PUBLIC_ORIGIN`. Enable passkeys only after
setting `STAFF_WEBAUTHN_RP_ID` and the exact HTTPS
`STAFF_WEBAUTHN_ORIGIN`. Shared-terminal QR badges are separately gated by
`STAFF_BADGE_AUTH_ENABLED=true`; leave it false until the hotel's issuance, loss, revocation, and
managed-terminal procedures are approved. The full ceremony, threat model, and rollout checklist
are in `16-staff-authentication.md`.

### 6.3 Public webhook operations

Create webhook subscriptions through the property administration API and transfer the one-time
`whsec_…` value directly into the subscriber's secret store. HotelQR encrypts the stored value and
does not expose it again; rotation returns a replacement once. Subscribers should accept both old
and new secrets during a coordinated rotation window by creating a replacement subscription before
retiring the old one.

Alert on sustained growth in `pending` deliveries and any `dead_letter` delivery. Replays are an
explicit audited administrator action. Do not weaken the HTTPS/public-address checks for an internal
subscriber: expose that receiver through the approved integration gateway instead. The dispatcher
re-resolves the hostname before every attempt and pins the TLS connection to the validated address,
which prevents a hostname from resolving publicly during configuration and privately during send.

## 7. Stack choice

The deployment machinery in this document (Docker Compose, the update agent, Portainer,
registry, backups, secrets) is **stack-agnostic** — it works identically for NestJS,
FastAPI, or Laravel as the API/worker layer. That is what keeps the stack decision
reversible at the image boundary. For the recommendation see:

- **`06-tech-stack.md`** for the chosen layers and rationale.
- **`13-tech-stack-comparison.md`** for the side-by-side and the weighted decision matrix.

The short version: **TypeScript end-to-end (Next.js guest PWA + NestJS API/realtime)** is
the recommendation — one language across every surface, one supervised process in an
appliance that updates unattended, and the `10` Phase 3 SaaS consolidation stays an ops
change rather than a rewrite. **Laravel 12/13 + Next.js** is a documented ship-now
alternative if the team you can hire is PHP-first; it ties FastAPI just behind TypeScript in
the matrix, and it comes with the four conditions in `06` §5. Note that the Laravel path
puts **three** long-running processes on each box (php-fpm + Reverb + Horizon) where the
TypeScript path puts one — which is a §6 cost line as well as an ops one.

## 8. What to build first for the fleet itself

Before onboarding the first paying hotel beyond canary, the team must have:

1. **Private image registry** with **scoped pull tokens** per hotel-cluster.
2. **Template `docker-compose.yml`** parameterised by `hotel.env` — one file used by every
   hotel, varied only by env.
3. **Per-hotel config repository template** (empty pattern with a single `hotel.env.sample`
   and a `provision.sh`); secrets pulled from your team's vault.
4. **Diun notifier** baked into the template with read-only `docker.sock`, reporting to the
   control plane (§4.2). No agent on a hotel host may mutate that host's stack.
5. **One-shot `migrate` service** with the advisory lock, and `depends_on:
service_completed_successfully` wired for every app service (§4.5). This is the single
   highest-risk item on the list — get it wrong and a routine update corrupts a live hotel.
6. **Portainer** (CE or Business) with Edge Agent enrolment pre-configured; one dashboard
   for the entire fleet, ready before hotel #1. Per-node licensing checked against the
   projected fleet size (§6).
7. **Backup service** doing nightly dumps **and** WAL archiving, the **central encrypted
   bucket**, the annual financial archival export, and a quarterly restore drill that
   includes a point-in-time WAL replay.
8. **OTel/Loki** sink configured for stack-versioned logs, with the PII scrubber on the
   export path; standard dashboards plus the two-tier synthetic monitor (§4.7)
   parameterised by hotel domain, with `is_synthetic` suppression proven end to end.
9. **`hotel_id` tenant context** enforced in code from day one — even with one DB per hotel
   it costs nothing to keep, and it makes the **future multi-tenant pivot a no-op** for app
   code.
10. **Release runbook** (§4.6) rehearsed in canary, including a **rollback that crosses a
    migration** — the case §4.6 step 8 warns about.
11. **For the appliance SKU only:** split-horizon DNS and the long-lived certificate flow
    (§2.2) validated on a real property network before the offline guarantee is sold.
