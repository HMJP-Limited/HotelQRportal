# Fleet deployment runbook

`docker-compose.fleet.yml` is the production overlay for the single-hotel stack. It adds
fail-fast configuration validation, encrypted off-host backups, Diun, and the Portainer
Edge Agent. The OpenTelemetry collector and five-minute synthetic are opt-in profiles
until their central endpoints exist.

## Bootstrap a hotel

1. Create a private per-hotel configuration repository containing the two Compose files,
   `Caddyfile`, and a provisioned `hotel.env`. Never put `hotel.env` in this application
   repository.
2. Run `config/hotel/provision.sh`, vault the generated secrets, replace every sample
   placeholder, and keep the file mode at `0600`.
3. Log the host into GHCR with a read-only token scoped only to the five HotelQR image
   packages. Do not store the token in `hotel.env`.
4. Create the hotel as a Portainer Edge environment, then copy its generated `EDGE_ID` and
   `EDGE_KEY` into the vault-backed configuration.
5. Validate and deploy from `single/`:

   ```sh
   docker compose --env-file hotel.env \
     -f docker-compose.yml -f docker-compose.fleet.yml \
     run --build --rm fleet-preflight

   docker compose --env-file hotel.env \
     -f docker-compose.yml -f docker-compose.fleet.yml pull

   docker compose --env-file hotel.env \
     -f docker-compose.yml -f docker-compose.fleet.yml up -d
   ```

   Add `--profile observability` only after the OTLP endpoint and token are live. Add
   `--profile synthetic` only after a dedicated canary QR has been provisioned.

6. Confirm `migrate` exited zero, all long-running containers are healthy, WAL files are
   arriving in the central bucket, and the first backup has completed before admitting
   traffic.

The preflight intentionally rejects placeholders, non-HTTPS fleet webhooks, unsupported
tracks, malformed encryption keys, and incomplete encryption configuration.

## Update flow

- A push to `main` publishes `:canary`; a `vMAJOR.MINOR.PATCH` tag publishes immutable
  semver images. Every image receives an SPDX SBOM, a High/Critical Trivy gate, SARIF, and
  a GitHub artifact attestation.
- Diun has read-only Docker socket access. It reports an image digest change to the central
  control plane and cannot update the host itself.
- Portainer Edge Agent has write access to Docker and is therefore a privileged control
  plane component. Restrict Portainer access, require TLS, and rotate a hotel's Edge key
  after suspected disclosure.
- For Edge environments, use an Edge Stack sourced from the private configuration repo.
  Trigger its GitOps update webhook at the central Portainer server, or update the Edge
  Stack via the authenticated API. A normal Docker stack webhook is not available through
  an Edge Agent.
- After at least 48 alert-free canary hours, run `Promote release track` with the semver and
  `PROMOTE`. The workflow retags the already-scanned manifests as `stable-1`; it does not
  rebuild them. Keep GitHub's `production` environment protected by a release-captain
  reviewer.
- Release stable hotels manually in batches of 5, then 25%, then 100% until six clean
  releases have been recorded.

Plan each deterministic cohort from a private inventory (copy `inventory.example.json`; keep tokens
in the named environment variables, never in the file):

```sh
node config/fleet/rollout.mjs plan --inventory fleet.json --stage 5 --version v1.4.3
node config/fleet/rollout.mjs execute --inventory fleet.json --stage 5 --version v1.4.3 \
  --confirm v1.4.3:5 --evidence-dir ./rollout-evidence
```

The mutating command checks each selected hotel's health before sending an authenticated target-
version request to the fleet control plane, waits for the migration-gated API health endpoint to
report that exact immutable version, stops on the first failure, and writes a mode-0600 evidence
record. Review the evidence before advancing to `25` or `100`.
Pinned hotels are always excluded. Rollback is equally explicit:

```sh
node config/fleet/rollout.mjs rollback --inventory fleet.json --stage 5 \
  --previous v1.4.2 --confirm ROLLBACK:v1.4.2:5
```

Rollback by restoring the previous immutable semver in the hotel's image variables and
redeploying the Edge Stack. Never roll back a database migration; additive-first migrations
are what keep the prior image compatible.

## Monitoring boundary

The collector accepts OTLP on the internal Compose network and scrubs email, Nigerian phone
numbers, credentials, tokens, and long card-like numbers before export. It does not scrape
arbitrary host container logs. Applications still need explicit OTel SDK/exporter wiring
before this becomes end-to-end telemetry.

The synthetic profile verifies readiness, QR exchange, and menu retrieval every five
minutes without placing an order. QR exchange creates a short-lived guest-session row, so
session retention still applies. The hourly order journey is deliberately absent: the
current public order contract cannot safely mark an order synthetic. Add it only with a
trusted synthetic credential and tests proving exclusion from KDS, printers, PMS, FIRS, and
analytics.
