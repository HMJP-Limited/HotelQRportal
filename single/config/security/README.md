# Edge security policy

The production edge image compiles Caddy with Coraza/OWASP CRS and a per-network sliding-window
rate limiter. Both modules are pinned in `Dockerfile`; release images are scanned and receive an
SPDX SBOM before promotion.

The default policy applies OWASP CRS to every request, caps request bodies at 2 MiB, allows 1,200 API
requests per network per minute, and applies a second 60-per-minute budget to authentication and
payment endpoints. The guest-session exchange has a separate 300-per-minute application limit so a
hotel network can sustain the documented 200 concurrent menu opens without bypassing abuse controls.
IPv6 clients are grouped by `/64` to prevent address rotation from bypassing a limit. The NestJS
per-route and per-session throttles remain a second layer.

The QR exchange also enforces independent 300-per-minute counters for both the signed QR reference
and source network. `QR_RATE_LIMIT_PER_TOKEN` and `QR_RATE_LIMIT_PER_NETWORK` may be lowered for a
small property, but a launch configuration must pass the 200-session capacity scenario.

Authenticated API traffic is keyed by the verified staff JWT subject instead of source IP, so users
sharing a hotel network cannot consume one another's application budget. Staff login allows 60
requests per source network per minute because a hotel workforce commonly shares one NAT address;
an independent account-level control locks a credential after five failed password or MFA attempts.
MFA enrollment, MFA confirmation, step-up, and refresh keep tighter route-specific limits and
temporary blocks. Every application or QR limit breach emits a structured
`security.*rate_limit_exceeded` event containing only hashed/pseudonymous tracker keys. Import
`config/otel/loki-abuse-rules.yaml` into the central Loki ruler and route both alerts to the on-call
security channel before canary.

Both browser applications attach SHA-384 subresource-integrity metadata to their generated script
entries. Next.js produces integrity values while rendering guest pages; the staff Vite build runs
`scripts/staff-sri.mjs`, which also hashes the emitted CSS and rewrites `index.html`.
`pnpm sri:test` proves tampered assets fail verification, and the staff build itself fails when no
eligible entry assets are present. Content-hashed same-origin dynamic chunks remain constrained by
the edge CSP and cannot be substituted without changing their parent bundle.

Before adding a WAF exclusion, reproduce the false positive in the DAST suite, identify the exact CRS
rule ID and narrow the exclusion to one route and parameter. Record the reason and expiry in this
directory. Never disable the rule engine or exclude an entire API prefix.

Validate locally with:

```sh
docker build --target edge --tag hotelqr/edge:local .
docker run --rm hotelqr/edge:local caddy validate --config /etc/caddy/Caddyfile
```

`API_UPSTREAM` and `GUEST_UPSTREAM` can point the same immutable edge image at alternate local
ports for DAST; production defaults remain `api:3001` and `guest:3000`.

CI browser journeys use `Caddyfile.browser-ci` to terminate internal TLS for the explicit
`hotelqr-ci-guest` and `hotelqr-ci-staff` domains. This gives Chromium a genuine secure context for
service-worker/offline coverage without reintroducing loopback origins. The temporary Caddy CA is
accepted only by the disposable Playwright/Lighthouse processes; production continues to use the
public edge certificate and the main `Caddyfile`. Trivy scans deployable Dockerfiles and the frozen
lockfile; installed `node_modules` source and `Dockerfile.dev` are excluded because dependency
advisories are enforced separately by the production-only pnpm audit and the development image is
never promoted.
